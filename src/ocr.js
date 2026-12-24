// Reads the text in a picture: with Vision on a Mac, with Tesseract elsewhere. Nothing leaves the computer.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Problem } from './problem.js';

/**
 * A line of text in the picture. The box is in parts of the picture, from 0 to 1, from the top left corner.
 * @typedef {{ text: string, confidence: number, x: number, y: number, width: number, height: number }} Line
 * @typedef {{ width: number, height: number, lines: Line[] }} Page
 */

/** @param {string} command @param {string[]} args @param {number} [seconds] @returns {Promise<string>} */
const run = (command, args, seconds = 300) =>
  new Promise((resolve, reject) => {
    execFile(command, args, { maxBuffer: 1 << 26, timeout: seconds * 1000 }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr: String(stderr) }));
      else resolve(String(stdout));
    });
  });

/**
 * @param {string} image path
 * @param {{ engine?: 'vision' | 'tesseract', lang?: string }} [options]
 * @returns {Promise<Page>}
 */
export async function readText(image, options = {}) {
  const engine = options.engine ?? (process.platform === 'darwin' ? 'vision' : 'tesseract');
  return engine === 'vision' ? vision(image, options.lang) : tesseract(image, options.lang);
}

/** @param {string} image @param {string} [lang] @returns {Promise<Page>} */
async function vision(image, lang = 'auto') {
  const script = fileURLToPath(new URL('./vision.jxa.js', import.meta.url));
  // macOS prepares its models at the first use, and gives up when several programs ask at the same time.
  // The next try, which has to be a new process, finds more of them ready.
  for (const extra of [[], [], ['processor']]) {
    try {
      return JSON.parse(await run('osascript', ['-l', 'JavaScript', script, image, lang, ...extra]));
    } catch (error) {
      if (/** @type {any} */ (error).killed) break; // no answer in five minutes
      const message = /Error: (?:Error: )?(.*?)(?: \(-?\d+\))?\s*$/.exec(/** @type {any} */ (error).stderr ?? '')?.[1];
      if (message !== 'busy') throw new Problem(`Could not read ${image}: ${message ?? /** @type {Error} */ (error).message}`);
    }
  }
  throw new Problem('The text recognition of macOS does not answer, which happens when the computer is very busy. Please try again later, or add --engine tesseract.');
}

/** @param {string} image @param {string} [lang] @returns {Promise<Page>} */
async function tesseract(image, lang = 'eng') {
  let table;
  try {
    table = await run('tesseract', [image, 'stdout', '-l', lang, '--psm', '11', 'tsv']);
  } catch (error) {
    if (/** @type {any} */ (error).code === 'ENOENT') {
      throw new Problem('Tesseract is not installed. Install it (apt install tesseract-ocr, winget install UB-Mannheim.TesseractOCR), or run grepshot on a Mac, which needs nothing.');
    }
    const unknown = /Failed loading language '([^']+)'/.exec(/** @type {any} */ (error).stderr ?? '')?.[1];
    if (unknown) throw new Problem(`Tesseract has no data for the language "${unknown}". See "tesseract --list-langs"; Japanese is jpn, German is deu.`);
    throw new Problem(`Could not read ${image}: ${/** @type {any} */ (error).stderr?.trim().split('\n').pop() || /** @type {Error} */ (error).message}`);
  }
  return parseTsv(table);
}

/** @param {string} table the TSV output of Tesseract @returns {Page} */
export function parseTsv(table) {
  let width = 1;
  let height = 1;
  /** @type {Map<string, { words: string[], sum: number, left: number, top: number, right: number, bottom: number }>} */
  const lines = new Map();
  for (const row of table.split('\n').slice(1)) {
    const cell = row.split('\t');
    if (cell.length < 12) continue;
    const [level, , block, paragraph, line] = cell;
    const [left, top, w, h, confidence] = cell.slice(6, 11).map(Number);
    if (level === '1') [width, height] = [w, h];
    const word = cell.slice(11).join('\t').trim();
    if (level !== '5' || !word || confidence < 30) continue;
    const id = [block, paragraph, line].join('.');
    const known = lines.get(id);
    if (known) {
      known.words.push(word);
      known.sum += confidence;
      known.left = Math.min(known.left, left);
      known.top = Math.min(known.top, top);
      known.right = Math.max(known.right, left + w);
      known.bottom = Math.max(known.bottom, top + h);
    } else lines.set(id, { words: [word], sum: confidence, left, top, right: left + w, bottom: top + h });
  }
  return {
    width,
    height,
    lines: [...lines.values()].map((l) => ({
      text: l.words.join(' '),
      confidence: l.sum / l.words.length / 100,
      x: l.left / width,
      y: l.top / height,
      width: (l.right - l.left) / width,
      height: (l.bottom - l.top) / height,
    })),
  };
}
