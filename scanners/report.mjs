import { SEVERITY_ORDER } from './triage.mjs';
import { scopeFor } from '../engine/enrich.mjs';

const rank = (s) => SEVERITY_ORDER.indexOf(s);

// Shown in every report, in every format. Do not shorten or remove.
export const CANNOT_TELL = [
  'Whether alt text, link text and headings are meaningful, or only present.',
  'How the site sounds in a screen reader (NVDA, JAWS, VoiceOver, TalkBack).',
  'Whether video and audio have accurate captions or transcripts. Where this check listened to a recording, the comparison with its captions is an estimate by a speech recogniser, not proof.',
  'Anything inside embedded players such as YouTube and Vimeo. They are never downloaded or listened to, so their captions and sound need checking by a person.',
  'Whether a video needs audio description, and whether a description is good.',
  'Whether the fastest flashing was missed. The check looks at the page about 15 times a second, for a few seconds, and is an approximation of the rule, not a medical or broadcast test.',
  'Whether anything the optional AI check said is right. AI findings are opinions from a model that can be wrong in both directions, and the absence of an AI finding is not a sign that something is fine.',
  'Whether the single elements a person was asked about are typical. An answer covers only the element shown in the picture, and "fine" is a judgement from a picture, not a measurement.',
  'Whether the content is understandable to people with learning disabilities, dyslexia or limited English. The reading-level check is a rough number, not a plain-language review.',
  'Anything behind a login, or states that need specific input (error messages, modals, multi-step forms) unless a journey was scripted for them.',
  'Whether PDFs and other documents are accessible.',
  'Pages that were not scanned. Only the pages listed above were tested.',
  'Problems inside third-party widgets such as embedded maps, which are listed apart from the main issues but still affect real visitors.',
];

const MAX_EVIDENCE = 5;

function addEvidence(issue, url, elements) {
  for (const el of elements || []) {
    if (issue.evidence.length >= MAX_EVIDENCE) return;
    issue.evidence.push({ url, selector: el.selector, html: el.html, ...(el.note ? { note: el.note } : {}) });
  }
}

// Returns { issues, thirdPartyIssues }. Third-party findings (maps, embeds) never mix into `issues`.
export function aggregate(pages) {
  const issues = new Map();
  const third = new Map();
  const put = (map, k, make, count, url, elements) => {
    if (!map.has(k)) map.set(k, { ...make(), nodes: 0, pages: new Set(), evidence: [] });
    const i = map.get(k);
    i.nodes += count;
    i.pages.add(url);
    addEvidence(i, url, elements);
  };
  for (const p of pages) {
    for (const v of p.axe.violations) {
      put(issues, 'axe:' + v.id, () => ({ key: 'axe:' + v.id, source: 'axe', id: v.id, title: v.help, severity: v.severity,
        personas: v.personas, wcag: v.wcag, helpUrl: v.helpUrl, example: v.example, advisory: false }),
      v.nodes, p.url, v.elements);
    }
    for (const f of p.custom) {
      put(issues, 'custom:' + f.id, () => ({ key: 'custom:' + f.id, source: 'custom', id: f.id, title: f.title,
        severity: f.severity, personas: f.personas, wcag: f.wcag, example: f.detail, advisory: !!f.advisory }),
      f.count ?? 1, p.url, f.elements);
    }
    for (const f of p.thirdParty || []) {
      const k = f.source + ':' + f.id;
      put(third, k, () => ({ key: k, source: f.source, id: f.id, title: f.title, severity: f.severity,
        personas: f.personas, wcag: f.wcag, helpUrl: f.helpUrl, advisory: !!f.advisory }),
      f.count ?? 1, p.url, f.elements);
    }
  }
  for (const m of [issues, third]) {
    for (const i of m.values()) {
      const f = pages.flatMap((p) => [...p.custom, ...(p.thirdParty || []), ...p.axe.violations]).find((x) => (x.source || (i.source)) === i.source && x.id === i.id);
      i.method = f ? f.method : undefined;
      i.confidence = f ? f.confidence : undefined;
      i.scope = scopeFor(i.pages.size, pages.length);
      i.pageShare = pages.length ? +(i.pages.size / pages.length).toFixed(2) : 0;
    }
  }
  const sort = (m) => [...m.values()].sort(
    (a, b) => rank(a.severity) - rank(b.severity) || b.pages.size - a.pages.size || b.nodes - a.nodes);
  return { issues: sort(issues), thirdPartyIssues: sort(third) };
}

const METHOD_TEXT = {
  rule: 'a fixed test (high trust)',
  heuristic: 'a measurement that can be wrong, so please confirm by eye (medium trust)',
  ai: 'judged by an AI model, so please confirm (medium trust)',
  'needs-person': 'only a person can decide this (low trust, advisory)',
};
const SCOPE_TEXT = {
  'site-wide': 'on most pages, so it is probably ONE shared cause such as the header, footer or stylesheet. Fixing it once may clear it everywhere',
  repeated: 'on several pages, probably one template or component',
  page: 'on one or two pages',
};

const oneLine = (t, n) => String(t).replace(/\s+/g, ' ').trim().slice(0, n);

function readingCell(m) {
  const r = m && m.readability;
  if (!r) return 'n/a';
  if (r.scored) return `grade ${r.grade}, ease ${r.ease} (${r.words} words)`;
  return r.reason === 'list-like' ? `not scored (${r.words} words, but mostly a list)` : `not scored (${r.words} words, needs 300)`;
}

export function renderReport({ target, started, pages, issues, thirdPartyIssues = [], crawl = {} }) {
  const L = [];
  const skipped = (crawl.failures || []).length;
  const bySev = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0]));
  for (const i of issues) bySev[i.severity]++;
  const personas = {};
  for (const i of issues) if (!i.advisory) for (const p of i.personas) personas[p] = (personas[p] || 0) + 1;

  L.push(`# Accessibility audit: ${target}`, '');
  L.push(`Run: ${started}. Pages scanned: ${pages.length}.${skipped ? ` Pages that failed to load: ${skipped}.` : ''}`, '');
  L.push('> This is an automated and heuristic audit. It finds a portion of real problems. It does not show the site is accessible or compliant, and the result must not be used to claim conformance. See "What this cannot tell you".', '');

  L.push('## How much of the site was covered', '');
  if (crawl.mode === 'url-list') L.push(`- Only the ${pages.length} page(s) in your URL list were scanned. No links were followed.`);
  else {
    L.push(`- Followed links on the same site (a www and non-www address count as one site). Limit: ${crawl.maxPages} pages.`);
    if (crawl.sitemap && crawl.sitemap.requested) {
      L.push(crawl.sitemap.found
        ? `- Sitemap used: ${crawl.sitemap.source}, listing ${crawl.sitemap.found} addresses.`
        : '- A sitemap was requested but none was found, so only links were followed.');
    }
    if (crawl.stillQueuedWhenStopped) L.push(`- Stopped at the limit with ${crawl.stillQueuedWhenStopped} more page(s) known but not scanned. Raise --max-pages to cover them.`);
    const collapsed = pages.filter((p) => (p.queryVariantsCollapsed || []).length);
    if (!crawl.keepQuery && collapsed.length) {
      const n = collapsed.reduce((a, p) => a + p.queryVariantsCollapsed.length, 0);
      L.push(`- ${n} address(es) that differ only by their query string (the part after "?") were counted as the same page and not scanned separately. Use --keep-query to scan each one.`);
    }
  }
  for (const f of crawl.failures || []) L.push(`- Could not scan ${f.url}: ${f.error}`);
  L.push('');

  L.push('## Summary', '');
  L.push('| Severity | Distinct issues |', '|---|---|');
  for (const s of SEVERITY_ORDER) L.push(`| ${s} | ${bySev[s]} |`);
  L.push('', '**Issues by group affected** (issues can affect more than one group): ' +
    (Object.entries(personas).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(', ') || 'none found'), '');
  if (thirdPartyIssues.length) L.push(`${thirdPartyIssues.length} further issue(s) sit inside third-party widgets and are listed separately under "Third-party widgets". They are not counted above.`, '');

  const evidenceLines = (i, total) => {
    for (const e of i.evidence) {
      L.push(`  - ${e.url}`);
      L.push(`    - Selector: \`${oneLine(e.selector, 200)}\``);
      L.push(`    - HTML: \`${oneLine(e.html, 200).replace(/`/g, "'")}\`${e.note ? ` (${e.note})` : ''}`);
    }
    if (total > i.evidence.length) L.push(`  - ...and ${total - i.evidence.length} more element(s). results.json holds up to 5 per page.`);
  };

  L.push('## Issues, most serious first', '');
  for (const sev of SEVERITY_ORDER) {
    const group = issues.filter((i) => i.severity === sev);
    if (!group.length) continue;
    L.push(`### ${sev}`, '');
    for (const i of group) {
      L.push(`**${i.title}** (${i.source === 'axe' ? 'axe rule `' + i.id + '`' : 'custom check `' + i.id + '`'})`);
      L.push(`- Affects: ${i.personas.join(', ')}. WCAG: ${i.wcag.length ? i.wcag.join(', ') : 'n/a'}.`);
      L.push(`- Found on ${i.pages.size} page(s), ${i.nodes} element(s).${i.advisory ? ' Advisory: needs human judgement.' : ''}${i.scope ? ' Spread: ' + SCOPE_TEXT[i.scope] + '.' : ''}`);
      if (i.method) L.push(`- How it was found: ${METHOD_TEXT[i.method]}.`);
      if (i.helpUrl) L.push(`- How to fix: ${i.helpUrl}`);
      if (i.evidence.length) { L.push('- Where:'); evidenceLines(i, i.nodes); }
      else if (i.example) L.push(`- Detail: ${oneLine(i.example, 300)}`);
      L.push('');
    }
  }

  if (thirdPartyIssues.length) {
    L.push('## Third-party widgets', '');
    L.push('These problems are inside content supplied by another company, such as an embedded Google Map, a video player or a social media feed. They are kept out of the main list because you usually cannot change that code. You can still choose a different widget, check its settings, report the problem to the supplier, and make sure the same information (for example your address and opening hours) is also available as plain text on the page.', '');
    for (const i of thirdPartyIssues) {
      L.push(`**${i.title}** (${i.source === 'axe' ? 'axe rule `' + i.id + '`' : 'custom check `' + i.id + '`'}, ${i.severity})`);
      L.push(`- Found on ${i.pages.size} page(s), ${i.nodes} element(s).`);
      if (i.helpUrl) L.push(`- About this rule: ${i.helpUrl}`);
      if (i.evidence.length) { L.push('- Where:'); evidenceLines(i, i.nodes); }
      L.push('');
    }
  }

  const nr = new Map();
  for (const p of pages) for (const n of p.axe.needsReview) {
    const e = nr.get(n.id) || { help: n.help, nodes: 0, pages: new Set() };
    e.nodes += n.nodes; e.pages.add(p.url); nr.set(n.id, e);
  }
  if (nr.size) {
    L.push('## Needs a person to check (axe could not decide)', '');
    for (const [id, e] of [...nr].sort((a, b) => b[1].nodes - a[1].nodes)) {
      L.push(`- \`${id}\`: ${e.help}. ${e.nodes} element(s) on ${e.pages.size} page(s).`);
    }
    L.push('');
  }

  const excluded = pages.reduce((n, p) => n + (p.axe.needsReviewThirdParty || 0), 0);
  if (excluded) L.push(`(${excluded} further "needs a person" element(s) inside third-party widgets are left out of the list above.)`, '');

  L.push('## Pages', '', '| Page | axe violations | Custom findings | Third-party findings | Reading level (main text) |', '|---|---|---|---|---|');
  for (const p of pages) L.push(`| ${p.url} | ${p.axe.violations.length} | ${p.custom.length} | ${(p.thirdParty || []).length} | ${readingCell(p.meta)} |`);
  L.push('', 'Reading level is only scored when a page has at least 300 words of main text. It is a rough guide, not a plain-language review.', '');

  L.push('## What this cannot tell you', '');
  for (const t of CANNOT_TELL) L.push(`- ${t}`);
  L.push('', 'Use `templates/manual-checklist.md` for the human pass before publishing any accessibility statement.', '');
  return L.join('\n');
}
