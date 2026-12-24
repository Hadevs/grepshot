// What the path of a file says about it.

export const extension = (/** @type {string} */ path) => path.slice(path.lastIndexOf('.') + 1).toLowerCase();

const LANG = /^[a-z]{2,3}([-_](r?[A-Z]{2}|[A-Z][a-z]{3}|\d{3}|[a-z]{2}))?([-_][A-Z]{2})?$/;
const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** "app_de" has the form of a language with a region, but "app" is no language. @param {string} s */
export const isLanguage = (s) => LANG.test(s) && names.of(s.split(/[-_]/)[0]) !== undefined;
const TRANSLATIONS = /(^|[/._-])(i18n|l10n|locales?|lang|langs|languages?|translations?|messages|strings|intl|localization|localizations)([/._-]|$)/i;

export const inTranslations = (/** @type {string} */ path) => TRANSLATIONS.test(path);

/** The language in a path: `values-pt-rBR/`, `de.lproj/`, `app_de.arb`, `locales/ja.json`. @param {string} path */
export function languageOf(path) {
  const values = /(?:^|\/)values((?:-[^/]+)?)\//.exec(path);
  if (values) return /^-(?:b\+)?([a-z]{2,3}(?:[-+]r?[A-Za-z]{2,4})?)/.exec(values[1])?.[1] ?? '';
  const lproj = /([^/]+)\.lproj\//.exec(path);
  if (lproj) return lproj[1] === 'Base' ? '' : lproj[1];
  const parts = path.split('/');
  const file = parts[parts.length - 1];
  for (const name of [file.replace(/\.\w+$/, ''), file.replace(/(\.\w+)+$/, '')]) {
    if (isLanguage(name)) return name;
    const tail = /[_.-]([a-z]{2,3}(?:[-_][A-Z][A-Za-z]{1,3})?)$/.exec(name);
    if (tail && isLanguage(tail[1])) return tail[1];
  }
  for (const part of parts.slice(0, -1).reverse()) if (isLanguage(part) && !/^(src|app|lib|ios|web|res|api|ui|bin)$/.test(part)) return part;
  return '';
}
