// Finds the texts written in source code. Not a full parser for any language: a small scanner that knows
// how each one writes strings, comments and placeholders, and that recovers at the next line when it is wrong.

/** Stands for a value that is only known at run time: `\(name)`, `$name`, `${name}`, `%s`, `{count}`. */
export const HOLE = '\u0001';

/**
 * @typedef {object} Literal
 * @property {string} text with HOLE in the place of every placeholder
 * @property {number} at offset in the file
 * @property {boolean} ui true for text that can only be there to be shown, such as a text node in JSX
 */

/** @typedef {{ quotes: string[], triple: boolean, hole: RegExp | null, open: string | null }} Rules */

/** @type {Record<string, Rules>} */
const RULES = {
  swift: { quotes: ['"'], triple: true, hole: null, open: '\\(' },
  kt: { quotes: ['"'], triple: true, hole: /\$[A-Za-z_]\w*/y, open: '${' },
  dart: { quotes: ['"', "'"], triple: true, hole: /\$[A-Za-z_]\w*/y, open: '${' },
  java: { quotes: ['"'], triple: true, hole: null, open: null },
  cs: { quotes: ['"'], triple: true, hole: /\{\w[^{}"\n]*\}/y, open: null },
  m: { quotes: ['"'], triple: false, hole: null, open: null },
  js: { quotes: ['"', "'", '`'], triple: false, hole: null, open: '${' },
};
const ALIAS = { mm: 'm', jsx: 'js', ts: 'js', tsx: 'js', mjs: 'js', vue: 'js', svelte: 'js', html: 'js', astro: 'js' };
const MARKUP = new Set(['jsx', 'tsx', 'js', 'vue', 'svelte', 'html', 'astro']);

const ESCAPES = /** @type {Record<string, string>} */ ({ n: '\n', t: ' ', r: ' ', b: '', f: '', v: '', 0: '', '\n': '' });

/** @param {string} source @param {string} ext @returns {Literal[]} */
export const codeLiterals = (source, ext) => readCode(source, ext).literals;

/**
 * The texts in a file, and the file without comments and imports, in which every offset is still the same.
 * @param {string} source @param {string} ext @returns {{ literals: Literal[], code: string }}
 */
export function readCode(source, ext) {
  const rules = RULES[/** @type {Record<string, string>} */ (ALIAS)[ext] ?? ext];
  if (!rules) return { literals: [], code: source };
  /** @type {Literal[]} */
  let literals = [];
  /** @type {[number, number][]} */
  const comments = [];
  const clean = scan(source, 0, source.length, rules, literals, comments);
  if (MARKUP.has(ext)) {
    if (TEMPLATES.has(ext)) literals = literals.flatMap((literal) => boundAttribute(source, literal, rules));
    for (const literal of literals) literal.text = entities(literal.text);
    textNodes(clean, literals);
  }
  let code = '';
  let kept = 0;
  for (const [from, to] of comments) {
    code += source.slice(kept, from) + blank(source.slice(from, to));
    kept = to;
  }
  code = (code + source.slice(kept)).replace(rules === RULES.js ? JS_IMPORT : IMPORT, blank);
  // The path in an import is no text of the app.
  return { literals: literals.filter(({ text, at }) => code[at] !== ' ' && !/^\.\.?\//.test(text)), code };
}

const blank = (/** @type {string} */ s) => s.replace(/[^\n]/g, ' ');
const JS_IMPORT = /^[ \t]*(?:import|export)\s[\w*${}\s,]*?\bfrom\s*['"][^'"\n]*['"]|^[ \t]*import\s*['"][^'"\n]*['"]|\b(?:import|require)\(\s*['"][^'"\n]*['"]\s*\)/gm;
const IMPORT = /^[ \t]*(?:(?:@testable |public )?import|package|#import|#include|@import)\b.*$|^[ \t]*using [\w.= ]+;/gm;

/** In these files an attribute may hold an expression: `:label="$t('save')"`, `[title]="'save' | translate"`. */
const TEMPLATES = new Set(['vue', 'html', 'svelte']);

/** @param {string} source @param {Literal} literal @param {Rules} rules @returns {Literal[]} */
function boundAttribute(source, literal, rules) {
  if (source[literal.at] !== '"' || !/['`]/.test(literal.text)) return [literal];
  const bound = /[\s"'](?::|v-|@|#|\[|\*|\()[\w.:\-[\]()]*=$/.test(source.slice(Math.max(0, literal.at - 60), literal.at));
  if (!bound && !literal.text.includes('{{')) return [literal];
  const end = source.indexOf('"', literal.at + 1);
  /** @type {Literal[]} */
  const inner = [];
  scan(source, literal.at + 1, end < 0 ? source.length : end, rules, inner);
  return bound ? inner : [literal, ...inner];
}

/**
 * Collects strings between `from` and `to`. Returns the source with comments and strings blanked, same length.
 * @param {string} s @param {number} from @param {number} to @param {Rules} rules @param {Literal[]} found
 * @param {[number, number][]} [comments] where they are, is added here
 */
function scan(s, from, to, rules, found, comments = []) {
  const parts = [];
  let kept = from;
  const erase = (/** @type {number} */ a, /** @type {number} */ b) => {
    parts.push(s.slice(kept, a), blank(s.slice(a, b)));
    kept = b;
  };
  const comment = (/** @type {number} */ a, /** @type {number} */ b) => {
    erase(a, b);
    comments.push([a, b]);
  };
  let i = from;
  while (i < to) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/' && s[i - 1] !== ':') {
      const end = lineEnd(s, i, to);
      comment(i, end);
      i = end;
    } else if (c === '/' && s[i + 1] === '*') {
      const close = s.indexOf('*/', i + 2);
      const end = close < 0 || close > to ? to : close + 2;
      comment(i, end);
      i = end;
    } else if (c === '<' && s.startsWith('<!--', i)) {
      const close = s.indexOf('-->', i + 4);
      const end = close < 0 || close > to ? to : close + 3;
      comment(i, end);
      i = end;
    } else if (c === "'" && /\p{L}/u.test(s[i - 1] ?? '') && /\p{L}/u.test(s[i + 1] ?? '')) {
      i++; // an apostrophe: don't
    } else if (rules.quotes.includes(c)) {
      const end = string(s, i, to, rules, found);
      if (end > i) {
        erase(i, end);
        i = end;
      } else i++;
    } else if (c === "'" && !rules.quotes.includes("'")) {
      // a character such as '"' in Java and Kotlin
      const m = /^'(\\.[^']{0,8}|[^'\\\n])'/.exec(s.slice(i, i + 12));
      i += m ? m[0].length : 1;
    } else i++;
  }
  parts.push(s.slice(kept, to));
  return parts.join('');
}

const lineEnd = (/** @type {string} */ s, /** @type {number} */ i, /** @type {number} */ to) => {
  const end = s.indexOf('\n', i);
  return end < 0 || end > to ? to : end;
};

/**
 * Reads the string that starts at `start`. Returns the offset after it, or `start` when it is not a string.
 * @param {string} s @param {number} start @param {number} to @param {Rules} rules @param {Literal[]} found
 */
function string(s, start, to, rules, found) {
  const q = s[start];
  const triple = rules.triple && s.startsWith(q.repeat(3), start);
  const raw = s[start - 1] === '#' || (s[start - 1] === 'r' && !/\w/.test(s[start - 2] ?? '')) || (s[start - 1] === '@' && rules === RULES.cs);
  const close = triple ? q.repeat(3) : q;
  const multiline = triple || q === '`';
  let text = '';
  /** @type {Literal[]} */
  const inner = [];
  let i = start + close.length;
  while (i < to) {
    const c = s[i];
    if (s.startsWith(close, i)) {
      if (triple) while (s[i + 3] === q) i++; // """" at the end: the first quote belongs to the text
      found.push({ text: triple ? text.replace(/[ \t]*\n[ \t]*/g, '\n') : text, at: start, ui: false }, ...inner);
      return i + close.length;
    }
    if (c === '\n' && !multiline) return start;
    if (!raw && rules.open && s.startsWith(rules.open, i)) {
      const end = balanced(s, i + rules.open.length, to, rules.open.endsWith('(') ? '(' : '{');
      if (end < 0) return start;
      scan(s, i + rules.open.length, end, rules, inner);
      text += HOLE;
      i = end + 1;
      continue;
    }
    if (!raw && rules.hole) {
      rules.hole.lastIndex = i;
      const m = rules.hole.exec(s);
      if (m) {
        text += HOLE;
        i += m[0].length;
        continue;
      }
    }
    if (c === '\\' && !raw) {
      const u = /^\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2}))/.exec(s.slice(i, i + 12));
      if (u) {
        text += character(parseInt(u[1] ?? u[2] ?? u[3], 16));
        i += u[0].length;
      } else {
        text += ESCAPES[s[i + 1]] ?? s[i + 1] ?? '';
        i += 2;
      }
      continue;
    }
    text += c;
    i++;
  }
  return start;
}

/** @param {number} code */
export const character = (code) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');

/** Offset of the bracket that closes the one before `i`, or -1. Strings inside may contain brackets.
 * @param {string} s @param {number} i @param {number} to @param {'(' | '{'} open */
function balanced(s, i, to, open) {
  const shut = open === '(' ? ')' : '}';
  let depth = 1;
  for (const limit = Math.min(to, i + 4000); i < limit; i++) {
    const c = s[i];
    if (c === '"') {
      const end = s.indexOf('"', i + 1);
      if (end > 0 && !s.slice(i, end).includes('\n')) i = end;
    } else if (c === open) depth++;
    else if (c === shut && --depth === 0) return i;
  }
  return -1;
}

/**
 * Text between tags: `<b>Total: {sum}</b>`. An expression in braces is a hole, `{#if}` and `{:else}` end a text.
 * @param {string} s with strings and comments blanked @param {Literal[]} found
 */
function textNodes(s, found) {
  for (let tag = s.indexOf('>'); tag >= 0; tag = s.indexOf('>', tag + 1)) {
    if (s[tag - 1] === '=' || s[tag - 1] === '-') continue; // => and ->
    let text = '';
    let start = -1;
    const end = () => {
      if (start >= 0 && /\p{L}/u.test(text) && !CODE.test(text.replace(/&#?\w+;/g, ' '))) found.push({ text: entities(text), at: start, ui: true });
      text = '';
      start = -1;
    };
    for (let i = tag + 1; i < s.length && i - tag < 3000; i++) {
      const c = s[i];
      if (c === '<') {
        end();
        break;
      }
      if (c === '>' || c === '}') break;
      if (c === '{') {
        const close = balanced(s, i + 1, s.length, '{');
        if (close < 0) break;
        const inside = s.slice(i + 1, close).trim();
        if (/^[#:/@]/.test(inside)) end();
        else text += inside.replace(/[{}\s]/g, '') ? HOLE : ' '; // {' '} is only a space
        i = close;
        continue;
      }
      if (start < 0 && /\S/.test(c)) start = i;
      text += c;
    }
  }
}

/** What stands between ">" and "<" is often no text but code: `if (a > b && c < d)`. */
const CODE = /=>|&&|\|\||[=!]==?|[\w)\]]\s*=\s*[\w([]|;\s*(?:\n|$)|^\s*[)\]]\s*[,;:?]|\w\(\w*\)/;

const NAMED = /** @type {Record<string, string>} */ ({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', copy: '©', reg: '®', trade: '™', mdash: '-', ndash: '-', middot: '·', bull: '•',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', larr: '←', rarr: '→', times: '×', euro: '€', szlig: 'ß',
});
const ACCENTS = /** @type {Record<string, string>} */ ({ acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', cedil: '\u0327', ring: '\u030a' });

/** @param {string} s */
export const entities = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (hex) return character(parseInt(hex, 16));
    if (dec) return character(Number(dec));
    const accent = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i.exec(name);
    return accent ? (accent[1] + ACCENTS[accent[2]]).normalize('NFC') : (NAMED[name.toLowerCase()] ?? all);
  });

const SHOWN = /(?<!\btools:)(?<=^|[\s:])(text|title|subtitle|hint|summary|label|header|placeholder|contentDescription|description|content|normalTitle|summaryOn|summaryOff|dialogTitle|dialogMessage|helperText|subTitle)="([^"]*)"/gi;

/** Texts in Android layouts, menus and settings, in xib and storyboard files, and in XAML. @param {string} source @returns {Literal[]} */
export function layoutLiterals(source) {
  /** @type {Literal[]} */
  const found = [];
  for (const m of source.matchAll(SHOWN)) {
    if (/^[@?{]/.test(m[2])) continue; // a reference, not a text
    found.push({ text: entities(m[2]), at: m.index + m[0].length - m[2].length - 1, ui: true });
  }
  for (const m of source.matchAll(/<(?:string|mutableString) key="(?:text|title|placeholder|normalTitle)">([^<]*)</g)) {
    found.push({ text: entities(m[1]), at: m.index, ui: true });
  }
  return found;
}
