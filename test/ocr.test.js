import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTsv } from '../src/ocr.js';

test('Tesseract: words become lines, noise is dropped', () => {
  const row = (...cells) => cells.join('\t');
  const { width, height, lines } = parseTsv([
    'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
    row(1, 1, 0, 0, 0, 0, 0, 0, 200, 400, -1, ''),
    row(5, 1, 1, 1, 1, 1, 20, 40, 50, 20, 90, 'Dark'),
    row(5, 1, 1, 1, 1, 2, 80, 42, 60, 20, 80, 'mode'),
    row(5, 1, 2, 1, 1, 1, 0, 0, 5, 5, 3, '~'),
  ].join('\n'));
  assert.deepEqual([width, height], [200, 400]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Dark mode');
  assert.deepEqual([lines[0].x, lines[0].y, lines[0].width, lines[0].height], [0.1, 0.1, 0.6, 0.055]);
});
