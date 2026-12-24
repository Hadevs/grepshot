import test from 'node:test';
import assert from 'node:assert/strict';
import { fold } from '../src/fold.js';
import { HOLE } from '../src/literals.js';
import { compare, matchTexts } from '../src/match.js';
import { page } from './helpers.js';

const like = (seen, text, joined = false) => compare(fold(seen), fold(text), joined);

test('folding forgives what text recognition gets wrong, and keeps what matters', () => {
  assert.equal(fold('  Café: 10 Ill! '), fold('cafe lo iii'));
  assert.equal(fold('Straße'), fold('StraBe'));
  assert.notEqual(fold('が'), fold('か'));
  assert.equal(fold(`a ${HOLE} ${HOLE}`), `a${HOLE}`);
});

test('the better the match, the higher the number', () => {
  assert.equal(like('Account settings', 'Account settings'), 1);
  const typo = like('Accoumt settings', 'Account settings');
  const value = like('3 files selected', `${HOLE} files selected`);
  const part = like('Your files stay on', 'Your files stay on this device and are never sent anywhere');
  for (const quality of [typo, value, part]) assert.ok(quality > 0.5 && quality < 1, String(quality));
  assert.equal(like('Account settings', 'Privacy policy'), 0);
});

test('short words must be exact', () => {
  assert.equal(like('Send', 'Sand'), 0);
  assert.equal(like('Send', 'Send'), 1);
});

test('a text that is mostly placeholder fits nothing by chance', () => {
  assert.equal(like('Blender Studio made this film', `${HOLE} by ${HOLE}`), 0);
  assert.equal(like('Written by somebody else entirely', `by ${HOLE}`), 0);
});

test('a line of a long text with a placeholder', () => {
  const long = `Do you want to move ${HOLE} to the trash? You can restore it for thirty days.`;
  assert.ok(like('Do you want to move Holidays to the', long) > 0.4);
  assert.equal(like('Blender Studio made this film', `${HOLE} is not allowed to see the contents of this folder`), 0);
});

const text = (raw) => ({ raw, folded: fold(raw), places: [], keys: [] });

test('lines of one paragraph are joined, and each line is used once', () => {
  const lines = ['Turn on notifications', 'to hear about new', 'messages'].map((t, i) => ({ text: t, confidence: 1, x: 0.1, y: 0.1 + i * 0.03, width: 0.5, height: 0.025 }));
  const seen = matchTexts(lines, [text('Turn on notifications to hear about new messages'), text('Messages')]);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].unit.lines, [0, 1, 2]);
});

test('a paragraph is not lost when its last word is a text of its own', () => {
  const lines = ['Do you want to move Holidays to the', 'trash?'].map((t, i) => ({ text: t, confidence: 1, x: 0.1, y: 0.1 + i * 0.03, width: 0.5, height: 0.025 }));
  const seen = matchTexts(lines, [text(`Do you want to move ${HOLE} to the trash?`), text('Trash')]);
  assert.deepEqual(seen.map((s) => s.unit.lines), [[0, 1]]);
});

test('texts that stand apart are not joined', () => {
  const seen = matchTexts(page('Dark mode', 'Language').lines, [text('Dark mode'), text('Language')]);
  assert.deepEqual(seen.map((s) => s.matches[0].text.raw), ['Dark mode', 'Language']);
});

test('no lines and no texts are fine', () => {
  assert.deepEqual(matchTexts([], [text('Hello')]), []);
  assert.deepEqual(matchTexts(page('Hello').lines, []), []);
});
