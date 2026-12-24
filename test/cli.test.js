import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { folder } from './helpers.js';

const bin = fileURLToPath(new URL('../bin/grepshot.js', import.meta.url));
const app = fileURLToPath(new URL('./app', import.meta.url));
const screen = fileURLToPath(new URL('./app/screen.png', import.meta.url));
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  return { status, stdout, stderr };
};

test('--help and --version', () => {
  assert.match(run('--help').stdout, /grepshot screen\.png/);
  assert.equal(run('--version').stdout.trim(), JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('mistakes are explained in one line, with exit code 2', (t) => {
  const dir = folder(t, { 'a.png': 'not a picture', 'a.swift': 'Text("a")' });
  const cases = [
    [['nope.png'], /No such picture: nope\.png/],
    [[screen, '-C', join(dir, 'nope')], /No such folder/],
    [[screen, '-n', 'x'], /--top/],
    [[screen, '--at', 'nope', '-C', app], /No tag, branch or commit "nope"/],
    [['a.png', 'b.png'], /One picture/],
    [[screen, '--svg', screen], /end in \.svg/],
    [[screen, '--open', '--at', 'HEAD', '-C', app], /--at/],
    [[screen, '--at', 'v1', '-C', dir], /needs a git repository/],
    [['--colour'], /--colour/],
    [[join(dir, 'a.png'), '-C', dir], /Could not read/],
  ];
  for (const [args, message] of cases) {
    const { status, stderr, stdout } = run(...args);
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, message);
    assert.equal(stderr.trim().split('\n').length, 1, stderr);
    assert.equal(stdout, '');
  }
});

test('a real picture: from the pixels to the line', (t) => {
  const svg = join(folder(t, {}), 'out.svg');
  const { status, stdout, stderr } = run(screen, '-C', app, '--json', '--svg', svg);
  assert.equal(status, 0, stderr);
  const answer = JSON.parse(stdout);
  assert.equal(answer.verdict, 'found');
  assert.equal(answer.candidates[0].file, 'Sources/WateringView.swift');
  assert.equal(answer.language, 'de');
  assert.match(readFileSync(svg, 'utf8'), /WateringView\.swift:\d+/);
  assert.match(run(screen, '-C', app).stdout, /^Sources\/WateringView\.swift:\d+\n/);
});

test('--open starts the editor with the file and the line', { skip: process.platform === 'win32' }, (t) => {
  const dir = folder(t, { 'My Editor/ed': '#!/bin/sh\nprintf "%s\\n" "$@" > "$(dirname "$0")/log"\n' });
  chmodSync(join(dir, 'My Editor/ed'), 0o755);
  const { status, stderr } = spawnSync(process.execPath, [bin, screen, '-C', app, '--open', '--engine', 'tesseract'], { encoding: 'utf8', env: { ...process.env, VISUAL: `'${dir}/My Editor/ed' --wait` } });
  if (/not installed/.test(stderr)) return t.skip('no Tesseract');
  assert.equal(status, 0, stderr);
  const [wait, line, file] = readFileSync(join(dir, 'My Editor/log'), 'utf8').split('\n');
  assert.equal(wait, '--wait');
  assert.match(line, /^\+\d+$/);
  assert.equal(file, join(app, 'Sources/WateringView.swift'));
});

test('a reader that stops early is no error', { skip: process.platform === 'win32' }, () => {
  const { status, stderr } = spawnSync('/bin/sh', ['-c', `"${process.execPath}" "${bin}" --help | true; exit 0`], { encoding: 'utf8' });
  assert.deepEqual([status, stderr], [0, '']);
});
