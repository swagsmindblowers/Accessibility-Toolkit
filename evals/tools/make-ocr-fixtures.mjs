// Regenerates the pictures used by the OCR checks: node evals/tools/make-ocr-fixtures.mjs
// hours.png has real words in it, logo.png has a short name, photo.png has no text at all.
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'broken-site');
const browser = await chromium.launch({ args: ['--no-sandbox'], channel: process.env.A11Y_CHROME_CHANNEL || 'chrome' }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
const page = await browser.newPage({ viewport: { width: 1000, height: 300 } });
const make = async (file, w, h, html) => {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<body style="margin:0">${html}</body>`);
  await page.screenshot({ path: path.join(out, file), clip: { x: 0, y: 0, width: w, height: h } });
};
await make('hours.png', 980, 140, '<div style="width:980px;height:140px;background:#fff;color:#111;font:700 44px/140px Arial,Helvetica,sans-serif;text-align:center">Opening hours 9 to 5 Monday to Friday</div>');
await make('logo.png', 560, 100, '<div style="width:560px;height:100px;background:#fff;color:#0b3d91;font:700 40px/100px Arial,Helvetica,sans-serif;text-align:center">Derbyshire Law Centre</div>');
await make('photo.png', 420, 200, '<div style="width:420px;height:200px;background:linear-gradient(135deg,#2c5f2d,#97bc62 55%,#f4e285)"><div style="position:absolute;left:60px;top:50px;width:120px;height:120px;border-radius:50%;background:#1b4332"></div><div style="position:absolute;left:230px;top:90px;width:140px;height:70px;background:#8a5a44"></div></div>');
await browser.close();
console.log('written to', out);
