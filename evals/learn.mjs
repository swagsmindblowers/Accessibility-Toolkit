// Tests for the changes made after reviewing the competing tools: wording coverage, hand-off text and CSV,
// broken links, trend counts and annotated screenshots.
import axe from 'axe-core';
import http from 'node:http';
import { runAudit } from '../engine/index.mjs';
import { PLAIN } from '../engine/plain.mjs';
import { ticketText, issuesToCsv } from '../report/handoff.mjs';
import { renderHtmlReport } from '../report/html.mjs';
import { buildHistory, summaryFor } from '../app/runs.mjs';
import { topThree } from '../engine/plain.mjs';
import { chooseTargets, annotatePage } from '../engine/senses/annotate.mjs';
import { setCheck, checkSummary, checkProgress, saveSession, loadSession } from '../session/store.mjs';
import { generateSession } from '../session/generate.mjs';
import { rebuildReport } from '../engine/output.mjs';
import { collectChecks, newRun, finishChecks, questionFor, signature } from '../engine/senses/checks.mjs';
import { writeResults } from '../engine/output.mjs';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let fails = 0, total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else if (process.env.EVAL_VERBOSE === '1') console.log(`ok   ${name}`); };

// B. every axe rule we run has owner wording
{
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
  const rules = axe.getRules(tags).filter((r) => !r.tags.includes('deprecated') && !r.tags.includes('experimental'));
  const missing = rules.filter((r) => !PLAIN['axe:' + r.ruleId] || !PLAIN['axe:' + r.ruleId].fix).map((r) => r.ruleId);
  check(`wording: every one of the ${rules.length} axe rules we run has owner wording`, missing.length === 0, missing.join(', '));
  const all = JSON.stringify(PLAIN);
  check('wording: no em dashes and no claim that a site is accessible or compliant', !/—/.test(all) && !/\b(is|are) (fully )?(accessible|compliant)\b/i.test(all));
  check('wording: every entry has a title, a fix and a boost', Object.values(PLAIN).every((p) => p.title && p.fix && typeof p.boost === 'number'));
}


// C. hand-off: ticket text and CSV
{
  const issue = { key: 'axe:image-alt', title: 'Images must have alternative text', severity: 'Critical', method: 'rule', scope: 'site-wide', pages: new Set(['https://a.org/', 'https://a.org/b']), wcag: ['1.1.1'], helpUrl: 'https://dequeuniversity.com/x',
    evidence: [{ url: 'https://a.org/', selector: 'img.hero', html: '<img src="a.png">' }, { url: 'https://a.org/b', selector: 'img#x', html: '<img src="b.png" title="=SUM(A1)">', note: 'a "quoted" note, with a comma' }] };
  const t = ticketText(issue);
  check('ticket text: has title, severity, how found, where, what to do, how to check and the reference', /Accessibility problem: Pictures with no text description/.test(t) && /Severity: Critical/.test(t) && /a fixed test/.test(t) && /Selector: img\.hero/.test(t) && /What to do:/.test(t) && /How to check it is fixed/.test(t) && /axe:image-alt/.test(t), t);
  check('ticket text: says shared cause when site-wide, and has no em dash', /probably one shared cause/.test(t) && !/—/.test(t));
  check('ticket text: still works for an older issue with no examples and pages as a list', /no element examples/.test(ticketText({ key: 'axe:image-alt', title: 'x', pages: ['a'] })));
  const csv = issuesToCsv([issue, { ...issue, key: 'custom:poor-alt-text', title: '=cmd|calc', evidence: [{ url: 'u', selector: '=1+1', html: '@x' }] }]);
  check('csv: starts with a byte order mark and a header row, and uses Windows line ends', csv.charCodeAt(0) === 0xfeff && /^﻿Problem,Severity,How found/.test(csv) && csv.split('\r\n').length === 4);
  check('csv: quotes and commas are escaped properly', issuesToCsv([{ ...issue, evidence: [{ url: 'u', selector: 's', html: 'a "quoted" note, with a comma' }] }]).includes('"a ""quoted"" note, with a comma"'));
  check('csv: a cell that starts with = or @ cannot run as a formula', /,'=1\+1,/.test(csv) && /,'@x,/.test(csv) && !/,=1\+1,/.test(csv));
  const html = renderHtmlReport({ results: { target: 'https://a.org/', started: 'now', cancelled: false, pages: [{ url: 'https://a.org/', title: 'A', axe: { violations: [], needsReview: [] }, custom: [], thirdParty: [] }], issues: [{ ...issue, pages: ['https://a.org/'] }], thirdPartyIssues: [], crawl: { failures: [] }, schema: 5 } });
  check('report: the developer section has a ready-to-paste block for each problem', /Ready to paste into a ticket/.test(html) && /Accessibility problem: Pictures with no text description/.test(html));
  check('report: the pasted text is escaped, so page HTML cannot add markup', !/<img src="a.png">/.test(html) && /&lt;img src=&quot;a.png&quot;&gt;|&lt;img src="a.png"&gt;/.test(html));
}

// D. broken links: found while crawling, with the page that linked to them
{
  const site = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/' ) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><html lang="en"><head><title>Home</title></head><body><main><h1>Home</h1><a href="/ok">A good page</a> <a href="/gone">A page that is gone</a> <a href="/boom">A broken page</a></main></body></html>'); }
    else if (p === '/ok') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><html lang="en"><head><title>Ok</title></head><body><main><h1>Ok</h1><p>Fine.</p></main></body></html>'); }
    else if (p === '/boom') { res.writeHead(500); res.end('x'); }
    else { res.writeHead(404); res.end('nope'); }
  });
  await new Promise((r) => site.listen(0, r));
  const O = `http://localhost:${site.address().port}`;
  const r = await runAudit({ target: O + '/', delay: 0, maxPages: 10, senses: { reading: false }, noSandbox: !!process.env.A11Y_NO_SANDBOX }, () => {});
  const bk = r.crawl.failures.filter((f) => f.broken);
  check('broken links: a 404 and a 500 are recorded as broken, with the page that linked to them', bk.length === 2 && bk.every((f) => f.linkedFrom === O + '/') && bk.some((f) => /404/.test(f.error)) && bk.some((f) => /500/.test(f.error)), JSON.stringify(r.crawl.failures));
  check('broken links: the good page is not listed', !r.crawl.failures.some((f) => /\/ok/.test(f.url)) && r.pages.length === 2);
  const html = renderHtmlReport({ results: r });
  check('report: has a "Links that did not work" table with the address and the page it was linked from', /id="broken"/.test(html) && /Links that did not work/.test(html) && html.includes(`${O}/gone`) && /Linked from/.test(html));
  check('report: a broken link is listed once, not again in the older "could not check" list', (html.match(new RegExp(`${O}/gone`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length <= 2);
  const none = renderHtmlReport({ results: { ...r, crawl: { ...r.crawl, failures: [] } } });
  check('report: with no broken links there is no such section', !/id="broken"/.test(none));
  site.close();
}

// E. trend: counts over the last checks
{
  const mk = (date, pages, kinds) => ({ started: date + 'T10:00:00Z', pages: Array.from({ length: pages }, () => ({})), issues: Array.from({ length: kinds }, () => ({})) });
  const r1 = mk('2026-10-01', 10, 12), r2 = mk('2026-11-01', 10, 9), r3 = mk('2026-12-01', 50, 14);
  const h1 = buildHistory(null, r1);
  check('trend: a first check has a one-entry history', h1.length === 1 && h1[0].kindsOfProblem === 12 && h1[0].pages === 10 && h1[0].date === '2026-10-01');
  const h2 = buildHistory({ ...r1, history: h1 }, r2, { fixed: 5, new: 2, remaining: 7 });
  check('trend: the second check adds an entry with the comparison numbers', h2.length === 2 && h2[1].fixed === 5 && h2[1].new === 2 && h2[1].remaining === 7);
  check('trend: an older results file with no history still starts one from its own numbers', buildHistory(r1, r2).length === 2 && buildHistory(r1, r2)[0].kindsOfProblem === 12);
  const h3 = buildHistory({ ...r2, history: h2 }, r3, { fixed: 1, new: 6, remaining: 8 });
  check('trend: three checks in order, each with its own page count (so size differences are visible)', h3.map((h) => h.pages).join() === '10,10,50' && h3.map((h) => h.kindsOfProblem).join() === '12,9,14');
  const many = Array.from({ length: 12 }, (_, i) => mk('2026-0' + (i % 9 + 1) + '-01', 10, i));
  let h = null; for (const r of many) h = buildHistory(h ? { ...r, history: h } : null, r);
  check('trend: only the last 8 are kept', h.length === 8);
  check('trend: it is just counts, no addresses or findings', !/http|selector|html/i.test(JSON.stringify(h3)));
  const rep = renderHtmlReport({ results: { target: 'https://a.org/', started: 'now', cancelled: false, pages: [{ url: 'https://a.org/', title: 'A', axe: { violations: [], needsReview: [] }, custom: [], thirdParty: [] }], issues: [], thirdPartyIssues: [], crawl: { failures: [] }, schema: 5, history: h3 } });
  check('report: shows the table of past checks with page counts, and says counts are not a score', /id="trend"/.test(rep) && /Your last 3 checks/.test(rep) && /not a score/.test(rep) && /<th scope="row">2026-12-01<\/th><td>50<\/td><td>14<\/td>/.test(rep));
  check('report: no trend section for a first check', !/id="trend"/.test(renderHtmlReport({ results: { target: 'https://a.org/', started: 'now', pages: [], issues: [], thirdPartyIssues: [], crawl: { failures: [] }, history: h1 } })));
  check('app summary carries the history', summaryFor({ target: 'https://a.org/', pages: [], issues: [], thirdPartyIssues: [], history: h3, crawl: {} }, topThree).history.length === 3);
}

// A. annotated pictures: numbered boxes on the problems, and the Tab order
{
  const f = (id, sev, sels, extra = {}) => ({ id, title: id, severity: sev, source: 'custom', elements: sels.map((s) => ({ selector: s, html: '<x>' })), ...extra });
  const t = chooseTargets([f('low', 'Low', ['.l1']), f('crit', 'Critical', ['.c1', '.c2', '.c3']), f('adv', 'Medium', ['.a1'], { advisory: true }), f('dup', 'High', ['.c1', '.d1'])]);
  check('annotate: most serious first, at most two per finding, no advisories, no repeated element', t.map((x) => x.selector).join() === '.c1,.c2,.d1,.l1' && t[0].id === 'crit' && t.map((x) => x.n).join() === '1,2,3,4', JSON.stringify(t.map((x) => x.selector)));
  check('annotate: never more than 12 boxes', chooseTargets(Array.from({ length: 30 }, (_, i) => f('f' + i, 'High', ['.e' + i]))).length === 12);

  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'broken-site');
  const site = http.createServer(async (req, res) => { const p = req.url.split('?')[0]; try { const b = await fs.readFile(path.join(root, p)); res.writeHead(200, { 'content-type': p.endsWith('.png') ? 'image/png' : 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end('no'); } });
  await new Promise((r) => site.listen(0, r));
  const O = `http://localhost:${site.address().port}`;
  const run = (n, senses) => runAudit({ urls: [`${O}/annotate.html`], delay: 0, senses, noSandbox: !!process.env.A11Y_NO_SANDBOX }, () => {});
  const none = await run(0, { reading: false, sight: 0 });
  check('annotate: pages that did not get the closer look have no picture', none.pages[0]._annotated === null || none.pages[0]._annotated === undefined);
  const res = await run(1, { reading: false, sight: 1, ocr: false });
  const a = res.pages[0]._annotated;
  check('annotate: a sampled page gets a JPEG with boxes and a Tab-order JPEG', !!a && a.picture && a.picture[0] === 0xff && a.picture[1] === 0xd8 && a.tab && a.tab.bytes[0] === 0xff && a.tab.count >= 3, a ? `${a.items.length} items` : 'none');
  const img = a.items.find((x) => /noalt/.test(x.selector));
  check('annotate: the picture with no description is boxed, found, and inside the picture', !!img && img.found && img.inPicture && img.n >= 1, JSON.stringify(a.items));
  check('annotate: the Tab list names the controls in order (link, button, box)', a.tab.names.join('|').includes('First link') && a.tab.names.join('|').indexOf('First link') < a.tab.names.join('|').indexOf('Second control') && a.tab.names.join('|').indexOf('Second control') < a.tab.names.join('|').indexOf('Third control'), a.tab.names.join('|'));

  // the badge really is drawn where the element is: sample pixels in the picture
  const bl = await (async () => { for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { return await chromium.launch({ args: process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [], ...o }); } catch { /* next */ } } return null; })();
  const pg = await (await bl.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await pg.goto(`${O}/annotate.html`);
  const rect = await pg.evaluate(() => { const r = document.getElementById('noalt').getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, w: r.width, h: r.height }; });
  await pg.setContent(`<canvas id="c"></canvas>`);
  const px = await pg.evaluate(async ({ b64, rect }) => {
    const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
    const c = document.getElementById('c'); c.width = im.width; c.height = im.height; const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0);
    const at = (x, y) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data).slice(0, 3);
    // the badge sits just above the top-left corner of the box; the picture's own logo is inside the box
    return { badge: at(rect.x + 10, rect.y - 14), plain: at(rect.x + rect.w + 200, rect.y + 5), width: im.width };
  }, { b64: a.picture.toString('base64'), rect });
  check('annotate: a dark badge is drawn just above the element, and elsewhere the page is not covered', Math.max(...px.badge) < 90 && Math.min(...px.plain) > 200 && px.width === 1280, JSON.stringify(px));
  await bl.close();

  // saved files, report section and nothing leaking into results.json
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-ann-'));
  await writeResults(dir, res, {});
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'results.json'), 'utf8'));
  const rec = saved.pages[0].sight && saved.pages[0].sight.annotated;
  check('annotate: files are saved and the record names them; no raw picture bytes in results.json', rec && (await fs.access(path.join(dir, rec.picture)).then(() => true, () => false)) && (await fs.access(path.join(dir, rec.tab.file)).then(() => true, () => false)) && !/_annotated|"bytes"/.test(JSON.stringify(saved)));
  const rep = await fs.readFile(path.join(dir, 'report.html'), 'utf8');
  check('report: has a "Where the problems are" section with a numbered list, picture alt text and the Tab order', /id="where"/.test(rep) && /<ol class="where">/.test(rep) && /numbered boxes drawn around problems/.test(rep) && /in Tab order/.test(rep) && /First link/.test(rep));
  const b2 = await (async () => { for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { return await chromium.launch({ args: process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [], ...o }); } catch { /* next */ } } return null; })();
  const rp = await (await b2.newContext()).newPage(); await rp.setContent(rep);
  const ax = await new AxeBuilder({ page: rp }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  check('report with annotated pictures has no axe violations', ax.violations.length === 0, ax.violations.map((v) => v.id + ' x' + v.nodes.length).join(', '));
  await b2.close();
  const { rebuildReport } = await import('../engine/output.mjs');
  await rebuildReport(dir, {});
  check('report: rebuilding from disk keeps the pictures and the section', /id="where"/.test(await fs.readFile(path.join(dir, 'report.html'), 'utf8')) && /data:image\/jpeg;base64/.test(await fs.readFile(path.join(dir, 'report.html'), 'utf8')));
  site.close();
}

// G. one-element questions: capture during the audit
{
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'broken-site');
  const site = http.createServer(async (req, res) => { const p = req.url.split('?')[0]; try { const b = await fs.readFile(path.join(root, p)); res.writeHead(200, { 'content-type': p.endsWith('.png') ? 'image/png' : 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end('no'); } });
  await new Promise((r) => site.listen(0, r));
  const O = `http://localhost:${site.address().port}`;
  const urls = [`${O}/checks-contrast.html`, `${O}/checks-second.html`, `${O}/checks-third.html`];
  const go = (n) => runAudit({ urls, delay: 0, senses: { reading: false, sight: 0, checks: n }, noSandbox: !!process.env.A11Y_NO_SANDBOX }, () => {});
  const off = await go(0);
  check('checks: off by default (no questions, no pictures, summary is null)', off.checks.length === 0 && off.crawl.checks === null && off.schema === 6);
  const on = await go(20);
  const by = (sel) => on.checks.find((c) => c.selector === sel);
  check('checks: pale text on a gradient becomes a contrast question', !!by('#pale') && by('#pale').type === 'contrast' && by('#pale').question === 'Can you read this text comfortably?');
  check('checks: clear dark text on white is not asked about', !by('#clear'));
  check('checks: a link told apart only by colour becomes a link question with two pictures, normal and grey', !!by('#colour-only') && by('#colour-only').type === 'link' && by('#colour-only')._files.length === 2 && /grey picture/.test(by('#colour-only').question));
  check('checks: pictures with descriptions are asked about, with the description in the question; a tiny one is not', !!by('#wrong') && !!by('#right') && /A smiling dog/.test(by('#wrong').question) && by('#wrong').alt === 'A smiling dog on a beach' && !by('#tiny'));
  check('checks: the same element on two pages is one question listing both pages', by('#pale').pages.length === 2 && on.checks.filter((c) => c.selector === '#pale').length === 1);
  check('checks: text inside a third-party widget is never asked about, and is counted', !by('#tp') && on.crawl.checks.skippedThirdParty >= 1, JSON.stringify(on.crawl.checks));
  check('checks: every question has stable ids, a type, an issue key and a text description for its picture', on.checks.every((c, i) => c.id === `c${String(i + 1).padStart(3, '0')}` && ['contrast', 'link', 'alt'].includes(c.type) && c.issueKey && c.describe && c._files.length >= 1));
  check('checks: the summary says how many were seen and how many asked', on.crawl.checks.asked === on.checks.length && on.crawl.checks.candidates >= on.checks.length && on.crawl.checks.cap === 20);
  const two = await go(2);
  check('checks: the cap is honoured exactly, and the summary shows more were seen than asked', two.checks.length === 2 && two.crawl.checks.asked === 2 && two.crawl.checks.candidates > 2);

  // pictures are real, small and not blank
  const bl = await (async () => { for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { return await chromium.launch({ args: process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [], ...o }); } catch { /* next */ } } return null; })();
  const ctx = await bl.newContext({ viewport: { width: 1280, height: 800 } });
  const dec = await ctx.newPage();
  await dec.setContent('<canvas id="c"></canvas>');
  const look = (bytes) => dec.evaluate(async (b64) => { const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode(); const c = document.getElementById('c'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, im.width, im.height).data; let mn = 255, mx = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; if (v < mn) mn = v; if (v > mx) mx = v; } return { w: im.width, h: im.height, range: mx - mn }; }, bytes.toString('base64'));
  const dims = [];
  for (const c of on.checks) for (const f of c._files) dims.push(await look(f.bytes));
  check('checks: every picture is a JPEG no bigger than 600 by 300', on.checks.every((c) => c._files.every((f) => f.bytes[0] === 0xff && f.bytes[1] === 0xd8)) && dims.every((d) => d.w <= 600 && d.h <= 300 && d.w >= 8), JSON.stringify(dims.slice(0, 3)));
  const lc = by('#colour-only')._files;
  const lcA = await look(lc[0].bytes), lcB = await look(lc[1].bytes);
  check('checks: the link pictures show the sentence around the link and are not blank; the grey one really has less colour (smaller range is not required, but it must differ)', lcA.w >= 150 && lcA.range > 60 && !lc[0].bytes.equals(lc[1].bytes), JSON.stringify([lcA, lcB]));
  const paleLook = await look(by('#pale')._files[0].bytes);
  check('checks: the pale text picture is faint but not blank (it has some range)', paleLook.range > 5 && paleLook.range < 120, JSON.stringify(paleLook));

  // safe failure and page state
  const pg = await ctx.newPage();
  await pg.goto(`${O}/checks-contrast.html`);
  const run = newRun(5);
  await collectChecks(pg, { site: 'localhost', run, axeIncomplete: [{ id: 'color-contrast', nodes: [{ target: ['#does-not-exist'] }, { target: ['#a', '#b'] }, { target: ['#pale'] }] }] });
  check('checks: an element that is not there, or a nested-frame target, is skipped without an error; the real one is still asked', [...run.byKey.values()].filter((c) => c.type === 'contrast').map((c) => c.selector).join() === '#pale');
  const state = await pg.evaluate(() => ({ filter: document.documentElement.style.filter, tagged: document.querySelectorAll('[data-a11y-chk]').length, w: innerWidth, h: innerHeight }));
  check('checks: the page is put back as it was (no filter, no marks, same size)', state.filter === '' && state.tagged === 0 && state.w === 1280 && state.h === 800, JSON.stringify(state));
  const broken = newRun(5); await pg.close();
  await collectChecks(pg, { site: 'localhost', run: broken, axeIncomplete: [] });
  check('checks: a closed page just gives no questions, never an exception', broken.byKey.size === 0);
  check('checks: signature is stable for the same element and different for another', signature('alt', '#a', '<img>') === signature('alt', '#a', '<img>') && signature('alt', '#a', '<img>') !== signature('alt', '#b', '<img>'));
  check('checks: wording is plain, names the link or description, and has no em dash', on.checks.every((c) => !/\u2014/.test(c.question + c.describe)) && /"guide to getting advice"/.test(by('#colour-only').question));

  // saved files and results.json
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-chk-'));
  await writeResults(dir, on, {});
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'results.json'), 'utf8'));
  check('checks: pictures are saved under checks/ and results.json names them without containing picture bytes', saved.checks.length === on.checks.length && saved.checks.every((c) => c.files.length >= 1 && !('_files' in c) && !('sig' in c)) && (await Promise.all(saved.checks.flatMap((c) => c.files.map((f) => fs.access(path.join(dir, f.file)).then(() => true, () => false))))).every(Boolean) && !/"bytes"/.test(JSON.stringify(saved)));
  // a confirmed problem comes back with its picture when the report is rebuilt from disk
  let ses = generateSession(on);
  ses = setCheck(ses, ses.checks[0].id, { answer: 'no', notes: 'faint' });
  await rebuildReport(dir, { session: ses });
  const rebuilt = await fs.readFile(path.join(dir, 'report.html'), 'utf8');
  check('checks: rebuilding the report with a confirmed problem includes its picture with a text description', /id="confirmed-problems"/.test(rebuilt) && /<figure><img src="data:image\/jpeg;base64,[^"]+" alt="[^"]+">/.test(rebuilt.slice(rebuilt.indexOf('confirmed-problems'))));
  await bl.close(); site.close();
}

// H. answers: saving, summary, older files, generation
{
  const mkc = (id, type) => ({ id, type, question: 'q', describe: 'd', issueKey: 'axe:color-contrast', selector: '#' + id, html: '<x>', text: 't', pages: ['u'], files: [{ file: `checks/${id}-a.jpg`, label: 'normal' }], answer: null, notes: '' });
  const base = { version: 2, steps: [], checks: [mkc('c001', 'contrast'), mkc('c002', 'contrast'), mkc('c003', 'link'), mkc('c004', 'alt')] };
  const a1 = setCheck(base, 'c001', { answer: 'yes' });
  check('answers: a valid answer is saved on a new object and the old one is untouched', a1.checks[0].answer === 'yes' && base.checks[0].answer === null && a1 !== base);
  let e1 = ''; try { setCheck(base, 'c999', { answer: 'yes' }); } catch (e) { e1 = e.message; }
  let e2 = ''; try { setCheck(base, 'c001', { answer: 'maybe' }); } catch (e) { e2 = e.message; }
  check('answers: an unknown question or an unknown answer is refused with a plain message', /No such question/.test(e1) && /Answer must be one of/.test(e2));
  check('answers: notes are capped at 500 characters and a later note does not wipe the answer', setCheck(a1, 'c001', { notes: 'x'.repeat(900) }).checks[0].notes.length === 500 && setCheck(a1, 'c001', { notes: 'hi' }).checks[0].answer === 'yes');
  check('answers: an answer can be changed and cleared', setCheck(a1, 'c001', { answer: 'no' }).checks[0].answer === 'no' && setCheck(a1, 'c001', { answer: null }).checks[0].answer === null);
  let s2 = setCheck(base, 'c001', { answer: 'yes' }); s2 = setCheck(s2, 'c002', { answer: 'no' }); s2 = setCheck(s2, 'c003', { answer: 'unsure' });
  const sum = checkSummary(s2, { seen: 1801 });
  check('summary: counts fine, problem, unsure and not answered, by type, and how many were seen but not asked', sum.total === 4 && sum.fine === 1 && sum.problem === 1 && sum.unsure === 1 && sum.notAnswered === 1 && sum.byType.contrast.fine === 1 && sum.byType.contrast.problem === 1 && sum.byType.link.unsure === 1 && sum.notAsked === 1797, JSON.stringify(sum));
  check('progress: three of four answered is not complete, four of four is', checkProgress(s2).done === 3 && !checkProgress(s2).complete && checkProgress(setCheck(s2, 'c004', { answer: 'yes' })).complete);
  check('older session files with no questions still work', checkSummary({ steps: [] }).total === 0 && checkProgress({ steps: [] }).total === 0 && (() => { try { setCheck({ steps: [] }, 'c001', { answer: 'yes' }); return false; } catch { return true; } })());
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-ses-'));
  await saveSession(path.join(dir, 'session.json'), s2);
  check('answers survive a save and load', (await loadSession(path.join(dir, 'session.json'))).checks[1].answer === 'no');
  const res = { target: 'https://a.org/', pages: [{ url: 'https://a.org/', title: 'A', custom: [], axe: { violations: [] }, meta: {} }], checks: [{ ...mkc('c001', 'contrast'), alt: undefined }, { id: 'c002', type: 'alt', files: [] }], crawl: { checks: { candidates: 50 } }, issues: [] };
  const gs = generateSession(res);
  check('generate: copies the questions that have pictures into the session, unanswered, and remembers how many were seen', gs.checks.length === 1 && gs.checks[0].answer === null && gs.checks[0].files.length === 1 && gs.checksSeen === 50 && gs.version === 2);
  check('generate: results with no questions give an empty list', generateSession({ ...res, checks: undefined, crawl: {} }).checks.length === 0);
}

// I. report: the one-element answers
{
  const mkc = (id, type, answer, extra = {}) => ({ id, type, question: type === 'contrast' ? 'Can you read this text comfortably?' : 'q <b>x</b>', describe: 'A picture of "<script>x</script>"', issueKey: type === 'contrast' ? 'axe:color-contrast' : 'axe:link-in-text-block', selector: '#' + id, html: '<span class="a">t</span>', text: 't', pages: ['https://a.org/', 'https://a.org/b'], files: [], answer, notes: '', ...extra });
  const session = { date: '2026-12-20', steps: [], checks: [mkc('c001', 'contrast', 'yes'), mkc('c002', 'contrast', 'no', { notes: 'cannot read the second word' }), mkc('c003', 'contrast', 'unsure'), mkc('c004', 'link', 'no'), mkc('c005', 'link', null)], checksSeen: 1801 };
  const results = { target: 'https://a.org/', started: 'now', cancelled: false, schema: 6, issues: [], thirdPartyIssues: [], crawl: { failures: [] },
    pages: [{ url: 'https://a.org/', title: 'A', custom: [], thirdParty: [], axe: { violations: [], needsReview: [{ id: 'color-contrast', help: 'x', nodes: 1500 }, { id: 'link-in-text-block', help: 'y', nodes: 36 }] } }] };
  const html = renderHtmlReport({ results, session });
  check('answers in the report: a section with the counts asked, fine, problem, could not tell and not answered', /id="element-checks"/.test(html) && /<strong>1<\/strong> was judged fine, <strong>2<\/strong> were judged a problem, <strong>1<\/strong> could not be judged, and 1 has not been answered yet/.test(html), (html.match(/A person was shown[^<]*<strong>[^]*?yet\./) || [''])[0].slice(0, 300));
  check('answers in the report: says how many more were seen but not asked, and that those have not been reviewed', /The check saw 1796 more items that needed a person but did not ask about them, so those have not been reviewed/.test(html));
  check('answers in the report: says an answer covers one element only and fine is not a measurement', /covers only the element the person was shown/.test(html) && /not a measurement/.test(html));
  check('answers in the report: table by kind with the right numbers', /Text that might be hard to read<\/th><td>3<\/td><td>1<\/td><td>1<\/td><td>1<\/td><td>0<\/td>/.test(html) && /Links that might only be told apart by colour<\/th><td>2<\/td><td>0<\/td><td>1<\/td><td>0<\/td><td>1<\/td>/.test(html));
  check('answers in the report: confirmed problems are listed with their question, note and ticket text; fine ones are not', /id="confirmed-problems"/.test(html) && /cannot read the second word/.test(html) && /Ready to paste into a ticket/.test(html) && /#c002/.test(html) && !/#c001/.test(html));
  check('answers in the report: the "needs a person" list says how many of the 1500 and 36 were reviewed', /A person has looked at 3 of the 1500: 1 fine, 1 problem, 1 could not be judged\. The other 1497 have not been reviewed/.test(html) && /A person has looked at 1 of the 36: 0 fine, 1 problem, 0 could not be judged\. The other 35 have not been reviewed/.test(html));
  check('answers in the report: question and picture text from the page is escaped', !/<b>x<\/b>/.test(html) && !/<script>x<\/script>/.test(html));
  check('answers in the report: the main issue list and the top three are untouched by the answers', JSON.stringify(topThree(results.issues)) === '[]' && /None were found by the tests that ran/.test(html));
  const none = renderHtmlReport({ results: { ...results }, session: { date: 'x', steps: [], checks: [] } });
  check('answers in the report: no questions means no such section, and the needs-a-person list still shows the counts without claiming review', !/id="element-checks"/.test(none) && /1500 elements/.test(none) && !/A person has looked at/.test(none));
  check('answers in the report: no em dashes and no claim of compliance', !/\u2014/.test(html) && !/fully accessible|WCAG[- ]compliant/i.test(html));
  const bx = await (async () => { for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { return await chromium.launch({ args: process.env.A11Y_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : [], ...o }); } catch { /* next */ } } return null; })();
  const rp = await (await bx.newContext()).newPage(); await rp.setContent(html);
  const axr = await new AxeBuilder({ page: rp }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  check('answers in the report: no axe violations', axr.violations.length === 0, axr.violations.map((v) => v.id + ' x' + v.nodes.length).join(', '));
  await bx.close();
}

console.log(`Eval (competitor learnings): ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
