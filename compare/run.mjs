// Usage: node compare/run.mjs <set> [--pages url1,url2]   (writes compare/out/<set>/)
// Runs this toolkit and axe-core on its own over the same pages, one page at a time, and saves comparable findings.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { runAudit } from '../engine/index.mjs';
import { SETS } from './pages.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'evals', 'broken-site');
const name = process.argv[2];
const set = SETS[name];
if (!set && name !== 'dlc') { console.error('Unknown set. Use one of: ' + Object.keys(SETS).join(', ') + ', dlc'); process.exit(1); }
const out = path.join(here, 'out', name);
await fs.mkdir(out, { recursive: true });

let urls, server = null, delay = 500;
if (name === 'dlc') {
  urls = JSON.parse(await fs.readFile(path.join(out, 'pages.json'), 'utf8'));
} else if (set.local) {
  const TYPES = { '.png': 'image/png', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.xml': 'application/xml' };
  let port = 0;
  server = http.createServer(async (req, res) => {
    const p = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    try { const ext = path.extname(p); let b = await fs.readFile(path.join(root, p)); if (!TYPES[ext]) b = Buffer.from(b.toString().replaceAll('__WWW_ORIGIN__', `http://www.localhost:${port}`).replaceAll('__ORIGIN__', `http://localhost:${port}`)); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, r)); port = server.address().port;
  urls = set.pages.map((p) => `http://localhost:${port}${p}`); delay = 0;
} else urls = set.pages;

const sandbox = process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];

// ---- this toolkit, as the app's Standard check would run it on these pages (no AI, no speech) ----
const t0 = Date.now();
const ours = await runAudit({ urls, delay, concurrency: 1, senses: { reading: true, sight: 3, hearing: 0, checks: 0 }, noSandbox: !!process.env.A11Y_NO_SANDBOX }, () => {});
const oursSeconds = (Date.now() - t0) / 1000;
await fs.writeFile(path.join(out, 'ours.json'), JSON.stringify({ seconds: oursSeconds, pages: ours.pages.map((p) => ({ url: p.url, title: p.title, axe: p.axe, custom: p.custom.map(({ id, title, severity, method, count, elements }) => ({ id, title, severity, method, count, elements })), thirdParty: (p.thirdParty || []).map(({ id, source, count }) => ({ id, source, count })) })), failures: ours.crawl.failures }, null, 2));

// ---- axe-core on its own: same browser, same rule tags, same politeness ----
let browser = null;
for (const o of [{ channel: 'chrome' }, {}]) { try { browser = await chromium.launch({ args: sandbox, ...o }); break; } catch { /* next */ } }
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: 'accessibility-toolkit-comparison (polite test run)' });
const t1 = Date.now();
const axePages = [];
for (const url of urls) {
  const page = await ctx.newPage();
  try {
    await new Promise((r) => setTimeout(r, delay));
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    axePages.push({ url: page.url(), status: resp && resp.status(), violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => ({ selector: n.target.flat().join(' '), html: n.html.slice(0, 160) })) })), incomplete: r.incomplete.map((v) => ({ id: v.id, nodes: v.nodes.length })) });
  } catch (e) { axePages.push({ url, error: e.message }); } finally { await page.close().catch(() => {}); }
}
await fs.writeFile(path.join(out, 'axe.json'), JSON.stringify({ seconds: (Date.now() - t1) / 1000, pages: axePages }, null, 2));
await browser.close();
if (server) server.close();
console.log(`${name}: ${urls.length} pages. toolkit ${oursSeconds.toFixed(0)} s, axe-core alone ${((Date.now() - t1) / 1000).toFixed(0)} s`);
