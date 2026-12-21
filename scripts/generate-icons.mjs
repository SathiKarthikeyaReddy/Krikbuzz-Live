// Renders the PNG app icons from client/public/icon.svg. Run `npm run icons` after changing the SVG.
import { Resvg } from '@resvg/resvg-js';
import { readFile, writeFile } from 'node:fs/promises';

const publicDir = new URL('../client/public/', import.meta.url);
const svg = await readFile(new URL('icon.svg', publicDir));

// The artwork sits inside the central 80% of a full-bleed square, so one drawing serves both the
// regular and the maskable icons.
const icons = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
];
for (const [name, size] of icons) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  await writeFile(new URL(name, publicDir), png);
  console.log(`${name} (${size}x${size})`);
}
