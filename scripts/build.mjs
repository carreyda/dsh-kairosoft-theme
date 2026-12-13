import { readFileSync, writeFileSync } from 'node:fs';
import { tokens } from '../src/palette.mjs';

const root = new URL('../', import.meta.url);
const readText = file => readFileSync(new URL(file, root), 'utf8').replace(/\r\n/g, '\n');
// DSH serves the client independently of the package directory. Each image
// is included exactly once, so a room can be mounted offline in any profile.
const art = {};
for (const file of ['day.png', 'night.png', 'pink.webp', 'yellow.webp']) {
  const [name, type] = file.split('.');
  const bytes = readFileSync(new URL('assets/' + file, root));
  art[name] = 'data:image/' + type + ';base64,' + bytes.toString('base64');
}
const sheet = ['src/room.css', 'src/components.css'].map(readText).join('\n');
const result = readText('src/client.js')
  .replace('__ROOM_TOKENS__', () => JSON.stringify(tokens))
  .replace('__ROOM_STYLES__', () => JSON.stringify(sheet))
  .replace('__ROOM_ART__', () => JSON.stringify(art));
const entry = new URL('client.js', root);
if (process.argv.includes('--check')) {
  if (readText('client.js') !== result) {
    throw new Error('client.js is stale. Run node scripts/build.mjs.');
  }
} else {
  writeFileSync(entry, result);
}
