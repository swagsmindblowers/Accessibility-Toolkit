#!/usr/bin/env node
// Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500]
// Env:   A11Y_NO_SANDBOX=1 (needed when running as root in a container)
//        A11Y_CHROME_PATH=/path/to/chrome (optional)
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runCustomChecks } from './checks.mjs';
import { personasFor, severityFor, wcagFromTags } from './triage.mjs';
import { aggregate, renderReport } from './report.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const target = args.find((a) => /^https?:\/\//.test(a));
if (!target) {
  console.error('Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500]');
  process.exit(1);
}
const maxPages = +opt('max-pages', 12);
const outDir = opt('out', 'out');
const delay = +opt('delay', 500);
const origin = new URL(target).origin;
const SKIP_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|gif|svg|webp|mp[34]|mov|csv)(\?|$)/i;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

function normalise(href, base) {
  try {
    const u = new URL(href, base);
    if (u.origin !== origin || SKIP_EXT.test(u.pathname)) return null;
    u.hash = '';
    return u.href.replace(/\/$/, '') || u.href;
  } catch { return null; }
}

const launchOpts = {
  args: process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
};
if (process.env.A11Y_CHROME_PATH) launchOpts.executablePath = process.env.A11Y_CHROME_PATH;
else launchOpts.channel = 'chrome';

const browser = await chromium.launch(launchOpts).catch((e) => {
  console.error('Could not start Chrome. Install Chrome, or run: npx playwright-core install chromium\n' + e.message);
  process.exit(2);
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  userAgent: 'Mozilla/5.0 (compatible; a11y-toolkit audit; +accessibility review)',
});

const queue = [normalise(target, target)];
const seen = new Set(queue);
const pages = [];
let failed = 0;

while (queue.length && pages.length < maxPages) {
  const url = queue.shift();
  const page = await context.newPage();
  try {
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 })
      .catch(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    if (!resp || resp.status() >= 400) throw new Error(`HTTP ${resp ? resp.status() : 'none'}`);
    console.error(`[${pages.length + 1}/${maxPages}] ${url}`);

    // discover links first, before checks change page state
    const links = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const h of links) {
      const n = normalise(h, url);
      if (n && !seen.has(n)) { seen.add(n); queue.push(n); }
    }

    const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    const violations = axe.violations.map((v) => ({
      id: v.id, help: v.help, helpUrl: v.helpUrl, impact: v.impact,
      severity: severityFor(v.impact),
      personas: personasFor(v.id, v.tags),
      wcag: wcagFromTags(v.tags),
      nodes: v.nodes.length,
      example: v.nodes[0] ? `${v.nodes[0].target.join(' ')}: ${v.nodes[0].html.slice(0, 160)}` : '',
    }));
    const custom = await runCustomChecks(page);
    pages.push({
      url, title: await page.title(),
      axe: {
        violations: violations.map((v) => ({ ...v })),
        needsReview: axe.incomplete.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.length })), passes: axe.passes.length,
      },
      custom: custom.findings, meta: custom.meta,
    });
  } catch (e) {
    failed++;
    console.error(`  failed: ${url} (${e.message})`);
  } finally {
    await page.close();
  }
  if (delay) await new Promise((r) => setTimeout(r, delay));
}
await browser.close();

// normalise the shape aggregate() expects (title field on axe violations)
for (const p of pages) for (const v of p.axe.violations) v.title = v.help;
const issues = aggregate(pages);
const started = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(path.join(outDir, 'results.json'),
  JSON.stringify({ target, started, pages, issues: issues.map((i) => ({ ...i, pages: [...i.pages] })) }, null, 2));
await fs.writeFile(path.join(outDir, 'report.md'), renderReport({ target, started, pages, issues, skipped: failed }));
console.error(`Done. ${pages.length} pages, ${issues.length} distinct issues. See ${outDir}/report.md`);
