// Hand-off to a developer: a block of text per problem that can be pasted into a ticket, and a CSV of every problem.
// Only what is already in the results goes in: titles, page addresses, selectors and HTML snippets. No page text beyond that.
import { plainFor } from '../engine/plain.mjs';

const METHOD = { rule: 'a fixed test', heuristic: 'a measurement that can be wrong, please check by eye', ai: 'an AI opinion, please check by eye', 'needs-person': 'needs a person to decide' };

export function ticketText(issue) {
  const p = plainFor(issue.key, issue.title);
  const pages = issue.pages instanceof Set ? [...issue.pages] : (issue.pages || []);
  const lines = [
    `Accessibility problem: ${p.title}`,
    `Severity: ${issue.severity || 'not stated'}. How it was found: ${METHOD[issue.method] || 'not stated'}.`,
    `Found on ${pages.length} page${pages.length === 1 ? '' : 's'}${issue.scope && issue.scope !== 'page' ? ` (${issue.scope}: probably one shared cause)` : ''}.`,
    '',
    p.what ? `What is wrong: ${p.what}` : `What is wrong: ${issue.title}`,
    `What to do: ${p.fix}`,
    '',
    'Where (examples):',
  ];
  for (const e of (issue.evidence || []).slice(0, 5)) {
    lines.push(`- Page: ${e.url}`, `  Selector: ${e.selector}`, `  HTML: ${e.html}`);
    if (e.note) lines.push(`  Note: ${e.note}`);
  }
  if (!(issue.evidence || []).length) lines.push('- (no element examples were recorded)');
  lines.push('', `How to check it is fixed: open the page above, check the same element, and run the check again. WCAG: ${(issue.wcag || []).join(', ') || 'not stated'}.`,
    `Reference: ${issue.key}${issue.helpUrl ? ' ' + issue.helpUrl : ''}`);
  return lines.join('\n');
}

const cell = (v) => {
  let s = String(v ?? '');
  // a leading = + - or @ can be run as a formula by a spreadsheet, so it is made harmless
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function issuesToCsv(issues) {
  const head = ['Problem', 'Severity', 'How found', 'Pages affected', 'Where it shows up', 'Example page', 'Example selector', 'Example HTML', 'What to do', 'WCAG', 'Reference'];
  const rows = issues.map((i) => {
    const p = plainFor(i.key, i.title);
    const e = (i.evidence || [])[0] || {};
    const pages = i.pages instanceof Set ? i.pages.size : (i.pages || []).length;
    return [p.title, i.severity, i.method, pages, i.scope, e.url, e.selector, e.html, p.fix, (i.wcag || []).join(' '), i.key];
  });
  // a byte order mark makes Excel read the file as UTF-8
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
