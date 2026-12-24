// Brings a text to the form in which it is compared. Text recognition loses spaces and accents and mixes up
// l, I and 1, so none of that may matter.
import { HOLE } from './literals.js';

/** @param {string} text @returns {string} letters and digits only, holes kept, no hole twice in a row */
export function fold(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}\u0001\u3099\u309a]+/gu, '') // the two kept marks make か into が
    .normalize('NFC')
    .replace(/ß/g, 'b') // read as B more often than not
    .replace(/[l1|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\u0001{2,}/g, HOLE);
}

const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** How much a text says: letters and digits, Chinese, Japanese and Korean signs count twice. @param {string} folded */
export function weight(folded) {
  let sum = 0;
  for (const c of folded) sum += c === HOLE ? 0 : WIDE.test(c) ? 2 : 1;
  return sum;
}
