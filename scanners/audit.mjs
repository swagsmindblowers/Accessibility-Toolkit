#!/usr/bin/env node
// Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500]
//          [--sitemap] [--keep-query] [--debug]
//        node scanners/audit.mjs --urls urls.txt [--out out]
// Env:   A11Y_NO_SANDBOX=1 (needed when running as root in a container)
//        A11Y_CHROME_PATH=/path/to/chrome (optional)
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runCustomChecks } from './checks.mjs';
import { personasFor, severityFor, wcagFromTags } from './triage.mjs';
import { aggregate, renderReport } from './report.mjs';
import { inPageArgs } from './evidence.mjs';
import {
  classifyLink, pageKey, parentSections, parseRobots, parseSitemap, parseUrlList, roundRobinBySection, sameSite, sectionOf, siteKey,
} from './crawl.mjs';

const USAGE = 'Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500] [--sitemap] [--keep-query] [--debug]\n'
  + '       node scanners/audit.mjs --urls urls.txt [--out out]';
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const debug = flag('debug');
const keepQuery = flag('keep-query');
const useSitemap = flag('sitemap');
const urlsFile = opt('urls', null);
const outDir = opt('out', 'out');
const delay = +opt('delay', 500);
const maxPagesGiven = args.includes('--max-pages');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const MAX_EVIDENCE = 5;

let explicitUrls = null;
if (urlsFile) {
  try { explicitUrls = parseUrlList(await fs.readFile(urlsFile, 'utf8')); } catch (e) { console.error(e.message); process.exit(1); }
  if (!explicitUrls.length) { console.error(`No URLs found in ${urlsFile}`); process.exit(1); }
}
const target = explicitUrls ? explicitUrls[0] : args.find((a) => /^https?:\/\//.test(a));
if (!target) { console.error(USAGE); process.exit(1); }
// With --urls every listed page is scanned unless --max-pages is given. When crawling, the default is 12.
const maxPages = maxPagesGiven ? +opt('max-pages', 12) : explicitUrls ? Infinity : 12;
const siteUrl = target;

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.error(m);
const dbg = (m) => { if (debug) console.error(`  [debug] ${m}`); };

async function fetchText(url) {
  try {
    const r = await context.request.get(url, { timeout: 15000 });
    return { status: r.status(), body: await r.text() };
  } catch (e) { return { status: 0, body: '', error: e.message }; }
}

// ---- crawl state ----
const seen = new Map();        // pageKey -> first URL we heard about
const pending = new Map();     // pageKey -> queue entry not yet fetched
const queue = [];
const scannedKeys = new Set();
const keyOpts = { keepQuery: explicitUrls ? true : keepQuery };
const skipped = {};            // reason -> Set of URLs
const otherSites = {};         // host -> number of distinct links
const variants = new Map();    // pageKey -> { kept, variants: Set }
const note = (reason, what) => { (skipped[reason] ||= new Set()).add(what); };

function enqueue(url, where = 'link') {
  const key = pageKey(url, keyOpts);
  const entry = { url, key, src: where };
  queue.push(entry);
  pending.set(key, entry);
  seen.set(key, url);
  dbg(`QUEUED (${where}): ${url}`);
}

// Which page to scan next. With a small --max-pages, scanning in discovery order spends the whole budget on the
// first few menu sections or on one big section (30 news posts). Instead: pick from the top-level section
// (/about-us, /news-events, ...) with the fewest pages scanned so far, prefer pages found through links over
// pages only listed in the sitemap, then keep discovery order.
const sectionCounts = new Map();
function pickNext() {
  if (explicitUrls) return queue.shift();
  let best = 0;
  let bestScore = null;
  const parents = parentSections([...seen.values()]);
  queue.forEach((e, i) => {
    const score = [sectionCounts.get(sectionOf(e.url, parents)) || 0, e.src === 'sitemap' ? 1 : 0, i];
    if (!bestScore || score[0] < bestScore[0]
      || (score[0] === bestScore[0] && (score[1] < bestScore[1] || (score[1] === bestScore[1] && score[2] < bestScore[2])))) {
      best = i; bestScore = score;
    }
  });
  return queue.splice(best, 1)[0];
}

let robots = { sitemaps: [], isDisallowed: () => false };
const sitemapInfo = { requested: useSitemap, source: null, found: 0, tried: [] };

if (explicitUrls) {
  for (const u of explicitUrls) if (!seen.has(pageKey(u, keyOpts))) enqueue(u, 'url list');
} else {
  enqueue(siteUrl, 'start');
  const origin = new URL(siteUrl).origin;
  const r = await fetchText(new URL('/robots.txt', origin).href);
  if (r.status === 200 && /user-agent/i.test(r.body)) { robots = parseRobots(r.body); dbg(`robots.txt read: ${robots.sitemaps.length} sitemap line(s)`); }
  await sleep(delay);

  if (useSitemap) {
    const visited = new Set();
    const urls = [];
    const visit = async (u, depth) => {
      if (visited.has(u) || depth > 3 || visited.size > 60) return;
      if (!sameSite(u, siteUrl)) { dbg(`sitemap link on another site, not fetched: ${u}`); return; }
      visited.add(u);
      const res = await fetchText(u);
      sitemapInfo.tried.push({ url: u, status: res.status });
      const sm = res.status === 200 ? parseSitemap(res.body) : { kind: null, locs: [] };
      if (!sm.kind) { log(`  sitemap: ${u} -> ${res.status === 200 ? 'not a sitemap (web page)' : 'HTTP ' + res.status}`); await sleep(delay); return; }
      log(`  sitemap: ${u} -> ${sm.kind} with ${sm.locs.length} entries`);
      await sleep(delay);
      if (sm.kind === 'index') for (const loc of sm.locs) await visit(loc, depth + 1);
      else urls.push(...sm.locs);
    };
    const roots = [new URL('/sitemap.xml', origin).href, ...robots.sitemaps];
    for (const root of [...new Set(roots)]) {
      const before = urls.length;
      await visit(root, 0);
      if (urls.length > before && !sitemapInfo.source) sitemapInfo.source = root;
    }
    const uniqueUrls = [...new Set(urls)];
    sitemapInfo.found = uniqueUrls.length;
    // (The order is decided later by pickNext, which spreads the budget across sections.)
    for (const u of roundRobinBySection(uniqueUrls)) {
      const c = classifyLink(u, siteUrl, { siteUrl, seen, keepQuery: keyOpts.keepQuery, isDisallowed: robots.isDisallowed });
      dbg(`sitemap entry ${c.reason}: ${u}`);
      if (c.reason === 'queue') enqueue(c.href, 'sitemap');
      else note(c.reason, u);
    }
    if (!sitemapInfo.found) log('  sitemap: none found, relying on links only');
  }
}

const pages = [];
const failures = [];

// Judge whether each axe node sits in or under a third-party widget (map, embed, other site's iframe).
async function thirdPartyFlags(page, nodeTargets, site) {
  if (!nodeTargets.length) return [];
  return page.evaluate(({ targets, a }) => {
    const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
    return targets.map((t) => {
      try {
        const sel = Array.isArray(t[0]) ? t[0][t[0].length - 1] : t[0];
        const el = document.querySelector(sel);
        if (!el) return false;
        // t.length > 1 means the node lives inside a frame: judge by who serves that frame
        if (t.length > 1) return el.tagName === 'IFRAME' ? H.frameIsThirdParty(el) : false;
        return H.isThirdParty(el);
      } catch { return false; }
    });
  }, { targets: nodeTargets, a: inPageArgs(site) });
}

while (queue.length && pages.length < maxPages) {
  const entry = pickNext();
  pending.delete(entry.key);
  const url = entry.url;
  const page = await context.newPage();
  try {
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 })
      .catch(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    if (!resp || resp.status() >= 400) throw new Error(`HTTP ${resp ? resp.status() : 'none'}`);
    // Always work from where the browser actually landed (a www address may redirect to non-www, or the reverse)
    const landed = page.url();
    dbg(`requested ${url} -> landed on ${landed}`);
    if (!explicitUrls && !sameSite(landed, siteUrl)) throw new Error(`redirected to another site (${new URL(landed).origin}), not scanned`);
    const landedKey = pageKey(landed, keyOpts);
    if (scannedKeys.has(landedKey)) { dbg(`redirected to a page already scanned: ${landed}`); continue; }
    scannedKeys.add(landedKey);
    { const sec = sectionOf(landed, parentSections([...seen.values()])); sectionCounts.set(sec, (sectionCounts.get(sec) || 0) + 1); }
    if (!seen.has(landedKey)) seen.set(landedKey, landed);
    log(`[${pages.length + 1}${Number.isFinite(maxPages) ? '/' + maxPages : ''}] ${landed}`);

    // discover links first, before checks change page state
    if (!explicitUrls) {
      const links = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
      const ctx = { siteUrl, seen, keepQuery: keyOpts.keepQuery, isDisallowed: robots.isDisallowed };
      for (const h of links) {
        const c = classifyLink(h, landed, ctx);
        if (c.reason === 'queue') { enqueue(c.href, 'link'); continue; }
        if (c.reason === 'other-site') { note('other-site', h); (otherSites[c.detail] ||= new Set()).add(new URL(h, landed).href); }
        else if (c.reason === 'query-variant' || c.reason === 'already-seen') {
          if (c.reason === 'query-variant') {
            const v = variants.get(c.key) || { kept: c.first, variants: new Set() };
            v.variants.add(c.href); variants.set(c.key, v);
            // prefer the plain address over a query-string variant if the variant is still waiting in the queue
            const waiting = pending.get(c.key);
            if (waiting && new URL(waiting.url).search && !new URL(c.href).search) {
              dbg(`  swapping queued ${waiting.url} for plain ${c.href}`);
              waiting.url = c.href; seen.set(c.key, c.href);
            }
          }
        } else note(c.reason, h);
        dbg(`${c.reason === 'queue' ? 'QUEUED' : c.reason}${c.reason === 'other-site' ? ' (' + c.detail + ')' : ''}${c.first ? ' of ' + c.first : ''}: ${h}`);
      }
    }

    const site = siteKey(landed);
    const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();

    // Classify every axe node as site-owned or third-party in one round trip
    const nodeRefs = [];
    for (const v of axe.violations) v.nodes.forEach((n, i) => nodeRefs.push({ v, i, t: n.target }));
    const incompleteRefs = [];
    for (const v of axe.incomplete) v.nodes.forEach((n, i) => incompleteRefs.push({ v, i, t: n.target }));
    const flags = await thirdPartyFlags(page, [...nodeRefs, ...incompleteRefs].map((r) => r.t), site);
    nodeRefs.forEach((r, k) => { r.tp = flags[k]; });
    incompleteRefs.forEach((r, k) => { r.tp = flags[nodeRefs.length + k]; });

    const violations = [];
    const thirdParty = [];
    for (const v of axe.violations) {
      const mine = v.nodes.filter((_, i) => !nodeRefs.find((r) => r.v === v && r.i === i).tp);
      const theirs = v.nodes.filter((_, i) => nodeRefs.find((r) => r.v === v && r.i === i).tp);
      const ev = (ns) => ns.slice(0, MAX_EVIDENCE).map((n) => ({ selector: n.target.flat().join(' '), html: n.html.replace(/\s+/g, ' ').slice(0, 200) }));
      const base = {
        id: v.id, help: v.help, helpUrl: v.helpUrl, impact: v.impact,
        severity: severityFor(v.impact), personas: personasFor(v.id, v.tags), wcag: wcagFromTags(v.tags),
      };
      if (mine.length) {
        const elements = ev(mine);
        violations.push({ ...base, nodes: mine.length, elements, url: landed,
          example: `${elements[0].selector}: ${elements[0].html.slice(0, 160)}` });
      }
      if (theirs.length) thirdParty.push({ source: 'axe', ...base, title: v.help, url: landed, count: theirs.length, elements: ev(theirs) });
    }
    const needsReview = [];
    let needsReviewThirdParty = 0;
    for (const v of axe.incomplete) {
      const n = v.nodes.filter((_, i) => !incompleteRefs.find((r) => r.v === v && r.i === i).tp).length;
      needsReviewThirdParty += v.nodes.length - n;
      if (n) needsReview.push({ id: v.id, help: v.help, nodes: n });
    }

    const custom = await runCustomChecks(page, { site });
    for (const f of custom.thirdParty) thirdParty.push({ source: 'custom', ...f });
    const v = variants.get(entry.key);
    pages.push({
      url: landed, requestedUrl: landed === url ? undefined : url, title: await page.title(),
      queryVariantsCollapsed: v ? [...v.variants] : [],
      axe: { violations, needsReview, needsReviewThirdParty, passes: axe.passes.length },
      custom: custom.findings, thirdParty, meta: custom.meta,
    });
  } catch (e) {
    failures.push({ url, error: e.message });
    log(`  failed: ${url} (${e.message})`);
  } finally {
    await page.close();
  }
  if (delay) await sleep(delay);
}
await browser.close();

// refresh variant lists on pages now that the whole crawl is done
for (const p of pages) {
  const v = variants.get(pageKey(p.url, keyOpts));
  p.queryVariantsCollapsed = v ? [...v.variants] : [];
}
for (const p of pages) for (const v of p.axe.violations) v.title = v.help;
const { issues, thirdPartyIssues } = aggregate(pages);
const started = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const notScanned = queue.length;
const crawl = {
  mode: explicitUrls ? 'url-list' : 'crawl',
  maxPages: Number.isFinite(maxPages) ? maxPages : null,
  keepQuery: keyOpts.keepQuery,
  sitemap: sitemapInfo,
  stillQueuedWhenStopped: notScanned,
  skipped: Object.fromEntries(Object.entries(skipped).map(([k, s]) => [k, s.size])),
  otherSites: Object.fromEntries(Object.entries(otherSites).map(([k, s]) => [k, s.size])),
  failures,
};
await fs.mkdir(outDir, { recursive: true });
const serial = (x) => x.map((i) => ({ ...i, pages: [...i.pages] }));
await fs.writeFile(path.join(outDir, 'results.json'),
  JSON.stringify({ target, started, crawl, pages, issues: serial(issues), thirdPartyIssues: serial(thirdPartyIssues) }, null, 2));
await fs.writeFile(path.join(outDir, 'report.md'),
  renderReport({ target, started, pages, issues, thirdPartyIssues, crawl }));
log(`Done. ${pages.length} pages, ${issues.length} distinct issues (${thirdPartyIssues.length} more in third-party widgets). See ${outDir}/report.md`);
