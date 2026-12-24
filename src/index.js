// Reads the app once and remembers: which texts it can show, where each one is written or used,
// and which file is built from which other files.
import { HOLE, layoutLiterals, readCode } from './literals.js';
import { holes, tableEntries, withoutTags } from './tables.js';
import { extension } from './paths.js';
import { fold, weight } from './fold.js';

/**
 * @typedef {{ file: number, at: number, ui: boolean, raw: string }} Place where a text or a key stands in the code, and how it is written there
 * @typedef {{ name: string, places: Place[] }} Key
 * @typedef {{ folded: string, raw: string, places: Place[], keys: { key: Key, lang: string }[] }} Text
 * draws: puts something on the screen; weight: how likely it is the answer at all
 * uses: other files whose types or layouts stand here, with the offset of the first one
 * @typedef {{ path: string, source: string, uses: Map<number, number>, texts: number, draws: boolean, weight: number }} File
 * @typedef {{ files: File[], texts: Text[], languages: number }} Index
 */

const DECLARED = {
  swift: /\b(?:struct|class|enum|actor)\s+([A-Z]\w+)/g,
  kt: /\b(?:class|object|interface)\s+([A-Z]\w+)|\bfun\s+(?:<[^>]*>\s*)?(?:\w+\.)?([A-Z]\w+)\s*\(/g,
  java: /\b(?:class|enum|interface)\s+([A-Z]\w+)/g,
  dart: /\bclass\s+([A-Z_]\w+)/g,
  js: /\b(?:function|class|const|let)\s+([A-Z]\w+)/g,
  m: /@(?:implementation|interface)\s+([A-Z]\w+)/g,
};
const FAMILY = /** @type {Record<string, keyof typeof DECLARED>} */ ({
  swift: 'swift', kt: 'kt', java: 'java', cs: 'java', dart: 'dart', m: 'm', mm: 'm', js: 'js', jsx: 'js', ts: 'js', tsx: 'js', mjs: 'js', vue: 'js', svelte: 'js', astro: 'js',
});
const BY_NAME = new Set(['vue', 'svelte', 'astro', 'xib', 'storyboard']);

/** Names through which translated texts are reached: `R.string.x`, `L10n.x`, `t.x`, `context.l10n.x`. */
const TABLE_NAME = /^(string|strings|plurals|array|l10n|loc|t|s|i18n|intl|messages|translations?|localekeys|\w*strings|\w*locali[sz]ations?|tr)$/i;
/** `R.string.save`, `@string/save`, `L10n.Save.title`, `AppLocalizations.of(context)!.save` */
const CHAIN = /[@+]?[A-Za-z_]\w*(?:\/\w+|(?:(?:(?<=\.of)\(\s*[\w.!]+\s*,?\s*\))?[?!]{0,2}\s*\.[A-Za-z_]\w*)*)/g;
const LINK = /(?:\([^()]*\))?[?!]{0,2}\s*\./;
const NAMESPACE = /\b(?:useTranslations?|getTranslations?|useScopedI18n|withNamespaces|keyPrefix)\b[^'"`\n]{0,20}['"`]([\w.:-]+)['"`]/g;
/** Sample data for previews and tests that lives next to the app's code. */
const SAMPLE = /(mock|fake|fixture|stub|dummy|testhelper|storybook|preview ?(content|data|provider|helper)|sample ?data|stateprovider)/i;

/** Signs that a file puts something on the screen, and does not only hold data for it. */
const DRAWS = /** @type {Record<string, RegExp>} */ ({
  swift: /\bsome (View|Scene)\b|:\s*(UI|NS)\w*(View|Controller|Cell|Control|Button|Label|Window)\b|\bmakeUIView|\bviewDidLoad\b/,
  kt: /@Composable|:\s*\w*(Fragment|Activity|Dialog|View|ViewHolder|Adapter|Layout)\w*\s*[<(]|\binflate\(|\bsetContentView\b/,
  java: /\bextends\s+\w*(Fragment|Activity|Dialog|View|ViewHolder|Adapter|Layout|Panel|Frame)\w*\b|\binflate\(|\bsetContentView\b/,
  cs: /\bInitializeComponent\b|:\s*\w*(Page|View|Window|Control)\b/,
  dart: /\bWidget\s+build\w*\(|\bextends\s+\w*(Widget|State)\b/,
  m: /\bviewDidLoad\b|\bdrawRect\b|:\s*UI\w+|\b\w+(View|Cell|Controller)\b/,
  js: /<[A-Za-z][\w.]*(\s[^<>]*)?\/>|<\/[A-Za-z][\w.]*>|\bcreateElement\(|\bhtml`/,
});

/** @param {string} source @param {string} ext */
const draws = (source, ext) => ['xml', 'xib', 'storyboard', 'xaml', 'axaml', 'vue', 'svelte', 'html', 'astro'].includes(ext) || (DRAWS[ext] ?? DRAWS[FAMILY[ext]])?.test(source) === true;

/** A file that only holds texts is seldom what people look for. */
const HOLDER = 0.4;

const words = (/** @type {string} */ name) => name.split(/[_.\-:]|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean).length;
const plain = (/** @type {string} */ name) => name.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/** `fragment_player` is used in code as `FragmentPlayerBinding`. @param {string} name */
const binding = (name) => name.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase()) + 'Binding';

/** @param {import('./files.js').SourceFile[]} sources @returns {Index} */
export function buildIndex(sources) {
  /** @type {Map<string, Text>} */
  const texts = new Map();
  /** @type {Map<string, Key>} */
  const keys = new Map();
  /** @type {Set<string>} */
  const languages = new Set();

  /** Keys that start with the name of their file. @type {Set<Key>} */
  const namespaced = new Set();

  const textFor = (/** @type {string} */ raw) => {
    if (raw.length > 3000) return null;
    const folded = fold(raw);
    if (weight(folded) < 2 || !/\p{L}/u.test(folded)) return null;
    let text = texts.get(folded);
    if (!text) texts.set(folded, (text = { folded, raw, places: [], keys: [] }));
    return text;
  };

  // layout-land/player.xml repeats layout/player.xml, and the plain one is the better answer.
  const paths = new Set(sources.map((s) => s.path));
  const variant = (/** @type {string} */ path) => {
    const plainPath = path.replace(/\/(layout|menu|xml)-[^/]+\/(?=[^/]+\.xml$)/, '/$1/');
    return plainPath !== path && paths.has(plainPath);
  };
  const code = sources.filter((s) => s.kind !== 'table' && !variant(s.path));
  for (const { path, kind, text: source } of sources) {
    if (kind !== 'table') continue;
    for (const entry of tableEntries(path, source)) {
      const text = textFor(entry.text);
      if (!text) continue;
      languages.add(entry.lang);
      const name = entry.key.replace(/^([\w.-]+):(?=\S)/, '$1.'); // i18next: "checkout:title"
      let key = keys.get(name);
      if (!key) keys.set(name, (key = { name, places: [] }));
      if (name !== entry.key) namespaced.add(key);
      if (!text.keys.some((k) => k.key === key && k.lang === entry.lang)) text.keys.push({ key, lang: entry.lang });
    }
  }

  // Other spellings under which code may ask for a key.
  /** @type {Map<string, Key[]>} */
  const spelled = new Map();
  /** @type {Map<string, Key[]>} */
  const tails = new Map();
  const add = (/** @type {Map<string, Key[]>} */ map, /** @type {string} */ name, /** @type {Key} */ key) => {
    const list = map.get(name);
    if (!list) map.set(name, [key]);
    else if (list.length < 5 && !list.includes(key)) list.push(key);
  };
  /** Texts that are their own key: `Text("\(n) days")` asks for "%lld days". @type {Map<string, Key>} */
  const formats = new Map();
  for (const key of keys.values()) {
    const format = holes(key.name);
    if (format !== key.name) formats.set(format, key);
    if (key.name.length > 120) continue;
    add(spelled, plain(key.name), key);
    const parts = key.name.split(/[.:]/);
    for (let i = 1; i < parts.length - (namespaced.has(key) ? 0 : 1); i++) add(tails, parts.slice(i).join('.'), key);
  }

  /** @type {Map<string, number[]>} */
  const declared = new Map();
  const declare = (/** @type {string} */ name, /** @type {number} */ file) => {
    const list = declared.get(name);
    if (!list) declared.set(name, [file]);
    else if (!list.includes(file)) list.push(file);
  };
  code.forEach(({ path, text }, file) => {
    const ext = extension(path);
    const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
    if (ext === 'xml') {
      if (/\/(layout|menu|xml)[^/]*\//.test(path)) {
        declare(base, file);
        declare(binding(base), file);
      }
      return;
    }
    if (BY_NAME.has(ext)) declare(base, file);
    const pattern = DECLARED[FAMILY[ext]];
    if (pattern) for (const m of text.matchAll(pattern)) declare(m[1] ?? m[2], file);
  });

  /** @type {File[]} */
  const files = code.map(({ path, text }) => {
    const paints = draws(text, extension(path));
    return { path, source: text, uses: new Map(), texts: 0, draws: paints, weight: (paints ? 1 : HOLDER) * (SAMPLE.test(path) ? 0.1 : 1) };
  });

  code.forEach(({ path, kind, text: source }, file) => {
    const ext = extension(path);
    const own = files[file];
    const { literals, code: clean } = kind === 'code' ? readCode(source, ext) : { literals: layoutLiterals(source), code: source.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length)) };
    const spaces = [...source.matchAll(NAMESPACE)].map((m) => m[1].replace(':', '.'));
    /** @type {Map<Key | Text, Place>} */
    const seen = new Map();
    const place = (/** @type {Key | Text} */ target, /** @type {number} */ at, /** @type {boolean} */ ui, raw = '') => {
      const old = seen.get(target);
      if (!old) {
        const first = { file, at, ui, raw };
        own.texts++;
        seen.set(target, first);
        target.places.push(first);
      } else if (shownness(ui, raw) > shownness(old.ui, old.raw)) Object.assign(old, { at, ui, raw });
    };

    for (const { text: raw, at, ui } of literals) {
      const format = holes(raw);
      const name = raw.replace(':', '.');
      const key = keys.get(raw) ?? formats.get(format) ?? (name !== raw ? keys.get(name) : undefined);
      if (key) place(key, at, true);
      if (/^[\w-]+([.:][\w-]+)*$/.test(raw)) {
        const scoped = spaces.map((space) => keys.get(`${space}.${name}`)).filter((k) => k !== undefined);
        // The name of the namespace may be nowhere in the path of its file, then the rest has to do.
        const rest = raw.slice(raw.indexOf(':') + 1);
        const bare = rest !== raw ? keys.get(rest) : undefined;
        for (const k of scoped.length || key ? scoped : bare ? [bare] : (tails.get(name) ?? tails.get(rest) ?? [])) place(k, at, true);
      } else if (TEMPLATE_KEY.test(raw)) {
        for (const k of keysLike(raw.slice(raw.indexOf(':') + 1), keys)) place(k, at, true);
      }
      const shown = withoutTags(format);
      const text = textFor(shown);
      if (text) place(text, at, ui, shown);
    }

    for (const m of clean.matchAll(CHAIN)) {
      const chain = m[0];
      if (chain[0] === '@') {
        const [type, name] = chain.slice(1).split('/');
        if (/^(string|plurals|array)$/.test(type)) {
          const key = keys.get(name);
          if (key) place(key, m.index, true);
        } else if (type === 'layout') uses(name, m.index);
        continue;
      }
      const parts = chain.split(LINK);
      let known = false; // does a name of a table stand before the key?
      for (let i = 0; i < parts.length; i++) {
        const name = parts[i];
        if (/^[A-Z_]/.test(name) || (i > 0 && parts[i - 1] === 'layout')) uses(name, m.index);
        const key = keys.get(name);
        if (key && (known || (words(name) > 1 && (name.includes('_') || i > 0 || source[m.index - 1] === '.')))) {
          place(key, m.index, true);
        } else if (known) {
          const rest = plain(parts.slice(i).join(''));
          for (const k of spelled.get(rest) ?? spelled.get(plain(name)) ?? []) place(k, m.index, true);
        }
        known ||= TABLE_NAME.test(name);
      }
    }

    function uses(/** @type {string} */ name, /** @type {number} */ at) {
      const targets = declared.get(name);
      if (!targets || targets.length > 8) return;
      for (const target of nearest(path, targets, (t) => code[t].path)) if (target !== file && !own.uses.has(target)) own.uses.set(target, at);
    }
  });

  return { files, texts: [...texts.values()].filter((t) => t.places.length || t.keys.some((k) => k.key.places.length)), languages: languages.size };
}

/** t(`push.${type}.title`): a key with a hole, in which at least one part is fixed. */
const TEMPLATE_KEY = new RegExp(`^(?=.*[a-zA-Z]{3})(?=.*\\.)[\\w.:-]*${HOLE}[\\w.:${HOLE}-]*$`);

/** @param {string} template @param {Map<string, Key>} keys */
function keysLike(template, keys) {
  const pattern = new RegExp(`(?:^|\\.)${template.replace(/[.-]/g, '\\$&').replaceAll(HOLE, '[\\w-]+')}$`);
  const found = [...keys.values()].filter((key) => pattern.test(key.name));
  return found.length > 100 ? [] : found; // it says nothing any more
}

/** Of two places in one file the better proof is a text that is there to be shown, then one that is not a bare name. @param {boolean} ui @param {string} raw */
const shownness = (ui, raw) => (ui ? 2 : /^[a-z][\w.:/-]*$/.test(raw) ? 0 : 1);

/**
 * Of several types with the same name the one in the closest folder is meant.
 * @param {string} path @param {number[]} targets @param {(target: number) => string} pathOf
 */
function nearest(path, targets, pathOf) {
  if (targets.length < 2) return targets;
  const shared = targets.map((target) => {
    const other = pathOf(target);
    let i = 0;
    let folders = 0;
    while (i < path.length && path[i] === other[i]) if (path[i++] === '/') folders++;
    return path === other ? Infinity : folders;
  });
  const best = Math.max(...shared);
  return targets.filter((_, i) => shared[i] === best);
}

/** @param {string} source @param {number} at @returns {number} counted from 1 */
export function lineAt(source, at) {
  let line = 1;
  for (let i = source.indexOf('\n'); i >= 0 && i < at; i = source.indexOf('\n', i + 1)) line++;
  return line;
}
