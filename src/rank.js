// Turns "these texts are in the picture" into "this file draws it". Every text votes for the files that contain it.
// A text that stands in many files says little. Files that are built from other files inherit their votes, weakened,
// so a screen made of ten small parts still wins over each part.
import { fold, weight } from './fold.js';

/**
 * @typedef {{ file: number, at: number, via: number, origin: number, share: number, key: string | null }} Vote via, origin: the file where the text really stands, and where in it
 * @typedef {{ seen: import('./match.js').Seen, worth: number, votes: Map<number, Vote> }} Clue
 * @typedef {{ clue: Clue, vote: Vote, points: number }} Proof
 * @typedef {{ file: number, score: number, proofs: Proof[] }} Hit
 * @typedef {{ hits: Hit[], clues: Clue[], language: string }} Ranking
 */

export const SETTINGS = { rarity: 2.5, inherit: 0.55, inheritHeld: 0.8, depth: 2, spread: 0.5, sizePenalty: 0.16, sizeUnit: 12, otherLanguage: 0.45 };

/** @param {import('./match.js').Seen[]} seen @param {import('./index.js').Index} index @returns {Ranking} */
export function rank(seen, index) {
  const language = mainLanguage(seen);
  const users = usersOf(index);
  const clues = seen.map((s) => clue(s, index, users, language)).filter((c) => c.votes.size);
  /** @type {Map<number, Hit>} */
  const hits = new Map();
  for (const c of clues) {
    for (const vote of c.votes.values()) {
      let hit = hits.get(vote.file);
      if (!hit) hits.set(vote.file, (hit = { file: vote.file, score: 0, proofs: [] }));
      hit.proofs.push({ clue: c, vote, points: c.worth * vote.share });
    }
  }
  const sizes = new Map();
  for (const hit of hits.values()) {
    // The same words twice in the picture are one clue, and so are twenty rows of "%d posts" from one line of code. A line with t(`tab.${name}`) draws different ones.
    const seenBefore = new Set();
    hit.proofs = hit.proofs.sort((a, b) => b.points - a.points).filter(({ clue, vote }) => {
      const names = [clue.seen.unit.folded, `${vote.via}:${vote.origin}:${vote.key ?? ''}`];
      const isNew = !names.some((name) => seenBefore.has(name));
      for (const name of names) seenBefore.add(name);
      return isNew;
    });
    const sum = hit.proofs.reduce((n, p) => n + p.points, 0);
    hit.score = (sum * index.files[hit.file].weight) / (1 + SETTINGS.sizePenalty * Math.log2(1 + size(hit.file, index, sizes) / SETTINGS.sizeUnit));
  }
  return { hits: [...hits.values()].sort((a, b) => b.score - a.score), clues, language };
}

/** A picture is in one language, so texts of other languages are weaker clues. @param {import('./match.js').Seen[]} seen */
function mainLanguage(seen) {
  /** @type {Map<string, number>} */
  const sums = new Map();
  for (const { unit, matches } of seen) {
    /** @type {Map<string, number>} */
    const best = new Map();
    for (const { text, quality } of matches) {
      for (const { lang } of text.keys) best.set(lang, Math.max(best.get(lang) ?? 0, quality));
    }
    // A word that is the same in thirty languages does not tell which one it is.
    for (const [lang, quality] of best) sums.set(lang, (sums.get(lang) ?? 0) + (quality * Math.min(20, weight(unit.folded))) / Math.sqrt(best.size));
  }
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** @param {import('./match.js').Seen} seen @param {import('./index.js').Index} index @param {number[][]} users @param {string} language @returns {Clue} */
function clue(seen, index, users, language) {
  /** @type {Map<number, Vote>} */
  const votes = new Map();
  const vote = (/** @type {import('./index.js').Place} */ place, /** @type {number} */ share, /** @type {string | null} */ key) => {
    const old = votes.get(place.file);
    if (!old || old.share < share) votes.set(place.file, { file: place.file, at: place.at, via: place.file, origin: place.at, share, key });
  };
  for (const { text, quality } of seen.matches) {
    for (const place of text.places) vote(place, quality * (place.ui ? 1 : asWritten(seen.unit.text, place.raw)), null);
    for (const { key, lang } of text.keys) {
      const share = quality * (lang === language ? 1 : lang === '' || lang === 'en' ? 0.8 : SETTINGS.otherLanguage);
      for (const place of key.places) vote(place, share, key.name);
    }
  }
  const all = inherited(votes, index, users);
  // A text of a part that a hundred screens use says little about which of them it is.
  let holders = 0;
  for (const v of all.values()) holders += v.share * index.files[v.file].weight * (v.via === v.file ? 1 : SETTINGS.spread);
  const most = Math.log(Math.max(index.files.length, 300)); // in an app of five files a text is not less typical
  const rare = Math.max(0.03, (most - Math.log(holders + 0.6)) / most);
  const long = Math.min(1, 0.3 + weight(seen.unit.folded) / 18);
  return { seen, worth: rare ** SETTINGS.rarity * long, votes: all };
}

/** "Name" on the screen is hardly the "name" of a field in the code. @param {string} shown @param {string} raw */
function asWritten(shown, raw) {
  if (/^[a-z][\w.:/-]*$/.test(raw) && fold(raw) === fold(shown) && !shown.trim().startsWith(raw[0])) return 0.25;
  return /\s/.test(raw.trim()) ? 1 : 0.75;
}

/** @param {import('./index.js').Index} index */
function usersOf(index) {
  /** @type {number[][]} */
  const users = index.files.map(() => []);
  index.files.forEach((file, i) => {
    for (const target of file.uses.keys()) users[target].push(i);
  });
  return users;
}

/** @param {Map<number, Vote>} votes @param {import('./index.js').Index} index @param {number[][]} users */
function inherited(votes, index, users) {
  const all = new Map(votes);
  let layer = [...votes.values()];
  for (let step = 0; step < SETTINGS.depth; step++) {
    /** @type {Map<number, Vote>} */
    const next = new Map();
    for (const vote of layer) {
      const passed = index.files[vote.file].draws ? SETTINGS.inherit : SETTINGS.inheritHeld;
      const share = (vote.share * passed) / (1 + 0.5 * Math.log2(Math.max(1, users[vote.file].length)));
      if (share < 0.04) continue;
      for (const file of users[vote.file]) {
        const old = all.get(file);
        if (old && old.share >= share) continue;
        const at = position(index.files[file], vote.file);
        const won = { file, at, via: vote.via, origin: vote.origin, share, key: vote.key };
        all.set(file, won);
        next.set(file, won);
      }
    }
    layer = [...next.values()];
  }
  return all;
}

/** @param {import('./index.js').File} file @param {number} target */
const position = (file, target) => file.uses.get(target) ?? 0;

/** Texts in the file and, weakened, in the files it is built from. @param {number} file @param {import('./index.js').Index} index @param {Map<number, number>} known */
function size(file, index, known) {
  let sum = known.get(file);
  if (sum === undefined) {
    sum = index.files[file].texts;
    for (const target of index.files[file].uses.keys()) sum += SETTINGS.inherit * index.files[target].texts;
    known.set(file, sum);
  }
  return sum;
}
