// Finds which of the app's texts stand in the picture, in spite of recognition mistakes, line breaks and filled in values.
import { HOLE } from './literals.js';
import { fold, weight } from './fold.js';

/**
 * One text of the picture: a line, or several lines that belong together.
 * @typedef {{ text: string, folded: string, lines: number[] }} Unit
 * @typedef {{ text: import('./index.js').Text, quality: number }} Match
 * @typedef {{ unit: Unit, matches: Match[] }} Seen
 */

/** @param {import('./ocr.js').Line[]} lines @param {import('./index.js').Text[]} texts @returns {Seen[]} */
export function matchTexts(lines, texts) {
  const units = groups(lines);
  const candidates = shortlist(units, texts);
  /** @type {Seen[]} */
  const all = [];
  units.forEach((unit, i) => {
    /** @type {Match[]} */
    const matches = [];
    for (const text of candidates[i]) {
      const quality = compare(unit.folded, text.folded, unit.lines.length > 1);
      if (quality > 0) matches.push({ text, quality });
    }
    if (!matches.length) return;
    matches.sort((a, b) => b.quality - a.quality);
    all.push({ unit, matches: matches.filter((m) => m.quality > matches[0].quality - 0.15) });
  });
  // A line belongs to one text. Several lines are one paragraph when that explains more than the lines on their own.
  const value = (/** @type {Seen} */ s) => s.matches[0].quality * weight(s.unit.folded);
  const single = new Map(all.filter((s) => s.unit.lines.length === 1).map((s) => [s.unit.lines[0], s]));
  const gain = (/** @type {Seen} */ s) => value(s) - s.unit.lines.reduce((sum, line) => sum + (single.has(line) ? value(/** @type {Seen} */ (single.get(line))) : 0), 0);
  const paragraphs = all.filter((s) => s.unit.lines.length > 1).map((s) => ({ s, gain: gain(s) })).filter((p) => p.gain >= 0);
  /** @type {Set<number>} */
  const taken = new Set();
  /** @type {Seen[]} */
  const seen = [];
  for (const s of [...paragraphs.sort((a, b) => b.gain - a.gain).map((p) => p.s), ...single.values()]) {
    if (s.unit.lines.some((line) => taken.has(line))) continue;
    for (const line of s.unit.lines) taken.add(line);
    seen.push(s);
  }
  return seen.sort((a, b) => a.unit.lines[0] - b.unit.lines[0]);
}

/** Single lines, and runs of lines that look like one paragraph. @param {import('./ocr.js').Line[]} lines @returns {Unit[]} */
function groups(lines) {
  /** @type {Unit[]} */
  const units = [];
  const follows = (/** @type {number} */ a, /** @type {number} */ b) => {
    const [p, q] = [lines[a], lines[b]];
    const gap = q.y - (p.y + p.height);
    const size = Math.max(p.height, q.height);
    const centre = Math.abs(p.x + p.width / 2 - q.x - q.width / 2) < 0.03;
    const right = Math.abs(p.x + p.width - q.x - q.width) < 0.02;
    return gap > -0.6 * size && gap < 1.1 * size && Math.min(p.height, q.height) > 0.6 * size && (Math.abs(p.x - q.x) < 0.02 || centre || right);
  };
  /** @type {number[][]} */
  const runs = lines.map((_, i) => [i]);
  for (let start = 0; start < lines.length; start++) {
    let run = [start];
    while (run.length < 8) {
      const last = run[run.length - 1];
      let next = -1;
      for (let j = 0; j < lines.length; j++) {
        if (!run.includes(j) && lines[j].y > lines[last].y && follows(last, j) && (next < 0 || lines[j].y < lines[next].y)) next = j;
      }
      if (next < 0) break;
      run = [...run, next];
      runs.push(run);
    }
  }
  for (const run of runs) {
    const text = run.map((i) => lines[i].text).join(' ');
    const folded = fold(text);
    if (weight(folded) >= 2 && /\p{L}/u.test(folded)) units.push({ text, folded, lines: run });
  }
  return units;
}

/**
 * For every unit the texts that share the most short pieces with it: three letters, or two signs of a script without spaces.
 * The pieces are numbers, not strings: this runs over every text of the app.
 * @param {Unit[]} units @param {import('./index.js').Text[]} texts
 */
function shortlist(units, texts) {
  const pieces = units.map((unit) => new Set(pieceNumbers(unit.folded)));
  /** @type {Map<number, number[]>} */
  const holders = new Map();
  for (const set of pieces) for (const piece of set) holders.set(piece, []);
  /** @type {Map<string, number>} */
  const exact = new Map();
  const sizes = texts.map((text, id) => {
    exact.set(text.folded, id);
    const all = pieceNumbers(text.folded);
    for (const piece of all) {
      const list = holders.get(piece);
      if (list && list[list.length - 1] !== id) list.push(id);
    }
    return all.length;
  });
  const sums = new Float64Array(texts.length);
  return units.map((unit, i) => {
    /** @type {number[]} */
    const touched = [];
    let total = 0;
    for (const piece of pieces[i]) {
      const list = /** @type {number[]} */ (holders.get(piece));
      const rare = Math.log(1 + texts.length / (1 + list.length));
      total += rare;
      for (const id of list) {
        if (sums[id] === 0) touched.push(id);
        sums[id] += rare;
      }
    }
    const mean = total / (pieces[i].size || 1);
    /** @type {[number, number][]} */
    const good = [];
    for (const id of touched) {
      const size = sizes[id] * mean;
      const score = sums[id] / Math.min(total, size) + sums[id] / (total + size);
      if (score > 0.6) good.push([id, score]);
      sums[id] = 0;
    }
    const best = good.sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
    const same = exact.get(unit.folded);
    if (same !== undefined && !best.includes(same)) best.push(same);
    return best.map((id) => texts[id]);
  });
}

/** @param {string} folded */
function pieceNumbers(folded) {
  const found = [];
  for (let i = 0; i + 1 < folded.length; i++) {
    const a = folded.charCodeAt(i);
    const b = folded.charCodeAt(i + 1);
    if (a === 1 || b === 1) continue;
    if (a > 0x2fff) found.push(a * 65536 + b);
    else if (i + 2 < folded.length) {
      const c = folded.charCodeAt(i + 2);
      if (c !== 1) found.push((a * 65536 + b) * 65536 + c);
    }
  }
  return found;
}

/**
 * How well a text of the app explains a text of the picture: 1 is letter by letter, 0 is not at all.
 * @param {string} unit @param {string} text @param {boolean} joined the unit is made of several lines, so it must fit as a whole
 */
export function compare(unit, text, joined) {
  if (unit === text) return 1;
  const size = weight(unit);
  const fixed = weight(text);
  if (fixed < 2 || size < 3) return 0;
  const mistakes = size < 6 ? 0 : size < 9 ? 1 : Math.ceil(size * 0.18);
  if (text.includes(HOLE)) {
    // Holes swallow anything, so only the fixed letters count: "%s by %s" fits every text with "by" in it.
    if (fixed < 3) return 0;
    const known = Math.min(1, fixed / size);
    const allowed = fixed < 7 ? 0 : fixed < 12 ? 1 : Math.ceil(fixed * 0.12);
    const cost = known < (joined ? 0.6 : 0.3) ? Infinity : distance(unit, text, false, allowed);
    if (cost <= allowed) return (0.95 - cost / size) * (0.45 + 0.55 * known);
  } else if (Math.abs(unit.length - text.length) <= mistakes) {
    const cost = distance(unit, text, false, mistakes);
    if (cost <= mistakes) return 0.97 - cost / size;
  }
  if (joined) return 0;
  // A line of a longer text, or a text that was cut off with "…".
  if (size >= 9 && fixed > size) {
    if (text.includes(unit)) return 0.55 + 0.3 * Math.min(1, size / Math.min(fixed, 60));
    const cost = text.length > 800 ? Infinity : distance(unit, text, true, mistakes);
    if (cost <= Math.floor(size * 0.12)) return 0.5 + 0.25 * Math.min(1, size / Math.min(fixed, 60)) - cost / size;
  }
  // A text next to a value or an icon that was read as letters.
  if (fixed >= 5 && !text.includes(HOLE) && fixed < size && fixed / size >= 0.4 && unit.includes(text)) return 0.35 + 0.45 * (fixed / size);
  return 0;
}

/**
 * Edit distance in which a hole of `b` stands for any letters. With `freeEnds` the rest of `b` before and after costs nothing,
 * but then each letter in a hole costs a quarter, or a long text with a hole would explain every line.
 * @param {string} a @param {string} b @param {boolean} freeEnds @param {number} limit stop when it cannot stay within
 */
function distance(a, b, freeEnds, limit) {
  const inHole = freeEnds ? 1 : 0;
  let row = new Uint16Array(a.length + 1);
  let next = new Uint16Array(a.length + 1);
  for (let i = 0; i <= a.length; i++) row[i] = i * 4;
  let best = freeEnds ? row[a.length] : Infinity;
  for (let j = 1; j <= b.length; j++) {
    const hole = b[j - 1] === HOLE;
    next[0] = freeEnds ? 0 : hole ? row[0] : row[0] + 4;
    let low = next[0];
    for (let i = 1; i <= a.length; i++) {
      next[i] = hole ? Math.min(row[i], next[i - 1] + inHole) : Math.min(row[i - 1] + (a[i - 1] === b[j - 1] ? 0 : 4), row[i] + 4, next[i - 1] + 4);
      if (next[i] < low) low = next[i];
    }
    [row, next] = [next, row];
    if (freeEnds) best = Math.min(best, row[a.length]);
    else if (low > limit * 4) return Infinity;
  }
  return (freeEnds ? best : row[a.length]) / 4;
}
