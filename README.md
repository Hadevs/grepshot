# grepshot

**Grep your code with a screenshot.** Give it a picture of a screen, get the file and line that draws it.

![A Japanese screenshot of a map app. Lines lead from each text on the screen to the line of Kotlin code that shows it.](docs/japanese-screen.png)

The picture is in Japanese, the code is in English, and nothing was built into the app. A screenshot from a bug report, a store page or a chat is enough.

```bash
npx github:Hadevs/grepshot screen.png
```

Run it in the folder with the source code. It knows Swift, Objective-C, Kotlin, Java, Dart, JavaScript and TypeScript, C#, and the layouts and translation files that belong to them, so it works for iOS, Android, Flutter, React Native and web apps.

## Try it in a minute

[LocalSend](https://github.com/localsend/localsend) is a Flutter app. Its store pictures are in its repository, some of them in Portuguese:

```bash
git clone --depth 1 https://github.com/localsend/localsend
cd localsend
npx github:Hadevs/grepshot fastlane/metadata/android/pt-BR/images/phoneScreenshots/1.png
```

```
app/lib/pages/progress_page.dart:238
    238  Recebendo arquivos
    596  Progresso total (0:01)
    530  Avançado
    564  Fila

6 of 9 texts are known to the code, language: pt-BR
```

The number on the left is the line, the text on the right is what stands in the picture. (This is LocalSend of December 2026, the lines may have moved since.)

## What it is good for

- **A bug report with nothing but a screenshot**, in a language that you do not read.
- **The first week in a large code base**, when you know what the screen looks like and not what it is called.
- **Coding agents.** `grepshot screen.png --json` gives them a place to start instead of a search through the whole repository. One line in your `AGENTS.md` is enough: *To find the code of a screenshot, run `npx github:Hadevs/grepshot <picture> --json`.*
- **Old versions.** `--at v2.3.0` searches the code of that tag, because the person who sent the picture may not have updated for a year.

## Where the picture comes from

| Command | Picture |
| --- | --- |
| `grepshot screen.png` | a file: PNG, JPEG, and on a Mac everything that Preview opens |
| `grepshot` | the clipboard |
| `grepshot --sim` | the running iOS simulator |
| `grepshot --adb` | the connected Android phone or the emulator |

| Option | |
| --- | --- |
| `-C`, `--repo <folder>` | look in this folder |
| `--at <ref>` | search the code of a tag, branch or commit |
| `-n`, `--top <number>` | how many files to show, 3 by default |
| `-o`, `--open` | open the best file at the right line in your editor |
| `--svg <file>` | save the picture with the answer drawn over it |
| `--json` | everything, with the position of each text in the picture |
| `--lang <list>` | languages for the text recognition, when it guesses wrong |

The exit code is 0 when something was found, 1 when nothing was found, 2 when something is wrong.

On a Mac there is nothing to install besides Node 20: the text is read by the system itself. On Linux and Windows it needs [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html), and for each language besides English its language pack (`--lang deu`). It is tested on macOS and Linux, on Windows nobody has tried it yet. Everything happens on your computer. The picture and the code are not sent anywhere.

## How it works

1. **Read the picture.** Every line of text, with its place.
2. **Read the code.** Every text in it, with the holes that are filled in at run time (`"\(count) files"`), and every translation file: string catalogs, `.strings`, `strings.xml`, ARB, JSON, YAML, gettext, RESX. A Japanese text leads to its key, and the key to the lines that use it.
3. **Compare them** so that a misread letter, a line break, a filled in name or a text that was cut off do not matter.
4. **Vote.** A sentence that stands in one file says a lot, "Cancel" says next to nothing. A screen inherits the votes of the parts that it is made of, so the screen wins and not one of its buttons.

There is no index to build and no model to download. An app with thousands of files takes a few seconds.

## How well it works

Measured on 156 pictures from the repositories of five open source apps that were not looked at while grepshot was written: store pictures and the reference pictures of screenshot tests. The last two columns are for comparison: search the code and the translations for the longest text of the picture that stands there word for word, which is what you would do by hand.

| App | Pictures | Right file first | In the first three | By hand: first | By hand: first three |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Element X](https://github.com/element-hq/element-x-android), Android | 70 | 55 | 63 | 29 | 38 |
| [Home Assistant](https://github.com/home-assistant/iOS), iOS | 39 | 23 | 27 | 12 | 15 |
| [Ice Cubes](https://github.com/Dimillian/IceCubesApp), iOS | 26 | 3 | 16 | 7 | 10 |
| [Wikipedia](https://github.com/wikimedia/apps-android-wikipedia), Android | 16 | 9 | 13 | 7 | 9 |
| [Thunderbird](https://github.com/thunderbird/thunderbird-android), Android | 5 | 0 | 0 | 0 | 0 |
| **Together** | **156** | **90 (58%)** | **119 (76%)** | **55 (35%)** | **72 (46%)** |

These are the numbers of the first run. One mistake that it showed was fixed afterwards, which changed one picture in total.

On the five apps that it was developed with, 117 pictures, the right file was first for 80% and in the first three for 89%. For your app expect the numbers of the table, not these.

Where it fails: the Ice Cubes pictures show an iPad with a sidebar, and the file with the sidebar comes first instead of the one with the content. The Thunderbird pictures show a list of mails, and nothing in them but "Inbox" is in the code. Not counted are 29 pictures that show an older version of the app, 4 without any text of the app and 6 for which the right file was not clear.

When the texts in the picture are typical for no single place, grepshot says "not sure" or "not found". Given 89 pictures of other apps, it did so 87 times and was wrongly certain twice. On pictures of the right app an answer without a warning is no proof either: in 103 such answers the first file was right 72 times, and one of the first three 88 times. (Counted with Element X, Home Assistant and Ice Cubes.)

## What it cannot do

- **Pictures without text.** Text is all that it follows. A map, a photo viewer or a game leads nowhere.
- **Texts that come from a server.** They are not in the code, so only the rest of the screen helps.
- **Small parts.** A picture of one button with "OK" on it fits everywhere.
- **Texts that are put together in code** from single words are often missed.

It points at the place where the text is written, or where the part with the text is used. That is usually where you want to start reading, not always where the bug is.

## Related tools

If you can run a debug build of the app, other tools know the exact place: [click-to-component](https://github.com/ericclemmons/click-to-component) and [LocatorJS](https://github.com/infi-pc/locatorjs) for React, [CodeLocator](https://github.com/bytedance/CodeLocator) for Android, the view debugger in Xcode. grepshot is for the time when all you have is a picture.

## Contributing

The most helpful thing is a picture that leads to the wrong file, with a link to the open source app it comes from. [Open an issue](https://github.com/Hadevs/grepshot/issues/new) with both. For the code see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). The picture at the top shows [StreetComplete](https://github.com/streetcomplete/StreetComplete) (GPL-3.0), with map data from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
