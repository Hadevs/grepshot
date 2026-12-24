import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindOf, readFiles } from '../src/files.js';
import { folder } from './helpers.js';

const paths = (files) => files.map((f) => f.path).sort();

test('kinds of files', () => {
  assert.equal(kindOf('app/src/main/res/values-de/strings.xml'), 'table');
  assert.equal(kindOf('app/src/main/res/layout/main.xml'), 'layout');
  assert.equal(kindOf('App/View.swift'), 'code');
  assert.equal(kindOf('README.md'), null);
});

test('a folder without git: tests, generated and vendored files are left out', (t) => {
  const dir = folder(t, {
    'App/View.swift': 'Text("a")',
    'AppTests/ViewTests.swift': 'x',
    'node_modules/x/index.js': 'x',
    'lib/a.g.dart': 'x',
    'lib/b.dart': '// GENERATED CODE - DO NOT MODIFY BY HAND\nx',
    'lib/c.dart': '/// The code is generated on the server.\nx',
  });
  assert.deepEqual(paths(readFiles(dir)), ['App/View.swift', 'lib/c.dart']);
});

test('git: ignored files are left out, and an old commit can be searched, also from a folder inside', (t) => {
  const dir = folder(t, { '.gitignore': 'out/\n', 'app/ü/Old name.swift': 'Text("Before")', 'out/X.swift': 'x' });
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'ignore' });
  git('init');
  git('add', '.');
  git('commit', '-m', 'one', '--no-gpg-sign');
  git('tag', 'v1');
  writeFileSync(join(dir, 'app/ü/Old name.swift'), 'Text("After")');
  assert.deepEqual(readFiles(dir), [{ path: 'app/ü/Old name.swift', kind: 'code', text: 'Text("After")' }]);
  assert.deepEqual(readFiles(dir, 'v1'), [{ path: 'app/ü/Old name.swift', kind: 'code', text: 'Text("Before")' }]);
  assert.deepEqual(paths(readFiles(join(dir, 'app'), 'v1')), ['ü/Old name.swift']);
});

test('a partial clone says what is missing instead of searching the rest', (t) => {
  const dir = folder(t, { 'from/A.swift': 'Text("Before")', 'from/B.swift': 'Text("Same")' });
  const git = (cwd, ...args) => execFileSync('git', ['-C', join(dir, cwd), '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'ignore' });
  git('from', 'init');
  git('from', 'add', '.');
  git('from', 'commit', '-m', 'one', '--no-gpg-sign');
  git('from', 'tag', 'v1');
  writeFileSync(join(dir, 'from/A.swift'), 'Text("After")');
  git('from', 'commit', '-am', 'two', '--no-gpg-sign');
  git('from', 'config', 'uploadpack.allowFilter', 'true');
  git('.', 'clone', '--filter=blob:none', `file://${dir}/from`, 'to');
  assert.throws(() => readFiles(join(dir, 'to'), 'v1'), /partial clone: 1 files of v1/);
  assert.equal(readFiles(join(dir, 'to'), 'HEAD').length, 2);
});

test('UTF-16 .strings files', (t) => {
  const dir = folder(t, {});
  writeFileSync(join(dir, 'a.strings'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('"a" = "ü";', 'utf16le')]));
  assert.equal(readFiles(dir)[0].text, '"a" = "ü";');
});
