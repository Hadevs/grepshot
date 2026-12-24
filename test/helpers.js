import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { answer } from '../src/find.js';
import { kindOf } from '../src/files.js';
import { buildIndex } from '../src/index.js';

/** An index of an app that is given as { path: text }. */
export const indexOf = (app) => buildIndex(Object.entries(app).map(([path, text]) => ({ path, kind: kindOf(path), text })));

/** A picture with these lines, one under the other, far enough apart to be separate texts. */
export const page = (...texts) => ({
  width: 400,
  height: 100 * texts.length,
  lines: texts.map((text, i) => ({ text, confidence: 1, x: 0.1, y: i / texts.length, width: 0.5, height: 0.2 / texts.length })),
});

export const find = (app, ...texts) => answer(page(...texts), indexOf(app));

/** Writes files into a new folder that is deleted after the test. */
export function folder(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'grepshot-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
