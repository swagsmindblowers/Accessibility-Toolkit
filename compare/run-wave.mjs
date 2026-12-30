// Usage: xvfb-run -a node compare/run-wave.mjs <set> [extension-folder]
// Loads the WAVE Chrome extension (WebAIM, version read from its manifest) into a real Chrome window, starts it on each page
// exactly as clicking its icon does, and reads the results object it builds in the page. Needs a display (xvfb on Linux).
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { SETS } from './pages.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'evals', 'broken-site');
const name = process.argv[2];
const ext = process.argv[3] || '/tmp/wave/ext';
const set = SETS[name];
const out = path.join(here, 'out', name);
await fs.mkdir(out, { recursive: true });
let urls, server = null, delay = 500;
if (name === 'dlc') urls = JSON.parse(await fs.readFile(path.join(out, 'pages.json'), 'utf8'));
else if (set.local) {
  const TYPES = { '.png': 'image/png', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.xml': 'application/xml' };
  let port = 0;
  server = http.createServer(async (req, res) => {
    const p = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    try { const e = path.extname(p); let b = await fs.readFile(path.join(root, p)); if (!TYPES[e]) b = Buffer.from(b.toString().replaceAll('__WWW_ORIGIN__', `http://www.localhost:${port}`).replaceAll('__ORIGIN__', `http://localhost:${port}`)); res.writeHead(200, { 'content-type': TYPES[e] || 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, r)); port = server.address().port;
  urls = set.pages.map((p) => `http://localhost:${port}${p}`); delay = 0;
} else urls = set.pages;

const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json'), 'utf8'));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'wave-prof-'));
const ctx = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: false, userAgent: undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
const t0 = Date.now();
const pages = [];
for (const url of urls) {
  const page = await ctx.newPage();
  try {
    await new Promise((r) => setTimeout(r, delay));
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    await page.bringToFront();
    const tab = await sw.evaluate(async (u) => { const ts = await chrome.tabs.query({}); const t = ts.find((x) => x.url === u) || ts.find((x) => x.active); return { id: t.id, url: t.url }; }, page.url());
    await sw.evaluate(async ({ id, url: u }) => serviceworker.func.runWave(id, u), tab);
    let res = null;
    for (let i = 0; i < 40 && !res; i++) { await page.waitForTimeout(500); res = await page.evaluate(() => { try { return window.wave && wave.results && wave.results.categories ? { statistics: wave.results.statistics, categories: Object.fromEntries(Object.entries(wave.results.categories).map(([k, v]) => [k, { count: v.count, items: Object.fromEntries(Object.entries(v.items || {}).map(([id, x]) => [id, { count: x.count, description: x.description }])) }])) } : null; } catch { return null; } }); }
    pages.push({ url: page.url(), status: resp && resp.status(), ...(res || { error: 'WAVE produced no results in 20 seconds' }) });
  } catch (e) { pages.push({ url, error: e.message }); } finally { await page.close().catch(() => {}); }
}
await fs.writeFile(path.join(out, 'wave.json'), JSON.stringify({ extension: `${manifest.name} ${manifest.version}`, seconds: (Date.now() - t0) / 1000, pages }, null, 2));
await ctx.close();
if (server) server.close();
console.log(`${name}: WAVE ${manifest.version} on ${urls.length} pages in ${((Date.now() - t0) / 1000).toFixed(0)} s; ${pages.filter((p) => p.error).length} failed`);
