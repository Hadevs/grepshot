// Which files belong to the app, and how to read them: from the working tree or from a commit.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { extension, inTranslations, languageOf } from './paths.js';
import { Problem } from './problem.js';

const CODE = new Set(['swift', 'm', 'mm', 'kt', 'java', 'dart', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'vue', 'svelte', 'html', 'astro', 'cs']);
const LAYOUT = new Set(['xml', 'xib', 'storyboard', 'xaml', 'axaml']);
const TABLE = new Set(['strings', 'stringsdict', 'xcstrings', 'arb', 'json', 'json5', 'yml', 'yaml', 'po', 'resx']);

// Folders and names that repeat the app's texts without drawing them.
const SKIP = new RegExp([
  String.raw`(^|/)(node_modules|\.git|\.github|Pods|Carthage|DerivedData|vendor|third_party|dist|build|\.dart_tool|__tests__|__mocks__|__snapshots__|androidTest|e2e|fixtures?)/`,
  String.raw`(^|/)(tests?|[A-Z]\w*Tests?|spec|testFixtures|\w+-tests?)/`,
  String.raw`(Tests?|Spec|Mocks?|Fakes?|Snapshots?)\.(swift|kt|java|m)$`,
  String.raw`[._-](test|tests|spec|stories|mock)\.\w+$`,
  String.raw`\.min\.js$`,
].join('|'));
const GENERATED_NAME = /(\.(g|freezed|gr|pb|gen|generated)\.\w+|[+_.-]generated\.\w+|(^|\/)(app_)?localizations(_\w+)?\.dart|(^|\/)R\.(swift|generated\.swift))$/i;
const GENERATED_TEXT = /@generated|do not (edit|modify)|^\W*((this|the) (file|code|class) (is|was|has been) )?(auto(matically)?[- ]?)?generated (by|using|with|from|file|code)\b/im;

const MAX_CODE = 1_500_000;
const MAX_TABLE = 30_000_000;

/** @param {string} path @returns {'code' | 'layout' | 'table' | null} */
export function kindOf(path) {
  const ext = extension(path);
  if (/(^|\/)(values|composeResources)[^/]*\/(values[^/]*\/)?[^/]*\.xml$/.test(path)) return 'table';
  if (/^([jt]s|mjs)$/.test(ext) && inTranslations(path) && languageOf(path)) return 'table'; // i18n/en.ts
  if (CODE.has(ext)) return 'code';
  if (LAYOUT.has(ext)) return 'layout';
  if (TABLE.has(ext)) return 'table';
  return null;
}

/**
 * @typedef {object} SourceFile
 * @property {string} path relative to the root, with forward slashes
 * @property {'code' | 'layout' | 'table'} kind
 * @property {string} text
 */

const git = (/** @type {string} */ root, /** @type {string[]} */ args, /** @type {string | undefined} */ input = undefined) =>
  execFileSync('git', ['-C', root, ...args], {
    input,
    maxBuffer: 2 ** 31 - 1,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, // a partial clone would download thousands of files one by one
  });

/** @param {string} root @returns {string[]} */
function walk(root) {
  /** @type {string[]} */
  const found = [];
  const visit = (/** @type {string} */ dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = relative(root, join(dir, entry.name)).split(sep).join('/');
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !SKIP.test(path + '/')) visit(join(dir, entry.name));
      } else if (entry.isFile()) found.push(path);
    }
  };
  visit(root);
  return found;
}

const wanted = (/** @type {string} */ path) => kindOf(path) !== null && !SKIP.test(path) && !GENERATED_NAME.test(path);

const usable = (/** @type {string} */ path, /** @type {string} */ text) =>
  kindOf(path) === 'table' || !GENERATED_TEXT.test(text.slice(0, 400));

/**
 * All files of the app under `root`. With `ref` they are read from that commit, tag or branch.
 * @param {string} root
 * @param {string} [ref]
 * @returns {SourceFile[]}
 */
export function readFiles(root, ref) {
  return ref ? readCommit(root, ref) : readTree(root);
}

/** @param {string} root @returns {SourceFile[]} */
function readTree(root) {
  let paths;
  try {
    paths = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString().split('\0');
  } catch {
    paths = walk(root);
  }
  /** @type {SourceFile[]} */
  const files = [];
  for (const path of new Set(paths)) {
    if (!wanted(path)) continue;
    const kind = /** @type {SourceFile['kind']} */ (kindOf(path));
    let bytes;
    try {
      if (statSync(join(root, path)).size > (kind === 'table' ? MAX_TABLE : MAX_CODE)) continue;
      bytes = readFileSync(join(root, path));
    } catch {
      continue; // deleted, or outside a sparse checkout
    }
    const text = decode(bytes);
    if (usable(path, text)) files.push({ path, kind, text });
  }
  return files;
}

/** @param {string} root @param {string} ref @returns {SourceFile[]} */
function readCommit(root, ref) {
  const prefix = git(root, ['rev-parse', '--show-prefix']).toString().trim();
  const commit = git(root, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).toString().trim();
  const list = git(root, ['ls-tree', '-r', '-z', '--full-tree', commit, ...(prefix ? ['--', prefix] : [])]).toString().split('\0');
  let entries = list.flatMap((line) => {
    const m = /^\d+ blob ([0-9a-f]+)\t(.*)$/s.exec(line);
    const path = m ? m[2].slice(prefix.length) : '';
    return m && wanted(path) ? [{ id: m[1], path, size: 0 }] : [];
  });
  const ask = (/** @type {string} */ how) => git(root, ['cat-file', how], entries.map((e) => e.id + '\n').join(''));
  const sizes = ask('--batch-check').toString().split('\n');
  const missing = sizes.filter((line) => line.endsWith(' missing')).length;
  if (missing) throw new Problem(`This is a partial clone: ${missing} files of ${ref} are not on this computer. Check it out first: git checkout ${ref}`);
  entries.forEach((entry, i) => (entry.size = Number(sizes[i].split(' ')[2])));
  entries = entries.filter((e) => e.size <= (kindOf(e.path) === 'table' ? MAX_TABLE : MAX_CODE));
  const out = ask('--batch');
  /** @type {SourceFile[]} */
  const files = [];
  let at = 0;
  for (const { path, size } of entries) {
    const start = out.indexOf(10, at) + 1;
    const text = decode(out.subarray(start, start + size));
    at = start + size + 1;
    if (usable(path, text)) files.push({ path, kind: /** @type {SourceFile['kind']} */ (kindOf(path)), text });
  }
  return files;
}

/** Old .strings files are often UTF-16. @param {Buffer} bytes */
function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.toString('utf16le', 2);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2, bytes.length - (bytes.length % 2))).swap16().toString('utf16le');
  return bytes.toString('utf8').replace(/^\ufeff/, '');
}
