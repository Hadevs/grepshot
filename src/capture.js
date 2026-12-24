// Where a picture can come from when no file is given: the clipboard, a simulator, an Android device.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Problem } from './problem.js';

/** A place for the picture, gone when the program ends. */
function newTarget() {
  const dir = mkdtempSync(join(tmpdir(), 'grepshot-'));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'screen.png');
}

const PASTE = `
ObjC.import('AppKit');
function run(argv) {
  const board = $.NSPasteboard.generalPasteboard;
  const files = board.readObjectsForClassesOptions($([$.NSURL]), $({ NSPasteboardURLReadingFileURLsOnlyKey: true }));
  if (!files.isNil() && files.count > 0) return ObjC.unwrap(files.objectAtIndex(0).path);
  const image = $.NSImage.alloc.initWithPasteboard(board);
  if (image.isNil()) return '';
  const bitmap = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation);
  bitmap.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(argv[0], true);
  return argv[0];
}`;

/** @param {string} command @param {string[]} args @param {string} [input] */
const run = (command, args, input) => execFileSync(command, args, { input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] });

/** @returns {string} path of the copied picture, or of the copied file */
export function fromClipboard() {
  const target = newTarget();
  const missing = 'There is no picture in the clipboard. Copy a screenshot, or give a file: grepshot screen.png';
  if (process.platform === 'darwin') {
    const path = run('osascript', ['-l', 'JavaScript', '-', target], PASTE).toString().trim();
    if (!path) throw new Problem(missing);
    return path;
  }
  for (const [command, ...args] of [['wl-paste', '--type', 'image/png'], ['xclip', '-selection', 'clipboard', '-t', 'image/png', '-o']]) {
    try {
      const bytes = run(command, args);
      if (bytes.length) {
        writeFileSync(target, bytes);
        return target;
      }
    } catch {
      // not installed, or no picture: try the next one
    }
  }
  throw new Problem(missing);
}

/** The screen of the running iOS simulator. */
export function fromSimulator() {
  const target = newTarget();
  try {
    run('xcrun', ['simctl', 'io', 'booted', 'screenshot', '--type=png', target]);
  } catch (error) {
    throw new Problem(`Could not take a picture of the simulator: ${lastLine(error)}`);
  }
  return target;
}

/** The screen of the connected Android phone or the running emulator. */
export function fromAndroid() {
  const target = newTarget();
  const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')];
  const adb = sdk.map((path) => path && join(path, 'platform-tools', 'adb')).find((path) => path && existsSync(path)) ?? 'adb';
  try {
    writeFileSync(target, run(adb, ['exec-out', 'screencap', '-p']));
  } catch (error) {
    throw new Problem(`Could not take a picture of the Android device: ${lastLine(error)}`);
  }
  return target;
}

/** @param {unknown} error */
const lastLine = (error) => {
  const { stderr, message } = /** @type {{ stderr?: Buffer, message: string }} */ (error);
  return String(stderr ?? '').trim().split('\n').pop() || message;
};
