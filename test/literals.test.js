import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLE, codeLiterals, layoutLiterals, readCode } from '../src/literals.js';

const texts = (source, ext) => codeLiterals(source, ext).map((l) => l.text);

test('Swift: escapes, interpolation with strings inside, comments, raw and multiline strings', () => {
  assert.deepEqual(texts(String.raw`Text("Say \"hi\"") // "not me"`, 'swift'), ['Say "hi"']);
  assert.deepEqual(texts(String.raw`Text("Hello \(user.name(or: "guest"))!")`, 'swift'), [`Hello ${HOLE}!`, 'guest']);
  assert.deepEqual(texts('/* "no" */ let a = #"C:\\new"#', 'swift'), ['C:\\new']);
  assert.deepEqual(texts('let a = """\n    One\n    two\n    """', 'swift'), ['\nOne\ntwo\n']);
});

test('Kotlin and Dart: $name and ${expression}', () => {
  assert.deepEqual(texts('Text("$count of ${list.map { it.size }} files")', 'kt'), [`${HOLE} of ${HOLE} files`]);
  assert.deepEqual(texts("Text('It\\'s ${user['name']}')", 'dart'), [`It's ${HOLE}`, 'name']);
});

test('a quote sign as a character does not open a string', () => {
  assert.deepEqual(texts(`char q = '"'; String s = "after";`, 'java'), ['after']);
});

test('JSX: text between tags, attributes, entities, values', () => {
  const source = `const A = () => <div title="Tip"><b>Don't stop</b><p>Total: {sum} &amp; more</p></div>;`;
  const found = codeLiterals(source, 'tsx');
  assert.deepEqual(found.filter((l) => l.ui).map((l) => l.text), ["Don't stop", `Total: ${HOLE} & more`]);
  assert.ok(found.some((l) => l.text === 'Tip'));
});

test('JSX: punctuation, entities, braces with code inside', () => {
  const shown = (source, ext = 'tsx') => codeLiterals(source, ext).filter((l) => l.ui).map((l) => l.text.trim());
  assert.deepEqual(shown('<p>Your trial is over; choose a plan</p>'), ['Your trial is over; choose a plan']);
  assert.deepEqual(shown('<p><b>Warning</b>, this is final.</p>'), ['Warning', ', this is final.']);
  assert.deepEqual(shown('<p>Click &ldquo;Save&rdquo; at the caf&eacute;</p>'), ['Click “Save” at the café']);
  assert.deepEqual(shown('<p>You have {items.filter((i) => i.unread).length} messages</p>'), [`You have ${HOLE} messages`]);
  assert.deepEqual(shown("<p>Ships on {format(date, { month: 'long' })}{' '}from Berlin</p>"), [`Ships on ${HOLE} from Berlin`]);
  assert.deepEqual(shown('<button>\n{#if busy}\n Saving\n{:else}\n Publish\n{/if}\n</button>', 'svelte'), ['Saving', 'Publish']);
});

test('Vue and Angular: expressions in attributes', () => {
  assert.deepEqual(texts(`<q-input :label="$t('login.email')" />`, 'vue'), ['login.email']);
  assert.deepEqual(texts(`<b [title]="isNew ? 'Create' : 'Update'"></b>`, 'html'), ['Create', 'Update']);
  assert.ok(texts(`<input placeholder="{{ 'login.email' | translate }}">`, 'html').includes('login.email'));
  assert.deepEqual(texts(`<b title="Don't stop"></b>`, 'html'), ["Don't stop"]);
});

test('comments and imports are blanked, and nothing moves', () => {
  const source = "import {\n  Header,\n} from './ui';\n// <Header />\nconst a = 'x'; <Header />";
  const { code } = readCode(source, 'tsx');
  assert.equal(code.length, source.length);
  assert.equal(code.indexOf('Header'), source.lastIndexOf('Header'));
});

test('generics and comparisons are not text nodes', () => {
  assert.deepEqual(codeLiterals('const m = new Map<string, Array<number>>(); if (a > b && c < d) run();', 'ts'), []);
});

test('offsets point at the text', () => {
  const source = 'let a = 1\nlet title = "Settings"';
  assert.equal(codeLiterals(source, 'swift')[0].at, source.indexOf('"Settings"'));
});

test('a string that is never closed does not swallow the rest of the file', () => {
  assert.deepEqual(texts('let a = "open\nlet b = "fine"', 'swift'), ['fine']);
});

test('layouts: texts, but no references and no design time samples', () => {
  const xml = '<TextView android:text="Hello &amp; bye" /><TextView android:text="@string/x" tools:text="Sample" app:title="Top" />';
  assert.deepEqual(layoutLiterals(xml).map((l) => l.text), ['Hello & bye', 'Top']);
});
