import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLE } from '../src/literals.js';
import { languageOf } from '../src/paths.js';
import { tableEntries } from '../src/tables.js';

const pairs = (path, source) => tableEntries(path, source).map((e) => [e.key, e.text, e.lang]);

test('languages in paths', () => {
  const cases = {
    'app/src/main/res/values/strings.xml': '',
    'app/src/main/res/values-pt-rBR/strings.xml': 'pt-rBR',
    'App/de.lproj/Localizable.strings': 'de',
    'App/Base.lproj/Main.strings': '',
    'lib/l10n/app_ja.arb': 'ja',
    'src/locales/zh-Hans.json': 'zh-Hans',
    'src/i18n/messages_pt_BR.json': 'pt_BR',
    'src/locales/app.json': '',
    'Strings/AppResources.de.resx': 'de',
    'lib/i18n/strings_ko.i18n.json': 'ko',
    'public/locales/fr/common.json': 'fr',
  };
  for (const [path, lang] of Object.entries(cases)) assert.equal(languageOf(path), lang, path);
});

test('Android: escapes, tags, placeholders, plurals', () => {
  const xml = `<resources>
    <!-- <string name="old">Old</string> -->
    <string name="quote">Don\\'t <b>stop</b></string>
    <string name="hello">Hello %1$s, <xliff:g id="n">%2$d</xliff:g> new</string>
    <plurals name="days"><item quantity="one">%d day</item><item quantity="other">%d days</item></plurals>
    <string name="alias">@string/quote</string>
  </resources>`;
  assert.deepEqual(pairs('res/values-de/strings.xml', xml), [
    ['quote', "Don't stop", 'de'],
    ['hello', `Hello ${HOLE}, ${HOLE} new`, 'de'],
    ['days', `${HOLE} day`, 'de'],
    ['days', `${HOLE} days`, 'de'],
  ]);
});

test('Apple: .strings with comments, .stringsdict', () => {
  assert.deepEqual(pairs('de.lproj/a.strings', '/* "x" = "y"; */\n"Save \\"%@\\"" = "\\"%@\\" sichern";\nplain = "Einfach";'), [
    ['Save "%@"', `"${HOLE}" sichern`, 'de'],
    ['plain', 'Einfach', 'de'],
  ]);
  const dict = `<plist><dict><key>items</key><dict><key>NSStringLocalizedFormatKey</key><string>%#@n@</string>
    <key>n</key><dict><key>NSStringFormatValueTypeKey</key><string>d</string><key>one</key><string>%d item</string><key>other</key><string>%d items</string></dict></dict></dict></plist>`;
  assert.deepEqual(pairs('en.lproj/a.stringsdict', dict), [['items', `${HOLE} item`, 'en'], ['items', `${HOLE} items`, 'en']]);
});

test('string catalogs: the key is the text when there is no other', () => {
  const catalog = {
    sourceLanguage: 'en',
    strings: {
      Settings: { localizations: { de: { stringUnit: { state: 'translated', value: 'Einstellungen' } } } },
      'files %lld': { localizations: { en: { variations: { plural: { one: { stringUnit: { value: '%lld file' } }, other: { stringUnit: { value: '%lld files' } } } } } } },
    },
  };
  assert.deepEqual(pairs('Localizable.xcstrings', JSON.stringify(catalog)), [
    ['Settings', 'Settings', 'en'],
    ['Settings', 'Einstellungen', 'de'],
    ['files %lld', `${HOLE} file`, 'en'],
    ['files %lld', `${HOLE} files`, 'en'],
  ]);
});

test('JSON: nesting, i18next plurals, ICU plurals', () => {
  const json = { cart: { title: 'Your cart', item_one: '{{count}} item', item_other: '{{count}} items' }, days: '{n, plural, one {# day} other {# days}} left' };
  assert.deepEqual(pairs('src/locales/en.json', JSON.stringify(json)), [
    ['cart.title', 'Your cart', 'en'],
    ['cart.item', `${HOLE} item`, 'en'],
    ['cart.item', `${HOLE} items`, 'en'],
    ['days', `${HOLE} day left`, 'en'],
    ['days', `${HOLE} days left`, 'en'],
  ]);
});

test('ARB, YAML, gettext, resx', () => {
  assert.deepEqual(pairs('lib/l10n/app_de.arb', '{"@@locale":"de","save":"Sichern","@save":{"description":"Button"}}'), [['save', 'Sichern', 'de']]);
  assert.deepEqual(pairs('config/locales/de.yml', "de:\n  menu:\n    save: 'Jetzt sichern' # x\n    long: |\n      Eins\n      zwei\n    n: \"%{n} mal\"\n"), [
    ['menu.save', 'Jetzt sichern', 'de'],
    ['menu.long', 'Eins zwei', 'de'],
    ['menu.n', `${HOLE} mal`, 'de'],
  ]);
  assert.deepEqual(pairs('po/de.po', 'msgid ""\nmsgstr "Language: de"\n\nmsgid "Save"\nmsgstr "Sich"\n"ern"\n'), [['Save', 'Save', 'de'], ['Save', 'Sichern', 'de']]);
  assert.deepEqual(pairs('Strings/AppResources.de.resx', '<root><data name="Save" xml:space="preserve"><value>Sichern</value></data></root>'), [['Save', 'Sichern', 'de']]);
});

test('tags are left out, and an empty entry does not swallow the next one', () => {
  assert.deepEqual(pairs('src/i18n/en.json', '{"terms":"I accept the <strong>terms</strong> and <0>rules</0>, 3 < 4"}'), [['terms', 'I accept the terms and rules, 3 < 4', 'en']]);
  assert.deepEqual(pairs('res/values/strings.xml', '<resources>\n<string name="none" />\n<string name="hello">Hello</string>\n</resources>'), [['hello', 'Hello', '']]);
});

test('plurals keep their sentence', () => {
  const dict = `<plist><dict><key>cart</key><dict><key>NSStringLocalizedFormatKey</key><string>You have %#@items@ in your cart</string>
    <key>items</key><dict><key>one</key><string>%d item</string><key>other</key><string>%d items</string></dict></dict></dict></plist>`;
  assert.deepEqual(pairs('en.lproj/a.stringsdict', dict).map((p) => p[1]), [`You have ${HOLE} item in your cart`, `You have ${HOLE} items in your cart`]);
  const forms = (one, other) => ({ variations: { plural: { one: { stringUnit: { value: one } }, other: { stringUnit: { value: other } } } } });
  const catalog = { sourceLanguage: 'en', strings: { k: { localizations: { en: { stringUnit: { value: '%#@photos@ in %#@albums@' }, substitutions: { photos: forms('%arg photo', '%arg photos'), albums: forms('%arg album', '%arg albums') } } } } } };
  assert.deepEqual(pairs('a.xcstrings', JSON.stringify(catalog)).map((p) => p[1]), [`${HOLE} photo in ${HOLE} album`, `${HOLE} photos in ${HOLE} albums`]);
  assert.deepEqual(pairs('config/locales/en.yml', 'en:\n  home:\n    days:\n      one: "%{count} day left"\n      other: "%{count} days left"\n').map((p) => p[0]), ['home.days', 'home.days']);
});

test('one file for each namespace', () => {
  assert.deepEqual(pairs('public/locales/de/app.json', '{"title":"Willkommen"}'), [['app:title', 'Willkommen', 'de']]);
});

test('translations in TypeScript, i18next references', () => {
  const ts = "import x from './y';\n// home: { no: 'no' }\nexport default {\n  home: { title: 'Good morning', 'sub-title': `It\\'s ${day}` },\n  save: \"Save\",\n} as const;";
  assert.deepEqual(pairs('app/i18n/en.ts', ts), [['home.title', 'Good morning', 'en'], ['home.sub-title', `It's ${HOLE}`, 'en'], ['save', 'Save', 'en']]);
  assert.deepEqual(pairs('src/i18n/en.json', '{"hint":"Search for $t(user) or $t(tag)"}'), [['hint', `Search for ${HOLE} or ${HOLE}`, 'en']]);
});

test('other JSON files and broken files give nothing', () => {
  assert.deepEqual(pairs('package.json', '{"name":"app"}'), []);
  assert.deepEqual(pairs('data/cities.json', '{"a":"Berlin"}'), []);
  assert.deepEqual(pairs('src/locales/en.json', '{broken'), []);
});
