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

console.log(`Eval (competitor learnings): ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
