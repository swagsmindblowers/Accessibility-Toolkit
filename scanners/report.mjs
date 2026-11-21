import { SEVERITY_ORDER } from './triage.mjs';

const rank = (s) => SEVERITY_ORDER.indexOf(s);

export function aggregate(pages) {
  const issues = new Map(); // key -> issue
  for (const p of pages) {
    for (const v of p.axe.violations) {
      const k = 'axe:' + v.id;
      if (!issues.has(k)) {
        issues.set(k, { key: k, source: 'axe', id: v.id, title: v.help, severity: v.severity,
          personas: v.personas, wcag: v.wcag, helpUrl: v.helpUrl, nodes: 0, pages: new Set(),
          example: v.example, advisory: false });
      }
      const i = issues.get(k);
      i.nodes += v.nodes;
      i.pages.add(p.url);
    }
    for (const f of p.custom) {
      const k = 'custom:' + f.id;
      if (!issues.has(k)) {
        issues.set(k, { key: k, source: 'custom', id: f.id, title: f.title, severity: f.severity,
          personas: f.personas, wcag: f.wcag, nodes: 0, pages: new Set(), example: f.detail,
          advisory: !!f.advisory });
      }
      const i = issues.get(k);
      i.nodes += 1;
      i.pages.add(p.url);
    }
  }
  return [...issues.values()].sort(
    (a, b) => rank(a.severity) - rank(b.severity) || b.pages.size - a.pages.size || b.nodes - a.nodes);
}

export function renderReport({ target, started, pages, issues, skipped }) {
  const L = [];
  const bySev = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0]));
  for (const i of issues) bySev[i.severity]++;
  const personas = {};
  for (const i of issues) if (!i.advisory) for (const p of i.personas) personas[p] = (personas[p] || 0) + 1;

  L.push(`# Accessibility audit: ${target}`, '');
  L.push(`Run: ${started}. Pages scanned: ${pages.length}.${skipped ? ` Pages that failed to load: ${skipped}.` : ''}`, '');
  L.push('> This is an automated and heuristic audit. It finds a portion of real problems. It does not show the site is accessible or compliant, and the result must not be used to claim conformance. See "What this cannot tell you".', '');
  L.push('## Summary', '');
  L.push('| Severity | Distinct issues |', '|---|---|');
  for (const s of SEVERITY_ORDER) L.push(`| ${s} | ${bySev[s]} |`);
  L.push('', '**Issues by group affected** (issues can affect more than one group): ' +
    (Object.entries(personas).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(', ') || 'none found'), '');

  L.push('## Issues, most serious first', '');
  for (const sev of SEVERITY_ORDER) {
    const group = issues.filter((i) => i.severity === sev);
    if (!group.length) continue;
    L.push(`### ${sev}`, '');
    for (const i of group) {
      L.push(`**${i.title}** (${i.source === 'axe' ? 'axe rule `' + i.id + '`' : 'custom check `' + i.id + '`'})`);
      L.push(`- Affects: ${i.personas.join(', ')}. WCAG: ${i.wcag.length ? i.wcag.join(', ') : 'n/a'}.`);
      L.push(`- Found on ${i.pages.size} page(s)${i.source === 'axe' ? `, ${i.nodes} element(s)` : ''}.${i.advisory ? ' Advisory: needs human judgement.' : ''}`);
      if (i.example) L.push(`- Example: ${String(i.example).replace(/\s+/g, ' ').slice(0, 300)}`);
      if (i.helpUrl) L.push(`- How to fix: ${i.helpUrl}`);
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

  L.push('## Pages', '', '| Page | axe violations | Custom findings |', '|---|---|---|');
  for (const p of pages) L.push(`| ${p.url} | ${p.axe.violations.length} | ${p.custom.length} |`);
  L.push('');

  L.push('## What this cannot tell you', '');
  L.push('- Whether alt text, link text and headings are meaningful, or only present.');
  L.push('- How the site sounds in a screen reader (NVDA, JAWS, VoiceOver, TalkBack).');
  L.push('- Whether video and audio have accurate captions or transcripts.');
  L.push('- Whether the content is understandable to people with learning disabilities, dyslexia or limited English. The reading-level check is a rough number, not a plain-language review.');
  L.push('- Anything behind a login, or states that need specific input (error messages, modals, multi-step forms) unless a journey was scripted for them.');
  L.push('- Whether PDFs and other documents are accessible.');
  L.push('', 'Use `templates/manual-checklist.md` for the human pass before publishing any accessibility statement.', '');
  return L.join('\n');
}
