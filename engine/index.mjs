// The audit engine. No console output, no process.argv, no process.exit: everything goes through `config`,
// `onEvent` and the return value, so the command line, the desktop app and a hosted service can all drive it.
//
// config: {
//   target: 'https://example.org'        start address (crawl mode), or
//   urls: ['https://...', ...]           explicit list (no crawling),
//   maxPages = 12, delay = 500 (ms), sitemap = false, keepQuery = false, debug = false,
//   senses = { reading: true, sight: 0, hearing: 0, media: 3 }   hearing = how many pages get the deep listening pass, media = how many files to transcribe in all,
//   senses = { reading: true, sight: 0 }   sight = how many pages get the visual renders (zoom, colours, and so on),
//   screenshots = false (keep a small JPEG of each page in memory as page._shot),
//   chromePath, noSandbox, signal (AbortSignal to cancel)
// }
// onEvent({ type }): 'log' | 'debug' | 'page-start' | 'page-done' | 'page-failed'
// returns { target, started, cancelled, crawl, pages, issues, thirdPartyIssues }
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { runCustomChecks } from '../scanners/checks.mjs';
import { personasFor, severityFor, wcagFromTags } from '../scanners/triage.mjs';
import { aggregate } from '../scanners/report.mjs';
import { enrichPages, SCHEMA_VERSION } from './enrich.mjs';
import { collectCmsSignals, cmsFromSignals } from './plain.mjs';
import { runSenses } from './senses/index.mjs';
import { createOcr } from './senses/ocr.mjs';
import { playHook, refineCaptionFindings } from './senses/hearing.mjs';
import { createAsr } from './senses/asr.mjs';
import { createAiRunner } from './ai/run.mjs';
import { annotatePage } from './senses/annotate.mjs';
import { collectChecks, newRun, finishChecks } from './senses/checks.mjs';
import { readFileSync } from 'node:fs';

export const TOOL_VERSION = (() => { try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version; } catch { return 'unknown'; } })();
import { captureFlash, flashFindings } from './senses/flashcapture.mjs';
import { inPageArgs } from '../scanners/evidence.mjs';
import {
  classifyLink, pageKey, parentSections, parseRobots, parseSitemap, roundRobinBySection, sameSite, sectionOf, siteKey,
} from '../scanners/crawl.mjs';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const MAX_EVIDENCE = 5;

export async function runAudit(config, onEvent = () => {}) {
  const explicitUrls = config.urls && config.urls.length ? config.urls : null;
  const target = explicitUrls ? explicitUrls[0] : config.target;
  if (!target || !/^https?:\/\//.test(target)) throw new Error('A web address starting with http:// or https:// is needed.');
  const debug = !!config.debug;
  const keepQuery = !!config.keepQuery;
  const useSitemap = !!config.sitemap;
  const delay = config.delay ?? 500;
  // With an explicit URL list every listed page is scanned unless maxPages is given. When crawling, the default is 12.
  const maxPages = config.maxPages ?? (explicitUrls ? Infinity : 12);
  const signal = config.signal;
  const siteUrl = target;
  const started = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const t0 = Date.now();

  const sandboxOff = config.noSandbox ?? !!process.env.A11Y_NO_SANDBOX;
  const launchArgs = sandboxOff ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
  const chromePath = config.chromePath || process.env.A11Y_CHROME_PATH;
  // Try, in order: an explicit path, an installed Chrome, then the Chromium that ships with Playwright.
  const attempts = chromePath
    ? [{ executablePath: chromePath }]
    : [{ channel: 'chrome' }, { channel: 'msedge' }, {}];   // Edge is on every supported Windows 10 and 11
  let browser = null;
  let launchError = null;
  for (const a of attempts) {
    try { browser = await chromium.launch({ args: launchArgs, ...a }); break; } catch (e) { launchError = e; }
  }
  if (!browser) {
    const err = new Error('Could not start a browser. Install Google Chrome or Microsoft Edge and try again.\n' + (launchError && launchError.message));
    err.code = 'NO_BROWSER';
    throw err;
  }
  let ocrToClose = null;
  let asrToClose = null;
  try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (compatible; a11y-toolkit audit; +accessibility review)',
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Records any attempt by a page to start audio or video by itself, before the page's own scripts run.
    await context.addInitScript(playHook);
    // Listening to media (offline speech recognition). Only used on the pages chosen for the deep pass. If it cannot start, carry on without it.
    let asr = null;
    let asrState = 'off';
    const mediaLimit = config.senses?.media ?? 3;
    if ((config.senses?.hearing ?? 0) > 0 && config.senses?.asr !== false) {
      try { asr = await createAsr({ model: config.senses?.asrModel, root: config._asrRoot, workerFile: config._asrWorker, startTimeout: config._asrStartTimeout ?? 90000, mediaLimit }); asrToClose = asr; asrState = 'on'; }
      catch (e) { asrState = 'unavailable'; onEvent({ type: 'log', message: `  speech checking is not available (${e.message})` }); }
    }
    // Reading words inside pictures (offline OCR). Only used on photographed pages. If it cannot start, carry on without it.
    let ocr = null;
    let ocrState = 'off';
    if ((config.senses?.sight ?? 0) > 0 && config.senses?.ocr !== false) {
      try { ocr = await createOcr({ coreDir: config._ocrCoreDir }); ocrToClose = ocr; ocrState = 'on'; } catch (e) { ocrState = 'unavailable'; onEvent({ type: 'log', message: `  picture text reading is not available (${e.message})` }); }
    }
    // Optional AI judging. Off unless the owner switched it on AND agreed to what is sent; the runner enforces both.
    // questions for a person, one element at a time (off unless senses.checks is a number above 0)
    const checksRun = (config.senses?.checks ?? 0) > 0 ? newRun(config.senses.checks) : null;
    const aiRunner = createAiRunner(config.ai, { fetch: config._aiFetch });
    if (config.ai && config.ai.enabled && !aiRunner.enabled) onEvent({ type: 'log', message: '  AI checking is not available (no consent was given)' });
  const log = (m) => onEvent({ type: 'log', message: m });
  const dbg = (m) => { if (debug) onEvent({ type: 'debug', message: m }); };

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

  function enqueue(url, where = 'link', from = null) {
    const key = pageKey(url, keyOpts);
    const entry = { url, key, src: where, from };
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

  // One shared gate for every navigation: page loads never START closer together than `delay`, however many
  // pages are being scanned at once. That keeps the load on the site polite when concurrency is above 1.
  let nextSlot = 0;
  const gate = async () => {
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + delay;
    if (at > now) await sleep(at - now);
  };
  let sightGiven = 0;
  let hearingGiven = 0;
  let startedCount = 0;
  let seq = 0;
  const scanOne = async (entry) => {
    pending.delete(entry.key);
    const url = entry.url;
    const page = await context.newPage();
    try {
      await gate();
      const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 })
        .catch(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
      if (!resp || resp.status() >= 400) throw new Error(`HTTP ${resp ? resp.status() : 'none'}`);
      // Always work from where the browser actually landed (a www address may redirect to non-www, or the reverse)
      const landed = page.url();
      dbg(`requested ${url} -> landed on ${landed}`);
      if (!explicitUrls && !sameSite(landed, siteUrl)) throw new Error(`redirected to another site (${new URL(landed).origin}), not scanned`);
      const landedKey = pageKey(landed, keyOpts);
      if (scannedKeys.has(landedKey)) { dbg(`redirected to a page already scanned: ${landed}`); return; }
      scannedKeys.add(landedKey);
      { const sec = sectionOf(landed, parentSections([...seen.values()])); sectionCounts.set(sec, (sectionCounts.get(sec) || 0) + 1); }
      if (!seen.has(landedKey)) seen.set(landedKey, landed);
      onEvent({ type: 'page-start', index: ++startedCount, max: Number.isFinite(maxPages) ? maxPages : null, url: landed });

      // discover links first, before checks change page state
      if (!explicitUrls) {
        const links = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
        const ctx = { siteUrl, seen, keepQuery: keyOpts.keepQuery, isDisallowed: robots.isDisallowed };
        for (const h of links) {
          const c = classifyLink(h, landed, ctx);
          if (c.reason === 'queue') { enqueue(c.href, 'link', landed); continue; }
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
      // Flashing is watched first, before anything resizes the window or photographs the page (those would look like flashes).
      const deepHearing = hearingGiven < (config.senses?.hearing ?? 0);
      if (deepHearing) hearingGiven++;
      const flash = deepHearing && config.senses?.flash !== false ? await captureFlash(page, { seconds: config.senses?.flashSeconds ?? 3 }) : null;
      // A small picture of the page as the checker saw it, taken before any check changes the page.
      // The bytes stay in memory on the page record (`_shot`); engine/output.mjs writes them to disk.
      let shot = null;
      if (config.screenshots) shot = await page.screenshot({ type: 'jpeg', quality: 60 }).catch(() => null);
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
      // The first N pages scanned get the heavy visual pass. Pages are picked section by section, so they span the site.
      const sight = sightGiven < (config.senses?.sight ?? 0);
      if (sight) sightGiven++;
      const sensed = await runSenses(page, { config, site, sight, axeIncomplete: axe.incomplete, ocr, deepHearing, asr, gate, aiRunner });
      // listening can sharpen the cheap "no captions" finding (what is said, or nothing to caption)
      if (sensed.hearing && sensed.hearing.analysed) refineCaptionFindings(custom.findings, sensed.hearing.analysed);
      if (flash) {
        custom.findings.push(...flashFindings(flash, page.url()));
        if (sensed.hearing && !sensed.hearing.error) sensed.hearing.flash = flash; else sensed.hearing = { ...(sensed.hearing || {}), flash };
        sensed.timing.flash = flash.tookMs;
      }
      // contrast the sight pass could measure is no longer "needs a person"
      if (sensed.contrast && sensed.contrast.decidedFirstParty) {
        const e = needsReview.find((n) => n.id === 'color-contrast');
        if (e) { e.nodes = Math.max(0, e.nodes - sensed.contrast.decidedFirstParty); }
        const keep = needsReview.filter((n) => n.nodes > 0);
        needsReview.length = 0; needsReview.push(...keep);
      }
      for (const f of sensed.findings) custom.findings.push(f);
      for (const f of sensed.thirdParty) thirdParty.push(f);
      for (const f of custom.thirdParty) thirdParty.push({ source: 'custom', ...f });
      // pictures that show where the problems are (sampled pages only; a failure just means no picture)
      const annotated = sight && config.senses?.annotate !== false ? await Promise.race([annotatePage(page, [...violations, ...custom.findings, ...sensed.findings]), sleep(20000).then(() => null)]).catch(() => null) : null;
      if (checksRun) await Promise.race([collectChecks(page, { site, run: checksRun, axeIncomplete: axe.incomplete, decidedContrast: sensed.decidedContrast || [], findings: [...violations, ...custom.findings, ...sensed.findings] }), sleep(25000)]).catch(() => {});
      const v = variants.get(entry.key);
      pages.push({
        _seq: entry.seq, _shot: shot, url: landed, requestedUrl: landed === url ? undefined : url, title: await page.title(),
        queryVariantsCollapsed: v ? [...v.variants] : [],
        axe: { violations, needsReview, needsReviewThirdParty, passes: axe.passes.length },
        custom: custom.findings, thirdParty,
        meta: { ...custom.meta, cms: cmsFromSignals(await page.evaluate(collectCmsSignals)), ...(sensed.contrast ? { contrast: sensed.contrast } : {}), ...(sensed.ocr ? { ocr: sensed.ocr } : {}) },
        reading: sensed.reading, hearing: sensed.hearing, ai: sensed.ai || null, timing: sensed.timing, _renders: sensed.renders, _drafts: sensed.drafts, _annotated: annotated,
      });
      onEvent({ type: 'page-done', index: pages.length, url: landed });
    } catch (e) {
      failures.push({ url, error: e.message, ...(entry.from ? { linkedFrom: entry.from } : {}), ...(/^HTTP (4|5)\d\d/.test(e.message) ? { broken: true } : {}) });
      onEvent({ type: 'page-failed', url, error: e.message });
    } finally {
      // After a network failure (connection refused, DNS error) Chrome can take a very long time to close the tab.
      // Never wait for it: the browser is closed at the end of the audit, which cleans up anything left behind.
      await Promise.race([page.close().catch(() => {}), sleep(3000)]);
    }
    if (delay) await sleep(delay);
  };

  // A small pool of workers. A slot is reserved while a page is in flight, so maxPages is never exceeded.
  let inflight = 0;
  const worker = async () => {
    while (!(signal && signal.aborted)) {
      if (pages.length + inflight >= maxPages) return;
      if (!queue.length) {
        if (inflight === 0) return;          // nothing queued and nobody can add more links
        await sleep(100);
        continue;
      }
      const entry = pickNext();
      entry.seq = seq++;
      inflight++;
      try { await scanOne(entry); } finally { inflight--; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(config.concurrency ?? 1, 4)) }, worker));
  pages.sort((a, b) => a._seq - b._seq);       // report pages in the order they were picked, not the order they finished
  for (const p of pages) delete p._seq;

  // refresh variant lists on pages now that the whole crawl is done
  for (const p of pages) {
    const v = variants.get(pageKey(p.url, keyOpts));
    p.queryVariantsCollapsed = v ? [...v.variants] : [];
  }
  for (const p of pages) for (const v of p.axe.violations) v.title = v.help;
  enrichPages(pages);
    const { issues, thirdPartyIssues } = aggregate(pages);
  const notScanned = queue.length;
  const { checks, summary: checksSummary } = finishChecks(checksRun);
  const crawl = {
    mode: explicitUrls ? 'url-list' : 'crawl',
    maxPages: Number.isFinite(maxPages) ? maxPages : null,
    keepQuery: keyOpts.keepQuery,
    sitemap: sitemapInfo,
    stillQueuedWhenStopped: notScanned,
    skipped: Object.fromEntries(Object.entries(skipped).map(([k, s]) => [k, s.size])),
    otherSites: Object.fromEntries(Object.entries(otherSites).map(([k, s]) => [k, s.size])),
    failures,
    // how long the audit took, so estimates can come from measurements
    elapsedSeconds: Math.round((Date.now() - t0) / 1000), secondsPerPage: pages.length ? +(((Date.now() - t0) / 1000) / pages.length).toFixed(1) : null,
    // what the optional AI check did: nothing is recorded about page content, only counts, cost and why it stopped
    ai: aiRunner.summary(),
    checks: checksSummary,
    // which senses ran: reading always; sight on this many pages; picture text reading on, off, or unavailable on this machine
    senses: { reading: config.senses?.reading !== false, sight: config.senses?.sight ?? 0, ocr: ocrState, picturesRead: ocr ? 40 - ocr.budget.left : 0,
      hearing: config.senses?.hearing ?? 0, asr: asrState, asrModel: asr ? asr.model : null, mediaListenedTo: asr ? mediaLimit - asr.budget.left : 0 },
  };

  // the platform most pages point to (null if none could be recognised)
  const cmsCounts = {};
  for (const p of pages) if (p.meta.cms) cmsCounts[p.meta.cms] = (cmsCounts[p.meta.cms] || 0) + 1;
  const cms = Object.entries(cmsCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { schema: SCHEMA_VERSION, toolVersion: TOOL_VERSION, cms, target, started, cancelled: !!(signal && signal.aborted), crawl, pages, issues, thirdPartyIssues, checks };
  } finally {
    if (ocrToClose) await ocrToClose.terminate().catch(() => {});
    if (asrToClose) await asrToClose.terminate().catch(() => {});
    await browser.close();
  }

}
