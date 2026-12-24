# Contributing

```bash
git clone https://github.com/Hadevs/grepshot && cd grepshot
npm install     # only for the type checker, the tool itself has no dependencies
npm test
npm run types
```

The code is plain JavaScript with types in comments, so there is no build step.

| File | What it does |
| --- | --- |
| `src/ocr.js`, `src/vision.jxa.js` | picture to lines of text |
| `src/files.js`, `src/paths.js` | which files belong to the app, and which are translations |
| `src/literals.js` | texts in code and layouts |
| `src/tables.js` | texts in translation files |
| `src/index.js` | texts, keys, where they are used, which file is built from which |
| `src/match.js` | lines of the picture to texts of the app |
| `src/rank.js` | texts to files |
| `src/find.js` | all of it together, also the API of the package |
| `src/cli.js`, `src/capture.js`, `src/annotate.js` | the command, the picture from the clipboard or a phone, the picture for `--svg` |

## A picture leads to the wrong file

Run it with `--json` and look at `places`. If a text of the picture is missing there, the tool did not see it in the code, or did not see where it is used: that is a bug in `literals.js`, `tables.js` or `index.js`, and usually a short test is enough to show it. If all texts are there and another file won, it is the ranking.

Please do not add rules for one app. A change to the ranking should help pictures of several apps, and the pull request should say which ones were tried.

## Adding a language or a translation format

- Strings of a programming language: a line in `RULES` in `src/literals.js`.
- Names of its types and what drawing looks like: `DECLARED` and `DRAWS` in `src/index.js`.
- A translation format: a function in `src/tables.js` that returns pairs of key and text.

Each of them needs a test with a piece of code the way people really write it.
