// Pictures that show where problems are: numbered boxes on the page for the most serious findings, and the order
// the Tab key would visit controls. Competing tools highlight findings on the page; a list of selectors does not
// help an owner who cannot read code. These pictures are measured from the page itself and only drawn over a copy.
// The numbers in a picture match a text list in the report, so the picture is never the only source of the information.
import { SEVERITY_ORDER } from '../../scanners/triage.mjs';

export const MAX_BOXES = 12;
export const MAX_STOPS = 25;
const CLIP = { width: 1280, maxHeight: 2400 };
const rank = (s) => { const i = SEVERITY_ORDER.indexOf(s); return i < 0 ? 99 : i; };

// Which elements get a number: most serious first, at most two per finding, twelve in all.
export function chooseTargets(findings, max = MAX_BOXES) {
  const out = [];
  const seen = new Set();
  const sorted = [...findings].filter((f) => !f.advisory && f.elements && f.elements.length).sort((a, b) => rank(a.severity) - rank(b.severity));
  for (const f of sorted) {
    let used = 0;
    for (const e of f.elements) {
      if (out.length >= max || used >= 2) break;
      if (!e.selector || seen.has(e.selector)) continue;
      seen.add(e.selector); used++;
      out.push({ n: out.length + 1, key: `${f.source || (f.helpUrl ? 'axe' : 'custom')}:${f.id}`, id: f.id, title: f.title || f.id, severity: f.severity, selector: e.selector });
    }
  }
  return out;
}

// runs in the page: draws the boxes and says which ones it found
function drawBoxes(items) {
  const old = document.getElementById('__a11y_overlay'); if (old) old.remove();
  const docH = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
  const ov = document.createElement('div');
  ov.id = '__a11y_overlay';
  ov.setAttribute('aria-hidden', 'true');
  ov.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${docH}px;pointer-events:none;z-index:2147483647`;
  const found = [];
  for (const it of items) {
    let el = null; try { el = document.querySelector(it.selector); } catch { /* bad selector */ }
    if (!el) { found.push({ n: it.n, found: false }); continue; }
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.display === 'none' || cs.visibility === 'hidden') { found.push({ n: it.n, found: false }); continue; }
    const top = r.top + window.scrollY, left = r.left + window.scrollX;
    const box = document.createElement('div');
    box.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${Math.min(r.width, 1280)}px;height:${r.height}px;box-sizing:border-box;border:3px dashed #000;box-shadow:0 0 0 3px #fff`;
    const badge = document.createElement('div');
    badge.textContent = String(it.n);
    badge.style.cssText = `position:absolute;left:${left - 3}px;top:${Math.max(0, top - 24)}px;background:#000;color:#fff;font:bold 15px/20px sans-serif;padding:0 6px;border:2px solid #fff;border-radius:4px;min-width:22px;text-align:center`;
    ov.append(box, badge);
    found.push({ n: it.n, found: true, y: Math.round(top) });
  }
  document.body.append(ov);
  return { found, docH };
}

// runs in the page: the first controls in the order Tab visits them, with numbered dots joined by a line
function drawTabPath(max) {
  const old = document.getElementById('__a11y_overlay'); if (old) old.remove();
  const docH = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
  const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && !e.disabled && e.getAttribute('aria-hidden') !== 'true'; };
  const all = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]')]
    .filter((e) => vis(e) && !(e.hasAttribute('tabindex') && parseInt(e.getAttribute('tabindex'), 10) < 0));
  const pos = all.filter((e) => e.hasAttribute('tabindex') && parseInt(e.getAttribute('tabindex'), 10) > 0).sort((a, b) => parseInt(a.getAttribute('tabindex'), 10) - parseInt(b.getAttribute('tabindex'), 10));
  const rest = all.filter((e) => !(e.hasAttribute('tabindex') && parseInt(e.getAttribute('tabindex'), 10) > 0));
  const stops = [...pos, ...rest].slice(0, max);
  const ov = document.createElement('div');
  ov.id = '__a11y_overlay'; ov.setAttribute('aria-hidden', 'true');
  ov.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${docH}px;pointer-events:none;z-index:2147483647`;
  const pts = stops.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left + window.scrollX), Math.round(r.top + window.scrollY)]; });
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '1280'); svg.setAttribute('height', String(docH)); svg.style.cssText = 'position:absolute;left:0;top:0';
  if (pts.length > 1) {
    const line = document.createElementNS(svgNS, 'polyline');
    line.setAttribute('points', pts.map((p) => p.join(',')).join(' ')); line.setAttribute('fill', 'none'); line.setAttribute('stroke', '#fff'); line.setAttribute('stroke-width', '6');
    const line2 = line.cloneNode(); line2.setAttribute('stroke', '#000'); line2.setAttribute('stroke-width', '2'); line2.setAttribute('stroke-dasharray', '6 4');
    svg.append(line, line2);
  }
  ov.append(svg);
  pts.forEach((p, i) => {
    const d = document.createElement('div'); d.textContent = String(i + 1);
    d.style.cssText = `position:absolute;left:${p[0] - 11}px;top:${p[1] - 11}px;width:22px;height:22px;border-radius:50%;background:#000;color:#fff;border:2px solid #fff;font:bold 12px/18px sans-serif;text-align:center`;
    ov.append(d);
  });
  document.body.append(ov);
  return { count: stops.length, docH, names: stops.map((e) => ((e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.getAttribute('name') || e.tagName).replace(/\s+/g, ' ').trim()).slice(0, 40)) };
}

async function snap(page, docH) {
  const height = Math.max(200, Math.min(docH, CLIP.maxHeight));
  return page.screenshot({ type: 'jpeg', quality: 60, fullPage: true, clip: { x: 0, y: 0, width: CLIP.width, height }, timeout: 8000 });
}
const clear = (page) => page.evaluate(() => { const o = document.getElementById('__a11y_overlay'); if (o) o.remove(); }).catch(() => {});

// Returns { picture, items, tab } or null. Never throws: a page that cannot be photographed simply has no picture.
export async function annotatePage(page, findings) {
  const out = { picture: null, items: [], tab: null };
  try {
    await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
    await page.evaluate(() => { document.documentElement.style.removeProperty('filter'); window.scrollTo(0, 0); }).catch(() => {});
    const targets = chooseTargets(findings);
    if (targets.length) {
      const d = await page.evaluate(drawBoxes, targets);
      const limit = Math.min(d.docH, CLIP.maxHeight);
      const shown = d.found.filter((f) => f.found);
      if (shown.length) out.picture = await snap(page, d.docH);
      out.items = targets.map((t) => { const f = d.found.find((x) => x.n === t.n) || {}; return { n: t.n, key: t.key, title: t.title, severity: t.severity, selector: t.selector, found: !!f.found, inPicture: !!f.found && f.y < limit }; });
      await clear(page);
    }
    const t = await page.evaluate(drawTabPath, MAX_STOPS);
    if (t.count > 1) out.tab = { bytes: await snap(page, t.docH), count: t.count, names: t.names };
    await clear(page);
  } catch { await clear(page); }
  return out.picture || out.tab ? out : null;
}
