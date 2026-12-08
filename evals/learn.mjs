// Tests for the changes made after reviewing the competing tools: wording coverage, hand-off text and CSV,
// broken links, trend counts and annotated screenshots.
import axe from 'axe-core';
import { PLAIN } from '../engine/plain.mjs';
import { ticketText, issuesToCsv } from '../report/handoff.mjs';
import { renderHtmlReport } from '../report/html.mjs';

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

console.log(`Eval (competitor learnings): ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
