import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, styleText } from 'node:util';
import { findScreen } from './find.js';
import { fromAndroid, fromClipboard, fromSimulator } from './capture.js';
import { annotate, typeOf } from './annotate.js';
import { Problem } from './problem.js';

const HELP = `grepshot: give it a picture of a screen, get the file and line that draws it.

Usage
  grepshot screen.png      a screenshot of your app, in any language you translate to
  grepshot                 the picture in the clipboard
  grepshot --sim           the screen of the running iOS simulator
  grepshot --adb           the screen of the Android phone or emulator

Run it in the folder with the source code of the app.

Options
  -C, --repo <folder>      look in this folder instead
      --at <ref>           search the code of a tag, branch or commit: for screenshots of older versions
  -n, --top <number>       how many files to show (3)
  -o, --open               open the best file in your editor ($VISUAL, $EDITOR, or VS Code)
      --svg <file>         save the picture with the answer drawn over it
      --json               print everything as JSON
      --lang <list>        languages for the text recognition: ja-JP,en-US on a Mac, jpn+eng for Tesseract
      --engine <name>      vision (Mac) or tesseract
  -h, --help
  -v, --version

Exit code: 0 found, 1 nothing found, 2 something is wrong.
`;

/** @param {string[]} argv @returns {Promise<number>} */
export async function main(argv) {
  process.stdout.on('error', (error) => {
    if (/** @type {any} */ (error).code !== 'EPIPE') throw error;
    process.exit(0); // the reader has seen enough: grepshot ... | head
  });
  try {
    return await run(argv);
  } catch (error) {
    if (!(error instanceof Problem) && process.env.GREPSHOT_DEBUG) throw error;
    process.stderr.write(`grepshot: ${/** @type {Error} */ (error).message}\n`);
    return 2;
  }
}

/** @param {string[]} argv */
async function run(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: 'string', short: 'C', default: '.' },
      at: { type: 'string' },
      top: { type: 'string', short: 'n', default: '3' },
      open: { type: 'boolean', short: 'o' },
      svg: { type: 'string' },
      json: { type: 'boolean' },
      lang: { type: 'string' },
      engine: { type: 'string' },
      sim: { type: 'boolean' },
      adb: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return print(HELP);
  if (values.version) return print(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version + '\n');
  if (positionals.length > 1) throw new Problem('One picture at a time, please.');
  const top = Number(values.top);
  if (!Number.isInteger(top) || top < 1) throw new Problem('--top needs a number, 1 or more');
  if (values.svg !== undefined && !/\.svg$/i.test(values.svg)) throw new Problem('--svg needs the name of the new file, and it has to end in .svg');
  if (values.open && values.at) throw new Problem('--open shows the files as they are now, so it does not go together with --at');
  if (values.engine && values.engine !== 'vision' && values.engine !== 'tesseract') throw new Problem('--engine is vision or tesseract');
  const root = resolve(values.repo);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Problem(`No such folder: ${values.repo}`);
  if (values.at) checkRef(root, values.at);

  const image = positionals[0] ?? (values.sim ? fromSimulator() : values.adb ? fromAndroid() : fromClipboard());
  if (!existsSync(image)) throw new Problem(`No such picture: ${image}`);
  if (values.svg) typeOf(readFileSync(image));

  const slow = setTimeout(() => process.stderr.write('Still reading the picture. After a restart macOS needs a minute or two for the first one.\n'), 12_000);
  const answer = await findScreen(image, { root, ref: values.at, top, lang: values.lang, engine: /** @type {any} */ (values.engine) }).finally(() => clearTimeout(slow));

  if (values.svg) writeFileSync(values.svg, annotate(image, answer));
  print(values.json ? JSON.stringify(answer, null, 2) + '\n' : report(answer));
  if (values.open && answer.candidates[0]) open(resolve(root, answer.candidates[0].file), answer.candidates[0].line);
  return answer.verdict === 'none' ? 1 : 0;
}

/** @param {string} text */
function print(text) {
  process.stdout.write(text);
  return 0;
}

/** @param {string} root @param {string} ref */
function checkRef(root, ref) {
  const works = (/** @type {string[]} */ ...args) => spawnSync('git', ['-C', root, 'rev-parse', ...args], { stdio: 'ignore' }).status === 0;
  if (!works('--git-dir')) throw new Problem(`--at needs a git repository, and ${root} is not in one`);
  if (!works('--verify', '--quiet', '--end-of-options', `${ref}^{commit}`)) throw new Problem(`No tag, branch or commit "${ref}" in this repository`);
}

/** @param {import('./find.js').Answer} answer */
function report(answer) {
  const paint = (/** @type {any} */ style, /** @type {string} */ text) => (process.stdout.isTTY && !process.env.NO_COLOR ? styleText(style, text) : text);
  const { texts, candidates, verdict } = answer;
  if (!texts.read) return 'There is no text in this picture, and text is all that grepshot can follow.\n';
  if (verdict === 'none') return `Not found. ${texts.read} texts in the picture, and none that is typical for one place in this code.\n`;
  const out = [];
  if (verdict === 'unsure') out.push(paint('yellow', 'Not sure. The picture has few texts that are typical for one screen. The best guesses:'), '');
  candidates.forEach((candidate, i) => {
    out.push(`${paint(i ? 'reset' : ['bold', 'green'], `${candidate.file}:${candidate.line}`)}`);
    for (const proof of candidate.proof.slice(0, i ? 2 : 4)) {
      const from = proof.from ? ` (in ${nameNextTo(proof.from, candidate.file)})` : '';
      out.push(`  ${paint('dim', String(proof.line).padStart(5))}  ${shorten(proof.text)}${paint('dim', from)}`);
    }
    out.push('');
  });
  out.push(paint('dim', `${texts.known} of ${texts.read} texts are known to the code${answer.language ? `, language: ${answer.language}` : ''}`), '');
  return out.join('\n');
}

/** The name of a file, with its folder when the name alone says little: a React project is full of index.tsx. @param {string} path @param {string} other */
function nameNextTo(path, other) {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  return /^index\./.test(name) || other.endsWith('/' + name) ? parts.slice(-2).join('/') : name;
}

const shorten = (/** @type {string} */ text) => (text.length > 60 ? text.slice(0, 59) + '…' : text);

/** @param {string} file @param {number} line */
function open(file, line) {
  const editor = process.env.VISUAL || process.env.EDITOR || 'code';
  const first = /^\s*(?:'([^']*)'|"([^"]*)"|(\S+))/.exec(editor);
  const name = (first?.[1] ?? first?.[2] ?? first?.[3] ?? '').replace(/^.*[\\/]/, '').replace(/\.(exe|cmd)$/i, '');
  const target = /^(code|cursor|windsurf|codium|code-insiders)$/.test(name)
    ? ['--goto', `${file}:${line}`]
    : /^(subl|zed|hx|mate)$/.test(name)
      ? [`${file}:${line}`]
      : /^(xed|idea|studio|webstorm|fleet)$/.test(name)
        ? ['--line', String(line), file]
        : [`+${line}`, file];
  // Like git does it: the shell reads the variable, so it may hold quotes and options.
  const { status, error } =
    process.platform === 'win32'
      ? spawnSync(editor, target.map((word) => `"${word}"`), { stdio: 'inherit', shell: true })
      : spawnSync('/bin/sh', ['-c', `${editor} "$@"`, editor, ...target], { stdio: 'inherit' });
  if (error || status === 126 || status === 127) throw new Problem(`Could not start the editor "${editor}". Set $EDITOR.`);
}
