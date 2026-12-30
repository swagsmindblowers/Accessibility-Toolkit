// Usage: node compare/analyse.mjs   Reads compare/out/*/{ours,axe,wave}.json and prints the comparison tables (markdown).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const SETS = ['planted', 'w3c-bad-before', 'w3c-bad-after', 'deque-mars', 'dlc'];
// WAVE item ids matched to the axe rule that tests the same thing. Anything not listed is "WAVE only" or "axe only".
const WAVE_TO_AXE = { alt_missing: 'image-alt', alt_link_missing: 'image-alt', alt_spacer_missing: 'image-alt', label_missing: 'label', select_missing_label: 'select-name', language_missing: 'html-has-lang', title_invalid: 'document-title', button_empty: 'button-name', link_empty: 'link-name', th_empty: 'empty-table-header', contrast: 'color-contrast', heading_skipped: 'heading-order', region_missing: 'region' };
// pages that answered with an error (for example a 404) are not counted for any tool, so every tool is judged on the same real pages
const rd = async (s, f) => { try { const d = JSON.parse(await fs.readFile(path.join(here, 'out', s, f), 'utf8')); if (d.pages) d.pages = d.pages.filter((p) => !(p.status >= 400)); return d; } catch { return null; } };
const bump = (m, k, pageUrl, n) => { const e = m.get(k) || { pages: new Set(), elements: 0 }; e.pages.add(pageUrl); e.elements += n; m.set(k, e); };

const lines = [];
const L = (...a) => lines.push(...(a.length ? a : ['']));
const summary = {};
for (const s of SETS) {
  const [ours, axe, wave] = await Promise.all([rd(s, 'ours.json'), rd(s, 'axe.json'), rd(s, 'wave.json')]);
  if (!ours && !axe && !wave) continue;
  const nPages = (axe || ours || wave).pages.length;
  const A = new Map(), O = new Map(), W = new Map(), OC = new Map(), OT = new Map(), WALERT = new Map(), WOTHER = new Map();
  for (const p of (axe && axe.pages) || []) for (const v of p.violations || []) bump(A, v.id, p.url, v.nodes.length);
  for (const p of (ours && ours.pages) || []) {
    for (const v of p.axe.violations || []) bump(O, v.id, p.url, v.nodes);
    for (const c of p.custom || []) bump(OC, c.id, p.url, c.count || 1);
    for (const t of p.thirdParty || []) bump(OT, `${t.source}:${t.id}`, p.url, t.count || 1);
  }
  for (const p of (wave && wave.pages) || []) for (const cat of ['error', 'contrast']) for (const [id, x] of Object.entries((p.categories && p.categories[cat] && p.categories[cat].items) || {})) bump(W, id, p.url, x.count);
  for (const p of (wave && wave.pages) || []) for (const [id, x] of Object.entries((p.categories && p.categories.alert && p.categories.alert.items) || {})) bump(WALERT, id, p.url, x.count);
  // WAVE items, grouped by the axe rule they correspond to
  const Wm = new Map();
  for (const [id, e] of W) { const k = WAVE_TO_AXE[id]; if (!k) { WOTHER.set(id, e); continue; } const x = Wm.get(k) || { pages: new Set(), elements: 0, from: [] }; e.pages.forEach((u) => x.pages.add(u)); x.elements += e.elements; x.from.push(id); Wm.set(k, x); }
  for (const [id, e] of WALERT) { const k = WAVE_TO_AXE[id]; if (!k) continue; const x = Wm.get(k) || { pages: new Set(), elements: 0, from: [] }; e.pages.forEach((u) => x.pages.add(u)); x.elements += e.elements; x.from.push(id + ' (alert)'); Wm.set(k, x); }
  const cell = (e) => (e ? `${e.pages.size} pages, ${e.elements} elements` : 'not found');
  L(`### ${s} (${nPages} pages)`, '');
  const timeRow = (n, d) => d ? `${n}: ${d.seconds.toFixed(0)} s (${(d.seconds / nPages).toFixed(1)} s per page)` : `${n}: not run`;
  L(`Time: ${timeRow('this toolkit', ours)}; ${timeRow('axe-core alone', axe)}; ${timeRow('WAVE extension', wave)}.`, '');
  const keys = new Set([...A.keys(), ...O.keys(), ...Wm.keys()]);
  L('Problems that more than one tool can test for (same thing, matched by hand):', '', '| What | axe-core alone | this toolkit (its axe part) | WAVE |', '|---|---|---|---|');
  const rows = [...keys].map((k) => ({ k, a: A.get(k), o: O.get(k), w: Wm.get(k) })).filter((r) => (r.w || Object.values(WAVE_TO_AXE).includes(r.k)) || true).sort((x, y) => (y.a ? y.a.elements : 0) - (x.a ? x.a.elements : 0) || (y.w ? y.w.elements : 0) - (x.w ? x.w.elements : 0));
  for (const r of rows) { const mapped = Object.values(WAVE_TO_AXE).includes(r.k); L(`| ${r.k} | ${cell(r.a)} | ${cell(r.o)} | ${mapped ? cell(r.w) : 'no matching WAVE item'} |`); }
  L('');
  L(`Only this toolkit reports (its own checks, not axe rules): ${[...OC].sort((a, b) => b[1].pages.size - a[1].pages.size).map(([k, e]) => `${k} (${e.pages.size} pages)`).join(', ') || 'none'}.`, '');
  L(`Inside third-party widgets, kept apart by this toolkit: ${[...OT].map(([k, e]) => `${k} (${e.pages.size} pages)`).join(', ') || 'none'}.`, '');
  if (wave) {
    L(`WAVE items with no axe rule to match: ${[...WOTHER].map(([k, e]) => `${k} (${e.elements})`).join(', ') || 'none'}. WAVE alerts (advisory) with no match: ${[...WALERT].filter(([k]) => !WAVE_TO_AXE[k]).map(([k, e]) => `${k} (${e.elements})`).join(', ') || 'none'}.`, '');
  }
  const failed = [...((ours && ours.failures) || []).map((f) => `toolkit: ${f.url}`), ...((axe && axe.pages) || []).filter((p) => p.error).map((p) => `axe: ${p.url}`), ...((wave && wave.pages) || []).filter((p) => p.error).map((p) => `WAVE: ${p.url} (${p.error})`)];
  if (failed.length) L(`Pages a tool could not check: ${failed.join('; ')}`, '');
  summary[s] = { pages: nPages, axeRules: A.size, axeElements: [...A.values()].reduce((n, e) => n + e.elements, 0), oursAxeRules: O.size, oursCustom: [...OC.keys()], waveErrorItems: W.size };
}
console.log(lines.join('\n'));
await fs.writeFile(path.join(here, 'out', 'summary.json'), JSON.stringify(summary, null, 2));
