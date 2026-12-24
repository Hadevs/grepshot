// Draws the answer over the picture: a box around every text that was found, and where it stands in the code.
import { readFileSync } from 'node:fs';
import { Problem } from './problem.js';

const escape = (/** @type {string} */ s) => s.replace(/[&<>"]/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** What browsers can show, by the first bytes of the file. @param {Buffer} bytes */
export function typeOf(bytes) {
  const start = bytes.toString('latin1', 0, 12);
  const type = start.startsWith('\x89PNG') ? 'png' : start.startsWith('\xff\xd8') ? 'jpeg' : start.startsWith('GIF8') ? 'gif' : start.endsWith('WEBP') ? 'webp' : null;
  if (!type) throw new Problem('--svg needs a PNG, JPEG, WebP or GIF picture');
  return type;
}

/** @param {string} image @param {import('./find.js').Answer} answer @returns {string} an SVG picture with the screenshot inside */
export function annotate(image, answer) {
  const scale = 400 / answer.picture.width;
  const width = 400;
  const height = Math.round(answer.picture.height * scale);
  const left = width + 60;
  const row = 40;
  const places = [...answer.places].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const total = Math.max(height, places.length * row + 90);
  const best = answer.candidates[0];
  // Every label stands next to its text when there is room, and is pushed down when there is not.
  let free = 90;
  const labels = places.map((place) => {
    const wish = place.box.y * height + (place.box.height * height) / 2;
    const y = Math.max(free, wish);
    free = y + row;
    return y;
  });
  let floor = total - 20;
  for (let i = labels.length - 1; i >= 0; i--) {
    labels[i] = Math.min(labels[i], floor);
    floor = labels[i] - row;
  }
  const bytes = readFileSync(image);
  const short = (/** @type {string} */ path) => path.slice(path.lastIndexOf('/') + 1);
  const cut = (/** @type {string} */ s) => (s.length > 46 ? s.slice(0, 45) + '…' : s);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${left + 460} ${total}" width="${left + 460}" height="${total}" font-family="ui-sans-serif, system-ui, sans-serif">
<rect width="100%" height="100%" fill="#0d1117"/>
<image href="data:image/${typeOf(bytes)};base64,${bytes.toString('base64')}" width="${width}" height="${height}"/>
${best ? `<text x="${left}" y="38" fill="#e6edf3" font-size="22" font-weight="600">${escape(short(best.file))}:${best.line}</text>` : ''}
${places.map((place, i) => {
    const box = { x: place.box.x * width - 3, y: place.box.y * height - 3, w: place.box.width * width + 6, h: place.box.height * height + 6 };
    const own = place.file === best?.file;
    const colour = own ? '#3fb950' : '#58a6ff';
    const from = box.x + box.w;
    return `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="4" fill="none" stroke="${colour}" stroke-width="2"/>
<path d="M${from.toFixed(1)} ${(box.y + box.h / 2).toFixed(1)} C${(from + 40).toFixed(1)} ${(box.y + box.h / 2).toFixed(1)} ${left - 50} ${labels[i].toFixed(1)} ${left - 8} ${labels[i].toFixed(1)}" fill="none" stroke="${colour}" stroke-opacity=".55"/>
<text x="${left}" y="${(labels[i] - 2).toFixed(1)}" fill="#e6edf3" font-size="13">${escape(cut(place.text))}</text>
<text x="${left}" y="${(labels[i] + 14).toFixed(1)}" fill="${colour}" font-size="12" font-family="ui-monospace, Menlo, monospace">${escape(short(place.file))}:${place.line}</text>`;
  }).join('\n')}
</svg>
`;
}
