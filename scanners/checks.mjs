// Checks axe does not do: journeys (keyboard, reflow, text spacing) and content checks.
// Each finding: { id, title, severity, personas, wcag, detail, advisory, url, count, elements: [{selector, html, ...}] }
// Findings whose elements all sit inside third-party widgets (maps, embeds) are returned separately in `thirdParty`.
import { inPageArgs, MAX_EVIDENCE } from './evidence.mjs';

export const MIN_WORDS = 300;
const MAX_WORDS_PER_SENTENCE = 35;

function syllables(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g);
  return m ? m.length : 1;
}

// Always reports the word count. Only scores when there is enough text for a score to mean anything.
export function readability(text) {
  const words = text.match(/[A-Za-z']+/g) || [];
  const sentences = text.split(/[.!?]+\s/).filter((s) => s.trim().split(/\s+/).length > 2);
  if (words.length < MIN_WORDS) return { words: words.length, scored: false };
  if (sentences.length < 3) return { words: words.length, scored: false, reason: 'list-like' };
  const wps = words.length / sentences.length;
  // Lists of names, addresses or bullet points have few full stops, so the "sentences" look enormously long and the
  // grade is meaningless. Real prose averages well under 35 words a sentence.
  if (wps > MAX_WORDS_PER_SENTENCE) return { words: words.length, scored: false, reason: 'list-like' };
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  const spw = syl / words.length;
  return {
    words: words.length,
    scored: true,
    ease: +(206.835 - 1.015 * wps - 84.6 * spw).toFixed(1),
    grade: +(0.39 * wps + 11.8 * spw - 15.59).toFixed(1),
  };
}

// Runs in the page. Self-contained so it can be passed to page.evaluate.
function inPageContentChecks(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const MAX = 5;
  // Split elements into site-owned and third-party, and describe up to MAX of each.
  const pack = (els, extra, noSplit) => {
    const first = [], third = [];
    for (const e of els) (!noSplit && H.isThirdParty(e) ? third : first).push(e);
    const mk = (l) => ({
      count: l.length,
      items: l.slice(0, MAX).map((e) => ({ selector: H.cssPath(e), html: H.snippet(e), ...(extra ? extra(e) : {}) })),
    });
    return { first: mk(first), third: mk(third) };
  };
  const all = (s) => [...document.querySelectorAll(s)];
  const generic = /^(click here|here|read more|more|learn more|link|this|more info|details)$/i;
  const genericLinks = all('a[href]').filter((e) => !e.getAttribute('aria-label') && generic.test(e.textContent.trim()));
  const pdfs = all('a[href]').filter((e) => /\.pdf($|\?)/i.test(e.getAttribute('href')));
  const embeds = all('iframe[src]').filter((f) => /youtube|youtu\.be|vimeo|wistia|loom|soundcloud|spotify/i.test(f.src));
  const autoplay = all('video[autoplay], audio[autoplay]').filter((m) => !m.hasAttribute('muted') || !m.hasAttribute('controls'));
  const placeholderOnly = all('input[placeholder], textarea[placeholder]').filter((e) =>
    !['hidden', 'submit', 'button'].includes(e.type)
    && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.getAttribute('title')
    && !(e.id && document.querySelector(`label[for="${e.id}"]`)) && !e.closest('label'));
  const videosNoTrack = all('video').filter((v) => !v.querySelector('track[kind="captions"], track[kind="subtitles"]'));
  let hasReducedMotion = false;
  for (const sheet of document.styleSheets) {
    try {
      for (const r of sheet.cssRules) {
        if (r.media && /prefers-reduced-motion/.test(r.media.mediaText)) hasReducedMotion = true;
      }
    } catch { /* cross-origin stylesheet */ }
  }
  const running = document.getAnimations ? document.getAnimations() : [];
  const animated = [...new Set(running.map((x) => x.effect && x.effect.target).filter((t) => t instanceof Element))];

  // Main text: paragraphs and list items in <main> (or the body), leaving out navigation, header, footer, sidebars.
  const root = document.querySelector('main') || document.body;
  const text = [...root.querySelectorAll('p, li')]
    .filter((e) => !e.closest('nav, header, footer, aside, [role="navigation"]') && !e.querySelector('p, li'))
    .map((e) => e.innerText).join(' ');

  return {
    lang: document.documentElement.getAttribute('lang'),
    title: document.title,
    genericLinks: pack(genericLinks, (e) => ({ text: e.textContent.trim().slice(0, 40), href: e.getAttribute('href') })),
    pdfs: pack(pdfs, (e) => ({ href: e.getAttribute('href') })),
    // Who picks the video and its captions is the site's job, so embedded players are never filed as "third-party".
    embeds: pack(embeds, (e) => ({ src: e.src }), true),
    autoplay: pack(autoplay),
    placeholderOnly: pack(placeholderOnly),
    videosNoTrack: pack(videosNoTrack),
    hasReducedMotion,
    animations: { total: running.length, ...pack(animated) },
    text,
    // Only the opening tag: the full outerHTML of <body> would be the whole page.
    root: { selector: H.cssPath(root), html: H.snippet(root.cloneNode(false)), note: 'starts: "' + text.trim().slice(0, 70).replace(/"/g, "'") + '..."' },
    skipLinkInPage: all('a[href^="#"]').some((a) => /skip|jump to/i.test(a.textContent) || /skip/i.test(a.getAttribute('href'))),
  };
}

// Compare two PNG screenshots inside the page (canvas), counting pixels that clearly differ.
function inPageDiff([aB64, bB64]) {
  const load = async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  };
  return Promise.all([load(aB64), load(bB64)]).then(([a, b]) => {
    if (a.width !== b.width || a.height !== b.height) return 1e9;
    let n = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (d > 32) n++;
    }
    return n;
  });
}

const FRAME_PRESSES_BEFORE_TRAP = 30; // Tab presses that leave focus inside one embedded frame before we call it a possible trap
const PIXEL_THRESHOLD = 6; // fewer differing pixels than this counts as "nothing changed"

async function pixelsChanged(page, a, b) {
  if (a.equals(b)) return 0;
  return page.evaluate(inPageDiff, [a.toString('base64'), b.toString('base64')]);
}

// Does focusing this element visibly change the area around it? Compares small screenshots taken
// focused and blurred. Returns true, false, or null when it cannot tell (animating area, no size, embedded frame).
async function focusIsVisible(page, stop) {
  if (stop.tag === 'iframe' || stop.tag === 'object' || stop.tag === 'embed') return null;
  const vp = page.viewportSize();
  const pad = 10;
  const x = Math.max(0, Math.floor(stop.rect.x - pad));
  const y = Math.max(0, Math.floor(stop.rect.y - pad));
  const w = Math.min(vp.width, Math.ceil(stop.rect.x + stop.rect.width + pad)) - x;
  const h = Math.min(vp.height, Math.ceil(stop.rect.y + stop.rect.height + pad)) - y;
  if (w < 2 || h < 2) return null;
  const clip = { x, y, width: w, height: h };
  const shot = () => page.screenshot({ clip, type: 'png', animations: 'disabled', caret: 'hide' });
  const focused = await shot();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  const blurred = await shot();
  let changed = await pixelsChanged(page, focused, blurred);
  let result = changed >= PIXEL_THRESHOLD;
  if (result) {
    // Something differs. Make sure it is the focus change and not an animation or a loading image.
    const again = await shot();
    if ((await pixelsChanged(page, blurred, again)) >= PIXEL_THRESHOLD) result = null;
  }
  return result;
}

export async function keyboardJourney(page, args, maxTabs = 50) {
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  const stops = [];
  let same = 0;
  let inFrame = 0;
  let last = null;
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate((a) => {
      const el = document.activeElement;
      if (!el || el === document.body) return { body: true };
      const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
      const c = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.alt || '').trim().slice(0, 40);
      return {
        ...H.describe(el), name, tag: el.tagName.toLowerCase(),
        rect: { x: r.x, y: r.y, width: r.width, height: r.height }, pageY: r.y + window.scrollY,
        visible: r.width > 0 && r.height > 0 && c.visibility !== 'hidden',
      };
    }, args);
    if (info.body) break;
    const key = info.selector;
    // Inside an <iframe>/<embed>/<object>, document.activeElement stays on the frame element while Tab moves through
    // controls we cannot see. Repeated presses there are normal (a video player has many buttons), so they are not a trap
    // unless focus stays put for a very long time.
    if (['iframe', 'embed', 'object'].includes(info.tag)) {
      if (key === last) {
        inFrame++;
        if (inFrame >= FRAME_PRESSES_BEFORE_TRAP) return { stops, trapped: info };
        continue;
      }
      inFrame = 0;
    }
    same = key === last ? same + 1 : 0;
    last = key;
    const handle = await page.evaluateHandle(() => document.activeElement);
    info.indicator = info.visible ? await focusIsVisible(page, info) : null;
    // focusIsVisible blurs the element; put focus back so the next Tab carries on from here
    await handle.evaluate((e) => e.focus({ preventScroll: true })).catch(() => {});
    await handle.dispose();
    stops.push(info);
    if (same >= 3) return { stops, trapped: info };
  }
  return { stops, trapped: null };
}

async function reflowCheck(page, args) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(300);
  const r = await page.evaluate((a) => {
    const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
    const scrollWidth = document.documentElement.scrollWidth;
    const clippedByAncestor = (e) => {
      for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (/(hidden|auto|scroll|clip)/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    const wide = [...document.querySelectorAll('body *')].filter((e) => {
      const r = e.getBoundingClientRect();
      const c = getComputedStyle(e);
      return r.width > 0 && r.right > 322 && c.visibility !== 'hidden' && c.position !== 'fixed' && !clippedByAncestor(e);
    });
    const set = new Set(wide);
    // Where the overflow starts: wide elements whose parent is not itself wide.
    let origins = wide.filter((e) => !set.has(e.parentElement));
    if (!origins.length) origins = wide;
    const first = [], third = [];
    for (const e of origins) (H.isThirdParty(e) ? third : first).push(e);
    const mk = (l) => ({
      count: l.length,
      items: l.slice(0, 5).map((e) => ({ selector: H.cssPath(e), html: H.snippet(e), width: Math.round(e.getBoundingClientRect().width) })),
    });
    return { scrollWidth, first: mk(first), third: mk(third) };
  }, args);
  await page.setViewportSize({ width: 1280, height: 800 });
  return r;
}

// Applies WCAG 1.4.12 text spacing and reports containers that start cutting text off because of it.
// Containers that already cut text off before the spacing was applied (carousels, "read more" boxes) are ignored.
async function textSpacingCheck(page, args) {
  return page.evaluate((a) => {
    const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
    const els = [...document.querySelectorAll('p, li, a, button, h1, h2, h3, h4, h5, h6, label, td, th, dt, dd, span, div')];
    const cut = (e) => {
      const c = getComputedStyle(e);
      return /^(hidden|clip)$/.test(c.overflowY) && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 2
        && e.innerText.trim().length > 0;
    };
    const before = new Set(els.filter(cut));
    const sheet = new CSSStyleSheet(); // adopted sheets are not blocked by a site's content security policy
    sheet.replaceSync(`* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
      word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    let hit = els.filter((e) => cut(e) && !before.has(e)).map((e) => ({ e, has: e.clientHeight, needs: e.scrollHeight }));
    const flagged = new Set(hit.map((h) => h.e));
    // keep the innermost container: a parent is often clipped only because its child grew
    hit = hit.filter((h) => ![...flagged].some((o) => o !== h.e && h.e.contains(o)));
    const first = [], third = [];
    for (const h of hit) (H.isThirdParty(h.e) ? third : first).push(h);
    const mk = (l) => ({
      count: l.length,
      items: l.slice(0, 5).map((h) => ({
        selector: H.cssPath(h.e), html: H.snippet(h.e), note: `shows ${h.has}px of the ${h.needs}px the text needs`,
      })),
    });
    const out = { first: mk(first), third: mk(third) };
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    return out;
  }, args);
}

const shortList = (items, f, n = 3) => items.slice(0, n).map(f).join('; ');

export async function runCustomChecks(page, { site } = {}) {
  const url = page.url();
  const args = inPageArgs(site || new URL(url).hostname.replace(/^www\./i, '') + (new URL(url).port ? ':' + new URL(url).port : ''));
  const findings = [];
  const thirdParty = [];

  // pk = { first: {count, items}, third: {count, items} }; detail(side) builds the text for one side.
  const emit = (base, pk, detail) => {
    if (pk.first.count) findings.push({ ...base, url, count: pk.first.count, elements: pk.first.items, detail: detail(pk.first) });
    if (pk.third.count) thirdParty.push({ ...base, url, count: pk.third.count, elements: pk.third.items, detail: detail(pk.third) });
  };
  const pageLevel = (base, items, detail) => findings.push({ ...base, url, count: items.length, elements: items, detail });

  const c = await page.evaluate(inPageContentChecks, args);

  emit({ id: 'generic-link-text', title: 'Links with vague text ("click here", "read more")',
    severity: 'Medium', personas: ['blind', 'cognitive', 'motor'], wcag: ['2.4.4'] }, c.genericLinks,
  (s) => `${s.count} link(s), e.g. ${shortList(s.items, (i) => `"${i.text}" -> ${i.href}`)}`);

  emit({ id: 'placeholder-only-label', title: 'Form fields labelled only by placeholder text',
    severity: 'High', personas: ['cognitive', 'blind', 'low-vision'], wcag: ['3.3.2', '1.3.1'] }, c.placeholderOnly,
  (s) => `${s.count} field(s). Placeholder disappears on typing and often fails contrast.`);

  emit({ id: 'video-no-captions-track', title: 'Video with no captions or subtitles track',
    severity: 'High', personas: ['deaf'], wcag: ['1.2.2'] }, c.videosNoTrack,
  (s) => `${s.count} video element(s). Burned-in captions would not be detected, so verify.`);

  emit({ id: 'embedded-media-captions', title: 'Embedded video/audio: captions and transcript need checking by a person',
    severity: 'Advisory', personas: ['deaf'], wcag: ['1.2.1', '1.2.2'], advisory: true }, c.embeds,
  (s) => shortList(s.items, (i) => i.src));

  emit({ id: 'autoplay-media', title: 'Media that plays automatically',
    severity: 'High', personas: ['blind', 'cognitive', 'deaf'], wcag: ['1.4.2', '2.2.2'] }, c.autoplay,
  (s) => `${s.count} element(s) play automatically`);

  if (c.animations.total > 0 && !c.hasReducedMotion) {
    emit({ id: 'no-reduced-motion', title: 'Animations running with no prefers-reduced-motion handling found',
      severity: 'Advisory', personas: ['cognitive'], wcag: ['2.3.3'], advisory: true }, c.animations,
    (s) => `${c.animations.total} running animation(s) on ${s.count} element(s)`);
  }

  emit({ id: 'pdf-links', title: 'PDF documents linked: accessibility of the files is not tested here',
    severity: 'Advisory', personas: ['blind', 'cognitive'], wcag: [], advisory: true }, c.pdfs,
  (s) => `${s.count} PDF link(s), e.g. ${shortList(s.items, (i) => i.href)}`);

  const rd = readability(c.text);
  if (rd.scored && rd.grade > 9) {
    pageLevel({ id: 'reading-level', title: 'Main text reads above a lower-secondary level',
      severity: 'Advisory', personas: ['cognitive', 'language'], wcag: ['3.1.5'], advisory: true },
    [c.root],
    `Flesch reading ease ${rd.ease}, grade ${rd.grade}, from ${rd.words} words of main text on this page. Rough heuristic only; plain-language review needs a person.`);
  }

  const kb = await keyboardJourney(page, args);
  const first = kb.stops[0];
  if (kb.stops.length && !(first && /skip|jump to/i.test(first.name))) {
    pageLevel({ id: 'no-skip-link', title: 'No skip-to-content link as first tab stop',
      severity: 'Medium', personas: ['blind', 'motor'], wcag: ['2.4.1'] },
    first ? [{ selector: first.selector, html: first.html }] : [],
    `First tab stop: "${first ? first.name || first.selector : 'none'}".${c.skipLinkInPage ? ' A skip link exists in the page code but keyboard users do not reach it first, so it may be hidden from them.' : ''}`);
  }
  if (kb.trapped) {
    pageLevel({ id: 'keyboard-trap', title: 'Possible keyboard trap',
      severity: 'Critical', personas: ['motor', 'blind'], wcag: ['2.1.2'] },
    [{ selector: kb.trapped.selector, html: kb.trapped.html }], `Focus stuck on ${kb.trapped.selector}`);
  }
  // Focus that keeps jumping back UP the page is disorienting. A single jump is common (a search box in the header),
  // so two or more big jumps up are needed before this is reported.
  const upJumps = [];
  for (let i = 1; i < kb.stops.length; i++) {
    const a = kb.stops[i - 1]; const b = kb.stops[i];
    if (a.visible && b.visible && a.tag !== 'iframe' && b.tag !== 'iframe' && b.pageY < a.pageY - 300) upJumps.push(b);
  }
  if (upJumps.length >= 2) {
    pageLevel({ id: 'tab-order-jump', title: 'Keyboard focus jumps back up the page', severity: 'Medium',
      personas: ['motor', 'blind'], wcag: ['2.4.3'] },
    upJumps.slice(0, MAX_EVIDENCE).map((s) => ({ selector: s.selector, html: s.html, name: s.name })),
    `Focus jumped back up the page ${upJumps.length} times while tabbing. Often caused by tabindex numbers above 0.`);
  }
  const noInd = kb.stops.filter((s) => s.visible && s.indicator === false);
  const pk = (list) => ({ count: list.length, items: list.slice(0, MAX_EVIDENCE).map((s) => ({ selector: s.selector, html: s.html, name: s.name })) });
  emit({ id: 'no-focus-indicator', title: 'Elements with no visible focus change',
    severity: 'High', personas: ['motor', 'low-vision', 'blind'], wcag: ['2.4.7'] },
  { first: pk(noInd.filter((s) => !s.thirdParty)), third: pk(noInd.filter((s) => s.thirdParty)) },
  (s) => `${s.count} of ${kb.stops.length} tab stops showed no visible change in a before and after screenshot, e.g. ${shortList(s.items, (i) => i.selector + ' "' + i.name + '"')}. Confirm by eye.`);

  const rf = await reflowCheck(page, args);
  if (rf.scrollWidth > 322) {
    if (!rf.first.count && !rf.third.count) {
      pageLevel({ id: 'reflow-320', title: 'Horizontal scrolling at 320px wide (400% zoom equivalent)',
        severity: 'High', personas: ['low-vision', 'motor'], wcag: ['1.4.10'] }, [],
      `Page is ${rf.scrollWidth}px wide but no single element could be blamed.`);
    } else {
      emit({ id: 'reflow-320', title: 'Horizontal scrolling at 320px wide (400% zoom equivalent)',
        severity: 'High', personas: ['low-vision', 'motor'], wcag: ['1.4.10'] }, rf,
      (s) => `Page is ${rf.scrollWidth}px wide. ${s.count} element(s) start the overflow, e.g. ${shortList(s.items, (i) => i.selector + ' (' + i.width + 'px)')}`);
    }
  }

  // Carousels and other scripted widgets change between measurements, which made this check flicker between runs.
  // Measure twice and keep only what both runs agree on.
  const ts1 = await textSpacingCheck(page, args);
  await page.waitForTimeout(600);
  const ts2 = await textSpacingCheck(page, args);
  const agree = (a, b) => {
    const sel = new Set(b.items.map((i) => i.selector));
    const items = a.items.filter((i) => sel.has(i.selector));
    return { count: a.count > a.items.length ? Math.min(a.count, b.count) : items.length, items };
  };
  const ts = { first: agree(ts1.first, ts2.first), third: agree(ts1.third, ts2.third) };
  emit({ id: 'text-spacing-clipping', title: 'Text clipped when WCAG text spacing is applied',
    severity: 'Medium', personas: ['low-vision', 'cognitive'], wcag: ['1.4.12'] }, ts,
  (s) => `${s.count} container(s) cut off text once spacing was increased, e.g. ${shortList(s.items, (i) => i.selector + ' (' + i.note + ')')}`);

  return {
    findings, thirdParty,
    meta: {
      lang: c.lang, title: c.title, readability: rd, wordCount: rd.words, tabStops: kb.stops.length,
      focusTestUnclear: kb.stops.filter((s) => s.visible && s.indicator === null).length,
    },
  };
}
