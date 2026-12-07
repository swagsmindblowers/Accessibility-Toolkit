// Draws the app icon from an SVG in this file (no outside artwork), at several sizes, and packs a Windows .ico.
// Run: node tools/make-icon.mjs   Writes build/icon.png (512) and build/icon.ico.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<rect width="512" height="512" rx="96" fill="#0b3d91"/>
<rect x="120" y="86" width="230" height="300" rx="20" fill="#ffffff"/>
<rect x="152" y="130" width="120" height="22" rx="8" fill="#0b3d91"/>
<rect x="152" y="176" width="166" height="16" rx="8" fill="#6b6b6b"/>
<rect x="152" y="212" width="150" height="16" rx="8" fill="#6b6b6b"/>
<rect x="152" y="248" width="166" height="16" rx="8" fill="#6b6b6b"/>
<circle cx="318" cy="322" r="84" fill="#0b3d91" stroke="#ffffff" stroke-width="26"/>
<circle cx="318" cy="322" r="46" fill="#ffffff"/>
<path d="M376 380 L446 450" stroke="#ffffff" stroke-width="34" stroke-linecap="round"/>
</svg>`;

const args = process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
let browser;
for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { browser = await chromium.launch({ args, ...o }); break; } catch { /* next */ } }
if (!browser) { console.error('No browser found to draw the icon.'); process.exit(1); }
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngs = {};
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const s of sizes) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<body style="margin:0;background:transparent">${SVG.replace('width="512" height="512"', `width="${s}" height="${s}"`)}</body>`);
  pngs[s] = await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
}
await browser.close();
await fs.mkdir(out, { recursive: true });
await fs.writeFile(path.join(out, 'icon.png'), pngs[512]);

// .ico with PNG-compressed images (Windows Vista and later); 256 is stored as 0
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(icoSizes.length, 4);
let offset = 6 + 16 * icoSizes.length;
const dirs = [], datas = [];
for (const s of icoSizes) {
  const d = Buffer.alloc(16); d[0] = s === 256 ? 0 : s; d[1] = s === 256 ? 0 : s; d[2] = 0; d[3] = 0; d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
  d.writeUInt32LE(pngs[s].length, 8); d.writeUInt32LE(offset, 12); offset += pngs[s].length; dirs.push(d); datas.push(pngs[s]);
}
await fs.writeFile(path.join(out, 'icon.ico'), Buffer.concat([head, ...dirs, ...datas]));
console.log('Wrote build/icon.png and build/icon.ico');
