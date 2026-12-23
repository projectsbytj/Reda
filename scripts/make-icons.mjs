/**
 * Turns the drawings icon.svg and document.svg into the icon files that Windows and Linux need.
 *
 * Run with: npm run make-icons, only after changing a drawing. The results are kept in Git.
 *
 * Electron draws them, because it is already installed; no image library is needed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, nativeImage } from 'electron';

const folder = path.join(import.meta.dirname, '../packages/app/resources');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

/** Draws an SVG file in one size and returns it as PNG. */
async function draw(window, svg, size) {
  // Drawn by the page itself, so the display settings of this computer do not matter.
  const url = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ${size};
    canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size});
    return canvas.toDataURL('image/png');
  })()`);
  return nativeImage.createFromDataURL(url).toPNG();
}

/** Puts PNG pictures of several sizes in one Windows icon file. */
function toIco(pictures) {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pictures.length, 4);
  let offset = header.length;
  pictures.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size % 256, entry); // 0 means 256
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per dot
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}

void app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('data:text/html,<title>Icons</title>');
  for (const name of ['icon', 'document']) {
    const svg = fs.readFileSync(path.join(folder, `${name}.svg`), 'utf8');
    const pictures = [];
    for (const size of SIZES) pictures.push({ size, png: await draw(window, svg, size) });
    fs.writeFileSync(path.join(folder, `${name}.ico`), toIco(pictures));
    fs.writeFileSync(path.join(folder, `${name}.png`), await draw(window, svg, 512));
  }
  app.quit();
});
