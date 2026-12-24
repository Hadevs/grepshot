// The whole way from a picture to files, without printing anything. This is also the API of the package.
import { readFiles } from './files.js';
import { buildIndex, lineAt } from './index.js';
import { matchTexts } from './match.js';
import { rank } from './rank.js';
import { readText } from './ocr.js';
import { weight } from './fold.js';
import { Problem } from './problem.js';

/**
 * @typedef {object} Place
 * @property {string} text as it stands in the picture
 * @property {string} file
 * @property {number} line
 * @property {string | null} key of the translation, when the text comes from one
 * @property {{ x: number, y: number, width: number, height: number }} box in parts of the picture, from 0 to 1
 *
 * @typedef {object} Candidate
 * @property {string} file
 * @property {number} line where the strongest text stands or, when it is in a part of the screen, where that part is used
 * @property {number} score
 * @property {number} texts how many texts of the picture lead to this file
 * @property {{ text: string, line: number, from: string | null }[]} proof `from` names the part that holds the text
 *
 * @typedef {object} Answer
 * @property {'found' | 'unsure' | 'none'} verdict
 * @property {Candidate[]} candidates the best one first
 * @property {Place[]} places where each text of the picture stands in the code
 * @property {string} language of the texts in the picture, as the translation files call it, or ""
 * @property {{ read: number, known: number }} texts read in the picture, and known to the code
 * @property {{ width: number, height: number }} picture in pixels
 */

/**
 * Measured with screenshots of other apps: below `show` nothing is reported, from `sure` on the answer comes without
 * a warning. One long sentence, read well, is enough as well: apps share short words, but hardly ever sentences.
 */
export const LIMITS = { show: 0.35, sure: 1, sentence: 20 };

/**
 * @param {string} image path to a PNG, JPEG or anything else that the text recognition opens
 * @param {{ root?: string, ref?: string, top?: number, engine?: 'vision' | 'tesseract', lang?: string }} [options]
 * @returns {Promise<Answer>}
 */
export async function findScreen(image, options = {}) {
  const { root = process.cwd(), ref, top = 3 } = options;
  const reading = readText(image, options);
  reading.catch(() => {}); // reported below, after the index
  const sources = readFiles(root, ref);
  if (!sources.length) throw new Problem(`No source code that grepshot knows in ${root}`);
  return answer(await reading, buildIndex(sources), top);
}

/** @param {import('./ocr.js').Page} page @param {import('./index.js').Index} index @param {number} [top] @returns {Answer} */
export function answer(page, index, top = 3) {
  const seen = matchTexts(page.lines, index.texts);
  const { hits, clues, language } = rank(seen, index);
  const best = hits[0]?.score ?? 0;
  const proofs = hits[0]?.proofs ?? [];
  const several = best >= LIMITS.sure && proofs.filter((p) => p.points > 0.25).length > 1;
  const sentence = proofs.some(({ clue, points }) => points > 0.5 && clue.seen.matches[0].quality > 0.85 && weight(clue.seen.unit.folded) >= LIMITS.sentence);
  const verdict = best < LIMITS.show ? 'none' : several || sentence ? 'found' : 'unsure';
  const line = (/** @type {number} */ file, /** @type {number} */ at) => lineAt(index.files[file].source, at);
  const uses = (/** @type {number} */ file) => [...index.files[file].uses.keys()];
  const near = (/** @type {number} */ a, /** @type {number} */ b) => a === b || uses(a).some((part) => part === b || uses(part).includes(b));

  return {
    verdict,
    language,
    picture: { width: page.width, height: page.height },
    texts: { read: page.lines.length, known: clues.length },
    candidates: verdict === 'none' ? [] : hits.slice(0, top).filter((hit) => hit.score > best * 0.25).map((hit) => ({
      file: index.files[hit.file].path,
      line: line(hit.file, hit.proofs[0].vote.at),
      score: Number(hit.score.toFixed(2)),
      texts: hit.proofs.length,
      proof: hit.proofs.slice(0, 5).map(({ clue, vote }) => ({
        text: clue.seen.unit.text,
        line: line(hit.file, vote.at),
        from: vote.via === hit.file ? null : index.files[vote.via].path,
      })),
    })),
    places: verdict === 'none' ? [] : clues.flatMap((clue) => {
      // Of all files with this text take one of the best candidates, or else a part of one.
      const votes = hits.slice(0, top).flatMap((hit) => clue.votes.get(hit.file) ?? []).filter((vote) => vote.share > 0.2);
      const via = (votes.find((vote) => vote.via === vote.file && near(votes[0].file, vote.file)) ?? votes[0])?.via;
      const vote = via !== undefined ? clue.votes.get(via) : undefined;
      if (!vote) return [];
      const boxes = clue.seen.unit.lines.map((i) => page.lines[i]);
      const x = Math.min(...boxes.map((b) => b.x));
      const y = Math.min(...boxes.map((b) => b.y));
      return [{
        text: clue.seen.unit.text,
        file: index.files[vote.file].path,
        line: line(vote.file, vote.at),
        key: vote.key,
        box: { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y },
      }];
    }),
  };
}
