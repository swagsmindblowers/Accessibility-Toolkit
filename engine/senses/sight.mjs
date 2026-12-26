// "Sight": the page as different people may see it. Renders the top of the page in several modes so the owner (and
// the human-testing session) can look at them, and so later checks can measure what is on screen.
//
// These are SIMULATIONS. The colour-blindness pictures use published colour matrices; they approximate, and are not
// anyone's actual experience. Forced colours is Chrome's emulation of Windows High Contrast.

export const MODES = [
  { mode: 'normal', label: 'Normal view', width: 1280, height: 800, describe: 'as it looks on a computer screen' },
  { mode: 'zoom200', label: 'Zoomed in to 200%', width: 640, height: 800, describe: 'zoomed in to 200 per cent, which is a 640 pixel wide layout' },
  { mode: 'reflow320', label: 'Small phone, or zoomed in to 400%', width: 320, height: 640, describe: 'at 320 pixels wide, like a small phone or 400 per cent zoom' },
  { mode: 'forced-colors', label: 'Windows High Contrast', width: 1280, height: 800, describe: 'in forced colours, like Windows High Contrast, where the system replaces the colours' },
  { mode: 'dark', label: 'Dark mode', width: 1280, height: 800, describe: 'in dark mode, for people whose device asks sites to use dark colours' },
  { mode: 'greyscale', label: 'Greyscale (no colour)', width: 1280, height: 800, describe: 'in shades of grey, with all colour removed' },
  { mode: 'red-green', label: 'Red-green colour blindness (simulated)', width: 1280, height: 800, describe: 'as a simulation of red-green colour blindness' },
  { mode: 'blue-yellow', label: 'Blue-yellow colour blindness (simulated)', width: 1280, height: 800, describe: 'as a simulation of blue-yellow colour blindness' },
];

// Colour blindness matrices (Machado, Oliveira and Fernandes 2009, severity 1.0), applied as an SVG filter.
export const MATRICES = {
  'red-green': [0.367322, 0.860646, -0.227968, 0, 0, 0.280085, 0.672501, 0.047413, 0, 0, -0.01182, 0.04294, 0.968881, 0, 0, 0, 0, 0, 1, 0],
  'blue-yellow': [1.255528, -0.076749, -0.178779, 0, 0, -0.078411, 0.930809, 0.147602, 0, 0, 0.004733, 0.691367, 0.3039, 0, 0, 0, 0, 0, 1, 0],
};

const FILTER_ID = 'a11y-sight-filter';

// Runs in the page: put a filter on the whole page, or take it off.
function setFilter({ css, matrix, id }) {
  document.getElementById(id + '-svg')?.remove();
  if (window.__a11ySightSheet) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== window.__a11ySightSheet);
    window.__a11ySightSheet = null;
  }
  if (!css && !matrix) return;
  let filter = css;
  if (matrix) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', id + '-svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.innerHTML = `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${matrix.join(' ')}"/></filter>`;
    document.documentElement.appendChild(svg);
    filter = `url(#${id})`;
  }
  const sheet = new CSSStyleSheet(); // adopted sheets are not blocked by a site's content security policy
  sheet.replaceSync(`html { filter: ${filter} !important; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.__a11ySightSheet = sheet;
}

// Takes every render for one page. Returns [{ mode, label, describe, width, height, bytes: Buffer }].
// The page is put back as it was (size, media settings, filters) even if a screenshot fails.
export async function renderModes(page, { quality = 55 } = {}) {
  const start = page.viewportSize() || { width: 1280, height: 800 };
  const out = [];
  const shoot = async (m) => {
    const bytes = await page.screenshot({ type: 'jpeg', quality, animations: 'disabled', caret: 'hide' });
    out.push({ mode: m.mode, label: m.label, describe: m.describe, width: m.width, height: m.height, bytes });
  };
  try {
    for (const m of MODES) {
      try {
        await page.setViewportSize({ width: m.width, height: m.height });
        await page.emulateMedia({ forcedColors: m.mode === 'forced-colors' ? 'active' : 'none', colorScheme: m.mode === 'dark' ? 'dark' : 'light' });
        const filter = m.mode === 'greyscale' ? { css: 'grayscale(1)', id: FILTER_ID }
          : MATRICES[m.mode] ? { matrix: MATRICES[m.mode], id: FILTER_ID } : { id: FILTER_ID };
        await page.evaluate(setFilter, filter);
        await page.waitForTimeout(120);   // let the layout settle after the change
        await shoot(m);
      } catch { /* one mode failing must not lose the rest */ }
    }
  } finally {
    await page.evaluate(setFilter, { id: FILTER_ID }).catch(() => {});
    await page.emulateMedia({ forcedColors: null, colorScheme: null }).catch(() => {});
    await page.setViewportSize(start).catch(() => {});
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Checks that look at what is on screen
// ---------------------------------------------------------------------------------------------------------------
import { makeEmitter } from './emit.mjs';
import { inPageArgs } from '../../scanners/evidence.mjs';

// ---- cheap checks (every page): poor alt text, form boxes whose edge cannot be seen ----
function inPageCheapSight(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const pack = (items) => {
    const first = [], third = [];
    for (const e of items) (H.isThirdParty(e.el) ? third : first).push(e);
    const mk = (l) => ({ count: l.length, items: l.slice(0, 5).map((e) => ({ selector: H.cssPath(e.el), html: H.snippet(e.el), note: e.note })) });
    return { first: mk(first), third: mk(third) };
  };
  const visible = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0'; };
  const normT = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // 1. alt text that is clearly not a description
  const GENERIC = new Set(['image', 'img', 'photo', 'picture', 'pic', 'graphic', 'icon', 'logo', 'banner', 'spacer', 'placeholder', 'thumbnail', 'untitled', 'screenshot']);
  const FILE = /\.(jpe?g|png|gif|svg|webp|bmp|tiff?)$/i;
  const CAMERA = /^(img|image|dsc|dscn|dscf|pic|photo|picture|screenshot|untitled)[-_ ]?\d+/i;
  const poor = [];
  for (const img of document.querySelectorAll('img[alt], [role="img"][aria-label], input[type="image"][alt]')) {
    if (!visible(img)) continue;
    const alt = (img.getAttribute('alt') ?? img.getAttribute('aria-label') ?? '').trim();
    if (!alt) continue;                                   // empty alt is a deliberate "decorative" mark
    const n = normT(alt);
    let why = '';
    const src = (img.getAttribute('src') || '').split('?')[0];
    const base = decodeURIComponent(src.split('/').pop() || '').replace(FILE, '');
    if (FILE.test(alt) || CAMERA.test(alt) || /^[a-f0-9]{16,}$/i.test(alt.replace(/[-_]/g, ''))) why = 'it looks like a file name';
    else if (base && base.length > 3 && normT(base) === n) why = 'it is the same as the picture file name';
    else if (GENERIC.has(n)) why = 'it is a generic word that says nothing about this picture';
    else if (alt.length > 150) why = `it is ${alt.length} characters long, which is too much to listen to`;
    else if (/^(image|picture|photo|photograph|graphic|icon) of\b/i.test(alt)) why = 'it starts with "image of" or similar, which screen readers already announce';
    else {
      const link = img.closest('a[href]');
      if (link) {
        const clone = link.cloneNode(true);
        clone.querySelectorAll('img').forEach((i) => i.remove());
        if (normT(clone.textContent) === n && n) why = 'the same words are in the link text, so they are read twice';
      }
    }
    if (why) poor.push({ el: img, note: `alt text "${alt.slice(0, 60)}": ${why}` });
  }

  // 2. form boxes whose edge cannot be told from the page behind them
  const parse = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  // the colour behind an element, or null if a picture or gradient is behind it (then we cannot say)
  const behind = (el) => {
    const layers = [];
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.backgroundImage !== 'none') return null;
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 0.99) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (const l of layers.reverse()) base = over(l, base);
    return base;
  };
  const weak = [];
  for (const el of document.querySelectorAll('input, textarea, select')) {
    if (el.tagName === 'INPUT' && !/^(text|email|search|tel|url|password|number|date|datetime-local|month|time|week)?$/.test(el.type)) continue;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.boxShadow !== 'none' || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0)) continue;   // other kinds of edge: not judged here
    const bg = behind(el);
    if (!bg) continue;
    let best = 0;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const w = parseFloat(cs['border' + side + 'Width']); const st = cs['border' + side + 'Style']; const col = parse(cs['border' + side + 'Color']);
      if (w >= 1 && st !== 'none' && st !== 'hidden' && col && col.a > 0) best = Math.max(best, ratio(over(col, bg), bg));
    }
    const fillC = parse(cs.backgroundColor);
    const fill = fillC && fillC.a > 0.5 && cs.backgroundImage === 'none' ? ratio(over(fillC, bg), bg) : 1;
    if (best < 3 && fill < 3) weak.push({ el, note: `edge contrast ${best.toFixed(1)} to 1 and fill contrast ${fill.toFixed(1)} to 1 against the page behind it (3 to 1 is needed)` });
  }
  return { poorAlt: pack(poor), inputEdge: pack(weak) };
}

export async function cheapSightChecks(page, { site }) {
  const args = inPageArgs(site);
  const { findings, thirdParty, emit } = makeEmitter(page.url());
  const c = await page.evaluate(inPageCheapSight, args);
  emit({ id: 'poor-alt-text', title: 'Picture descriptions that do not describe', severity: 'Medium', personas: ['blind', 'cognitive'], wcag: ['1.1.1'] }, c.poorAlt,
    (s) => `${s.count} picture${s.count === 1 ? '' : 's'} with alt text that is a file name, a generic word, too long or repeated. Whether the text is right still needs a person.`);
  emit({ id: 'input-boundary-contrast', title: 'Form boxes whose edge is hard to see', severity: 'Medium', personas: ['low-vision', 'cognitive', 'motor'], wcag: ['1.4.11'] }, c.inputEdge,
    (s) => `${s.count} form box${s.count === 1 ? '' : 'es'} with neither a clear border nor a clear fill against the page behind.`);
  return { findings, thirdParty };
}

// ---- tap targets at phone width (sampled pages) ----
function inPageTargets(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const vw = window.innerWidth;
  const ok = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0' && r.right > 0 && r.left < vw && !e.disabled && e.getAttribute('aria-hidden') !== 'true'; };
  const all = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"]')].filter(ok);
  const rects = all.map((e) => e.getBoundingClientRect());
  const small = [];
  all.forEach((e, i) => {
    const r = rects[i];
    if (r.width >= 24 && r.height >= 24) return;
    // links inside a sentence are exempt, because their size is set by the text around them
    const cs = getComputedStyle(e);
    if (e.tagName === 'A' && cs.display === 'inline' && e.closest('p, li, td, dd, blockquote, figcaption')) return;
    // spacing exception: a small target is fine if a 24 pixel circle around it does not touch another target
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    const clash = rects.some((o, k) => k !== i && o.left < cx + 12 && o.right > cx - 12 && o.top < cy + 12 && o.bottom > cy - 12);
    if (clash) small.push({ el: e, w: Math.round(r.width), h: Math.round(r.height) });
  });
  const first = [], third = [];
  for (const e of small) (H.isThirdParty(e.el) ? third : first).push(e);
  const mk = (l) => ({ count: l.length, items: l.slice(0, 5).map((e) => ({ selector: H.cssPath(e.el), html: H.snippet(e.el), note: `${e.w} by ${e.h} pixels, with another control touching the space around it` })) });
  return { first: mk(first), third: mk(third) };
}

export async function targetSizeCheck(page, { site }) {
  const start = page.viewportSize() || { width: 1280, height: 800 };
  const { findings, thirdParty, emit } = makeEmitter(page.url());
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const pk = await page.evaluate(inPageTargets, inPageArgs(site));
    emit({ id: 'target-size-small', title: 'Buttons and links too small and too close together on a phone', severity: 'Medium', personas: ['motor', 'low-vision'], wcag: ['2.5.8'] }, pk,
      (s) => `${s.count} control${s.count === 1 ? '' : 's'} smaller than 24 by 24 pixels at phone width with no space around them, so a finger or a tremor can easily hit the wrong one.`);
  } finally { await page.setViewportSize(start).catch(() => {}); }
  return { findings, thirdParty };
}

// ---- contrast over pictures and gradients (sampled pages) ----
// axe cannot work out the background behind text that sits on a picture or gradient, so it lists those as
// "needs a person". Here the text is hidden, the pixels behind it are measured, and the worst part is compared
// with what WCAG asks for. This is an estimate: gradients, video and animation can change from one moment to the next.
const CONTRAST_KEYS = new Set(['bgImage', 'bgGradient', 'imgNode', 'bgOverlap']);
export const contrastTargetsFrom = (incomplete) => [...new Set(incomplete
  .filter((v) => v.id === 'color-contrast')
  .flatMap((v) => v.nodes.filter((n) => n.target.length === 1 && typeof n.target[0] === 'string'
    && CONTRAST_KEYS.has(n.any && n.any[0] && n.any[0].data && n.any[0].data.messageKey)).map((n) => n.target[0])))];

function inPagePrepare({ sel, a }) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  let el; try { el = document.querySelector(sel); } catch { return null; }
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const cs = getComputedStyle(el);
  const m = /^rgba?\(([^)]+)\)$/.exec(cs.color);
  if (!m) return null;
  const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
  // where the text actually is (not the whole box)
  const rects = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const q of r.getClientRects()) if (q.width > 1 && q.height > 1) rects.push({ x: q.left, y: q.top, w: q.width, h: q.height });
  }
  const vw = window.innerWidth, vh = window.innerHeight;
  const inView = rects.map((q) => { const x = Math.max(0, q.x), y = Math.max(0, q.y); return { x, y, w: Math.min(vw, q.x + q.w) - x, h: Math.min(vh, q.y + q.h) - y }; }).filter((q) => q.w > 1 && q.h > 1).slice(0, 40);
  if (!inView.length) return null;
  // hide the text (this element and everything inside it) so only what is behind it shows
  if (!window.__a11yHideSheet) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('[data-a11y-hide], [data-a11y-hide] * { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; -webkit-text-stroke: 0 !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.__a11yHideSheet = sheet;
  }
  el.setAttribute('data-a11y-hide', '');
  const px = parseFloat(cs.fontSize); const bold = parseInt(cs.fontWeight, 10) >= 700 || cs.fontWeight === 'bold';
  const x0 = Math.min(...inView.map((q) => q.x)), y0 = Math.min(...inView.map((q) => q.y));
  const x1 = Math.max(...inView.map((q) => q.x + q.w)), y1 = Math.max(...inView.map((q) => q.y + q.h));
  return {
    fg: { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 },
    large: px >= 24 || (px >= 18.66 && bold),
    rects: inView, clip: { x: Math.floor(x0), y: Math.floor(y0), width: Math.ceil(x1 - x0), height: Math.ceil(y1 - y0) },
    thirdParty: H.isThirdParty(el), selector: H.cssPath(el), html: H.snippet(el),
  };
}

function inPageUnhide(sel) {
  try { document.querySelector(sel)?.removeAttribute('data-a11y-hide'); } catch { /* ignore */ }
}

function inPageMeasure({ b64, rects, clip, fg }) {
  return (async () => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratios = [];
    for (const q of rects) {
      const x = Math.max(0, Math.floor(q.x - clip.x)), y = Math.max(0, Math.floor(q.y - clip.y));
      const w = Math.min(cv.width - x, Math.ceil(q.w)), h = Math.min(cv.height - y, Math.ceil(q.h));
      if (w < 1 || h < 1) continue;
      const d = ctx.getImageData(x, y, w, h).data;
      const step = Math.max(1, Math.floor((w * h) / 2500));          // up to about 2500 samples per line of text
      for (let i = 0; i < w * h; i += step) {
        const o = i * 4;
        const r = fg.r * fg.a + d[o] * (1 - fg.a), g = fg.g * fg.a + d[o + 1] * (1 - fg.a), b = fg.b * fg.a + d[o + 2] * (1 - fg.a);
        const a = lum(r, g, b), c = lum(d[o], d[o + 1], d[o + 2]);
        ratios.push((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05));
      }
    }
    if (ratios.length < 30) return null;
    ratios.sort((m, n) => m - n);
    return { n: ratios.length, worst: ratios[Math.floor(ratios.length * 0.05)], median: ratios[Math.floor(ratios.length / 2)] };
  })();
}

const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export async function contrastOverImages(page, { site, targets, max = 30 }) {
  const args = inPageArgs(site);
  const { findings, thirdParty, emit } = makeEmitter(page.url());
  const meta = { checked: 0, passed: 0, failed: 0, undecided: 0, decidedFirstParty: 0 };
  const failed = [];
  const decided = [];   // selectors whose contrast was measured (pass or fail), so nobody is asked about them
  for (const sel of targets.slice(0, max)) {
    let prep = null;
    try {
      prep = await page.evaluate(inPagePrepare, { sel, a: args });
      if (!prep) { meta.undecided++; continue; }
      await page.waitForTimeout(40);   // let a scroll settle
      // the clip is taken after scrolling, so ask the page again where the text now is
      const png = await page.screenshot({ clip: prep.clip, type: 'png', animations: 'disabled', caret: 'hide' });
      const m = await page.evaluate(inPageMeasure, { b64: png.toString('base64'), rects: prep.rects, clip: prep.clip, fg: prep.fg });
      if (!m) { meta.undecided++; continue; }
      meta.checked++;
      const need = prep.large ? 3 : 4.5;
      if (!prep.thirdParty) meta.decidedFirstParty++;
      decided.push(sel);
      if (m.worst >= need) { meta.passed++; continue; }
      meta.failed++;
      failed.push({ prep, m, need });
    } catch { meta.undecided++; } finally { await page.evaluate(inPageUnhide, sel).catch(() => {}); }
  }
  const mk = (list) => ({
    count: list.length,
    items: list.slice(0, 5).map(({ prep, m, need }) => ({
      selector: prep.selector, html: prep.html,
      note: `text ${hex(prep.fg)} over a picture or gradient: ${m.worst.toFixed(1)} to 1 in the hardest-to-read part, ${m.median.toFixed(1)} to 1 in the middle; ${need} to 1 is needed`,
    })),
  });
  emit({ id: 'contrast-over-image', title: 'Text that is hard to read against a picture or gradient', severity: 'High', personas: ['low-vision', 'cognitive'], wcag: ['1.4.3'] },
    { first: mk(failed.filter((f) => !f.prep.thirdParty)), third: mk(failed.filter((f) => f.prep.thirdParty)) },
    (s) => `${s.count} piece${s.count === 1 ? '' : 's'} of text. The background behind the text was measured from the pixels. This is an estimate, because pictures and gradients can change.`);
  return { findings, thirdParty, meta, decided };
}

// ---- text inside pictures (sampled pages) ----
import { readableTokens, altCoverage, significant, wordish } from './ocr.mjs';

function inPageImages(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const out = [];
  for (const img of document.querySelectorAll('img')) {
    const r = img.getBoundingClientRect(); const c = getComputedStyle(img);
    if (r.width < 100 || r.height < 40 || c.visibility === 'hidden' || c.display === 'none' || c.opacity === '0') continue;
    if (img.closest('[aria-hidden="true"]')) continue;
    out.push({ selector: H.cssPath(img), html: H.snippet(img), alt: img.getAttribute('alt'), src: img.currentSrc || img.src, w: Math.round(r.width), h: Math.round(r.height), thirdParty: H.isThirdParty(img) });
    if (out.length >= 30) break;
  }
  return out;
}

const say = (t, n = 70) => (t.length > n ? t.slice(0, n).trim() + '...' : t);

// ocr is what createOcr() returned: { recognise, budget: {left}, cache }. Each distinct picture is read once per run.
export async function ocrImages(page, { site, ocr, maxPerPage = 10 }) {
  const { findings, thirdParty, emit } = makeEmitter(page.url());
  const meta = { read: 0, cached: 0, skipped: 0 };
  const notInAlt = []; const ofText = [];
  const candidates = await page.evaluate(inPageImages, inPageArgs(site));
  let fresh = 0;
  for (const c of candidates) {
    if (c.thirdParty) { meta.skipped++; continue; }
    const key = `${c.src}|${c.w}x${c.h}`;
    let res = ocr.cache.get(key);
    if (res) meta.cached++;
    else {
      if (fresh >= maxPerPage || ocr.budget.left <= 0) { meta.skipped++; continue; }
      try {
        const png = await page.locator(c.selector).first().screenshot({ type: 'png', animations: 'disabled', timeout: 5000 });
        res = await ocr.recognise(png);
      } catch { meta.skipped++; continue; }
      ocr.cache.set(key, res); ocr.budget.left--; fresh++; meta.read++;
    }
    const tokens = readableTokens(res.words);
    const saying = say(res.text.replace(/\s+/g, ' '));
    const altText = c.alt === null ? null : c.alt.trim();
    if (significant(tokens) >= 3 && altCoverage(tokens, altText || '') < 0.5) {
      notInAlt.push({ selector: c.selector, html: c.html, note: `the picture seems to say "${saying}", but ${altText === null ? 'it has no alt text' : altText === '' ? 'its alt text is empty, which marks it as decoration' : `its alt text is "${say(altText, 50)}"`}` });
    }
    if (wordish(tokens) >= 5) ofText.push({ selector: c.selector, html: c.html, note: `about ${wordish(tokens)} words inside the picture: "${saying}"` });
  }
  const mk = (list) => ({ count: list.length, items: list.slice(0, 5) });
  emit({ id: 'text-in-image-not-in-alt', title: 'Words in a picture that its description leaves out', severity: 'High', personas: ['blind', 'low-vision', 'cognitive'], wcag: ['1.1.1', '1.4.5'] },
    { first: mk(notInAlt), third: mk([]) },
    (s) => `${s.count} picture${s.count === 1 ? '' : 's'} with words in them that a screen reader user would never hear. Found by reading the picture, which is an estimate.`);
  emit({ id: 'images-of-text', title: 'Pictures of text', severity: 'Advisory', personas: ['low-vision', 'cognitive', 'blind'], wcag: ['1.4.5'], advisory: true },
    { first: mk(ofText), third: mk([]) },
    (s) => `${s.count} picture${s.count === 1 ? '' : 's'} that contain several words. Real text can be resized, recoloured and read aloud, a picture of text cannot. Logos are fine.`);
  return { findings, thirdParty, meta };
}
