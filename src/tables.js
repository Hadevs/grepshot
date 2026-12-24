// Translation tables: which key stands for which text, in which language.
import { HOLE, character, entities } from './literals.js';
import { extension, inTranslations, isLanguage, languageOf } from './paths.js';

/** @typedef {{ key: string, text: string, lang: string }} Entry */

/** `%1$@`, `%d`, `%{name}`, `{name}`, `{{name}}`, `$name` become holes. @param {string} text */
export function holes(text) {
  return text
    .replace(/\$t\([^()]*\)/g, HOLE)
    .replace(/%(\d+\$)?#@\w+@|<x\b[^<>]*\/>|%\{[^{}]*\}|%(\d+\$)?arg\b/g, HOLE)
    .replace(/%(\d+\$)?[-+0#,]*\d*(\.\d+)?(l{0,2}[diufegxs]|@|[sS])/g, HOLE)
    .replace(/\{\{[^{}]*\}\}|\$\{[^{}]*\}|\{[\w.$ ]*\}|\$[a-zA-Z_]\w*/g, HOLE);
}

/** `I accept the <a>terms</a>`, `Read <0>more</0>`: the text without its tags. @param {string} text */
export const withoutTags = (text) => (text.includes('<') ? text.replace(/<\/?(?:(?!x\s)[a-zA-Z][\w.-]*(?:\s[^<>]*)?|\d+)\s*\/?>/g, '') : text);

/** `{count, plural, one {# day} other {# days}}` gives both forms. @param {string} text @returns {string[]} */
function icu(text) {
  const m = /\{\s*\w+\s*,\s*(plural|select|selectordinal)\s*,/.exec(text);
  if (!m) return [text];
  const open = m.index;
  let depth = 0;
  let end = text.length;
  /** @type {string[]} */
  const forms = [];
  let from = -1;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{' && ++depth === 2) from = i + 1;
    if (text[i] === '}') {
      if (depth === 2) forms.push(text.slice(from, i));
      if (--depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return forms.flatMap((form) => icu(text.slice(0, open) + form.replace(/#/g, HOLE) + text.slice(end))).slice(0, 12);
}

const tags = (/** @type {string} */ s) => withoutTags(entities(s.replace(/<!\[CDATA\[|\]\]>/g, '')));

/** `locales/de/checkout.json` holds the texts of the namespace "checkout". @param {string} path */
function namespaceOf(path) {
  const [folder, file] = path.split('/').slice(-2);
  return /\.(json5?|ya?ml|[jt]s|mjs)$/.test(path) && file && isLanguage(folder) ? file.replace(/(\.\w+)+$/, '') : '';
}

/** @param {string} path @param {string} source @returns {Entry[]} */
export function tableEntries(path, source) {
  const ext = extension(path);
  const lang = languageOf(path);
  /** @type {[string, string, string?][]} */
  let pairs = [];
  try {
    if (ext === 'xml') pairs = androidXml(source);
    else if (ext === 'strings') pairs = appleStrings(source);
    else if (ext === 'stringsdict') pairs = stringsDict(source);
    else if (ext === 'xcstrings') pairs = stringCatalog(JSON.parse(source));
    else if (ext === 'resx') pairs = [...source.matchAll(/<data name="([^"]+)"[^>]*>\s*<value>([^<]*)</g)].map((m) => [m[1], entities(m[2])]);
    else if (ext === 'po') pairs = gettext(source);
    else if (ext === 'arb') pairs = flat(JSON.parse(source)).filter(([key]) => !key.startsWith('@'));
    else if (/^[jt]s$|^mjs$/.test(ext)) pairs = objects(source);
    else if (isI18nFile(path)) pairs = ext === 'yml' || ext === 'yaml' ? yaml(source) : flat(JSON.parse(source));
  } catch {
    return []; // broken or not a table
  }
  const space = namespaceOf(path);
  if (space) pairs = pairs.map(([key, text]) => [`${space}:${key}`, text]);
  return pairs.flatMap(([key, text, own]) => icu(text).map((form) => ({ key, text: holes(withoutTags(form)), lang: (own ?? lang).replace('_', '-') })));
}

/** @param {string} path */
function isI18nFile(path) {
  const cut = path.lastIndexOf('/') + 1;
  if (inTranslations(path.slice(0, cut))) return !/^(package(-lock)?|tsconfig.*)\.json$/.test(path.slice(cut));
  return !/^(package(-lock)?|tsconfig.*|composer|manifest|app|eslint.*|\..*)\.json$/.test(path.slice(cut)) && inTranslations(path);
}

/** @param {string} source @returns {[string, string][]} */
function androidXml(source) {
  /** @type {[string, string][]} */
  const pairs = [];
  const unescape = (/** @type {string} */ s) => {
    let text = tags(s.replace(/<xliff:g[^>]*>([\s\S]*?)<\/xliff:g>/g, HOLE)).trim();
    if (text.startsWith('"') && text.endsWith('"') && text.length > 1) text = text.slice(1, -1);
    return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => character(parseInt(h, 16))).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
  };
  const clean = source.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of clean.matchAll(/<string\s[^>]*?name="([^"]+)"[^>]*(?<!\/)>([\s\S]*?)<\/string>/g)) pairs.push([m[1], unescape(m[2])]);
  for (const m of clean.matchAll(/<(plurals|string-array)\s[^>]*?name="([^"]+)"[^>]*(?<!\/)>([\s\S]*?)<\/\1>/g)) {
    for (const item of m[3].matchAll(/<item[^>]*>([\s\S]*?)<\/item>/g)) pairs.push([m[2], unescape(item[1])]);
  }
  return pairs.filter(([, text]) => !/^[@?]\w+\//.test(text));
}

/** @param {string} source @returns {[string, string][]} */
function appleStrings(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const unescape = (/** @type {string} */ s) =>
    s.replace(/\\U([0-9a-fA-F]{4})/g, (_, h) => character(parseInt(h, 16))).replace(/\\n/g, '\n').replace(/\\(.)/gs, '$1');
  return [...text.matchAll(/(?:"((?:[^"\\]|\\.)*)"|([\w.-]+))\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/gs)].map((m) => [unescape(m[1] ?? m[2]), unescape(m[3])]);
}

/**
 * Puts the forms of a plural into its sentence: "%#@files@ in this folder" and "%d file", "%d files".
 * @param {string} frame @param {Map<string, string[]>} forms @returns {string[]}
 */
function sentences(frame, forms) {
  const count = Math.max(1, ...[...forms.values()].map((f) => f.length));
  return Array.from({ length: Math.min(count, 6) }, (_, i) =>
    frame.replace(/%(?:\d+\$)?#@(\w+)@/g, (all, name) => {
      const list = forms.get(name);
      return list?.[Math.min(i, list.length - 1)] ?? all;
    }));
}

/** @param {string} source @returns {[string, string][]} */
function stringsDict(source) {
  /** @type {[string, string][]} */
  const pairs = [];
  let key = '';
  let frame = '';
  let variable = '';
  let last = '';
  let depth = 0;
  /** @type {Map<string, string[]>} */
  const forms = new Map();
  for (const m of source.matchAll(/<(\/?)dict>|<key>([^<]*)<\/key>|<string>([^<]*)<\/string>/g)) {
    if (m[0] === '<dict>') depth++;
    else if (m[0] === '</dict>') {
      if (--depth === 1) {
        for (const text of sentences(frame, forms)) pairs.push([key, text]);
        forms.clear();
        frame = '';
      }
    } else if (m[2] !== undefined) {
      last = entities(m[2]);
      if (depth === 1) key = last;
      if (depth === 2) variable = last;
    } else if (last === 'NSStringLocalizedFormatKey') frame = entities(m[3]);
    else if (/^(zero|one|two|few|many|other)$/.test(last)) forms.set(variable, [...(forms.get(variable) ?? []), entities(m[3])]);
  }
  return pairs;
}

/** @param {any} catalog @returns {[string, string, string][]} */
function stringCatalog(catalog) {
  /** @type {[string, string, string][]} */
  const pairs = [];
  const source = catalog.sourceLanguage ?? 'en';
  /** All texts of a plural, of a device, or just the one. @param {any} node @returns {string[]} */
  const values = (node) => {
    if (!node || typeof node !== 'object') return [];
    const own = typeof node.stringUnit?.value === 'string' ? [node.stringUnit.value] : [];
    return [...own, ...Object.values(node.variations ?? {}).flatMap((group) => Object.values(/** @type {any} */ (group) ?? {}).flatMap(values))];
  };
  for (const [key, entry] of Object.entries(/** @type {Record<string, any>} */ (catalog.strings ?? {}))) {
    if (!entry.localizations?.[source]) pairs.push([key, key, source]);
    for (const [lang, node] of Object.entries(entry.localizations ?? {})) {
      const parts = new Map(Object.entries(/** @type {any} */ (node).substitutions ?? {}).map(([name, part]) => [name, values(part)]));
      for (const value of values(node)) for (const text of sentences(value, parts)) pairs.push([key, text, lang]);
    }
  }
  return pairs;
}

/** @param {any} node @param {string} [prefix] @param {[string, string][]} [pairs] @returns {[string, string][]} */
function flat(node, prefix = '', pairs = []) {
  if (typeof node === 'string') pairs.push([prefix, node]);
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      // slang writes "title(rich)", i18next writes "days_other"
      const name = key.replace(/\(.*\)$/, '').replace(/_(zero|one|two|few|many|other|plural)$/, '');
      const plural = /^(zero|one|two|few|many|other)$/.test(name) && prefix;
      flat(value, plural || Array.isArray(node) ? prefix : prefix ? `${prefix}.${name}` : name, pairs);
    }
  }
  return pairs;
}

/** `export default { home: { title: 'Hello' } }`: keys and strings of nested objects, everything else is passed over. @param {string} source @returns {[string, string][]} */
function objects(source) {
  /** @type {[string, string][]} */
  const pairs = [];
  /** @type {string[]} */
  const path = [];
  let key = '';
  const words = source.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`|[\w$]+|[{}:,;]/g)?.filter((w) => !/^\/[/*]/.test(w)) ?? [];
  words.forEach((word, i) => {
    const quoted = /^['"`]/.test(word);
    const text = quoted ? word.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1') : word;
    if (word === '{') {
      path.push(key);
      key = '';
    } else if (word === '}') {
      path.pop();
      key = '';
    } else if (word === ',' || word === ';') key = '';
    else if (words[i + 1] === ':') key = text;
    else if (quoted && key) pairs.push([[...path, key].filter(Boolean).join('.'), text]);
  });
  return pairs;
}

/** Nested maps of plain values, which is all that translation files use. @param {string} source @returns {[string, string][]} */
function yaml(source) {
  /** @type {[string, string][]} */
  const pairs = [];
  /** @type {{ indent: number, key: string }[]} */
  const stack = [];
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:"([^"]+)"|'([^']+)'|([^\s#:'"-][^:#]*?))\s*:(?:\s+(.*?))?\s*$/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    stack.push({ indent, key: m[2] ?? m[3] ?? m[4] });
    let value = m[5];
    if (!value) continue;
    if (/^[|>][+-]?$/.test(value)) {
      const block = [];
      while (i + 1 < lines.length && (/^\s*$/.test(lines[i + 1]) || /** @type {any} */ (/^\s*/.exec(lines[i + 1]))[0].length > indent)) block.push(lines[++i].trim());
      value = block.join(' ');
    } else if (/^"/.test(value)) value = value.replace(/^"((?:[^"\\]|\\.)*)".*$/, '$1').replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
    else if (/^'/.test(value)) value = value.replace(/^'((?:[^']|'')*)'.*$/, '$1').replace(/''/g, "'");
    else value = value.replace(/\s+#.*$/, '');
    const path = stack.map((s) => s.key);
    if (path.length > 1 && isLanguage(path[0])) path.shift(); // Rails puts the language on top
    if (path.length > 1 && /^(zero|one|two|few|many|other)$/.test(path[path.length - 1])) path.pop();
    pairs.push([path.join('.'), value]);
  }
  return pairs;
}

/** @param {string} source @returns {[string, string][]} */
function gettext(source) {
  /** @type {[string, string][]} */
  const pairs = [];
  for (const block of source.split(/\n\s*\n/)) {
    /** @type {Record<string, string>} */
    const field = {};
    let name = '';
    for (const line of block.split('\n')) {
      const m = /^(?:(msgid_plural|msgid|msgstr)(?:\[\d+\])?\s+)?"(.*)"\s*$/.exec(line);
      if (!m) continue;
      if (m[1]) {
        name = m[1];
        if (name !== 'msgstr') field[name] = '';
        else field.msgstr = field.msgstr ? field.msgstr + '\u0000' : '';
      }
      if (name) field[name] += m[2].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
    }
    if (!field.msgid) continue;
    pairs.push([field.msgid, field.msgid]);
    if (field.msgid_plural) pairs.push([field.msgid, field.msgid_plural]);
    for (const text of (field.msgstr ?? '').split('\u0000')) if (text) pairs.push([field.msgid, text]);
  }
  return pairs;
}
