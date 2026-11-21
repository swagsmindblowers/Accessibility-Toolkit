// Checks axe does not do: journeys (keyboard, reflow, text spacing) and content checks.
// Each check returns findings: { id, title, severity, personas, wcag, detail, advisory }

function syllables(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g);
  return m ? m.length : 1;
}

export function readability(text) {
  const words = text.match(/[A-Za-z']+/g) || [];
  const sentences = text.split(/[.!?]+\s/).filter((s) => s.trim().split(/\s+/).length > 2);
  if (words.length < 100 || sentences.length < 3) return null;
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  const wps = words.length / sentences.length;
  const spw = syl / words.length;
  return {
    words: words.length,
    ease: +(206.835 - 1.015 * wps - 84.6 * spw).toFixed(1),
    grade: +(0.39 * wps + 11.8 * spw - 15.59).toFixed(1),
  };
}

// Runs in the page. Kept self-contained so it can be passed to page.evaluate.
function inPageContentChecks() {
  const sel = (el) => {
    if (el.id) return `#${el.id}`;
    const cls = (el.className && typeof el.className === 'string' ? el.className : '')
      .trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  const generic = /^(click here|here|read more|more|learn more|link|this|more info|details)$/i;
  const genericLinks = [...document.querySelectorAll('a[href]')]
    .filter((a) => !a.getAttribute('aria-label') && generic.test(a.textContent.trim()))
    .map((a) => `"${a.textContent.trim()}" -> ${a.getAttribute('href')}`);
  const pdfs = [...document.querySelectorAll('a[href]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => /\.pdf($|\?)/i.test(h));
  const embeds = [...document.querySelectorAll('iframe[src]')]
    .map((f) => f.src)
    .filter((s) => /youtube|youtu\.be|vimeo|wistia|loom|soundcloud|spotify/i.test(s));
  const autoplay = [...document.querySelectorAll('video[autoplay], audio[autoplay]')]
    .filter((m) => !m.hasAttribute('muted') || !m.hasAttribute('controls')).map(sel);
  const placeholderOnly = [...document.querySelectorAll('input[placeholder], textarea[placeholder]')]
    .filter((e) => !['hidden', 'submit', 'button'].includes(e.type)
      && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.getAttribute('title')
      && !(e.id && document.querySelector(`label[for="${e.id}"]`)) && !e.closest('label'))
    .map(sel);
  const videosNoTrack = [...document.querySelectorAll('video')]
    .filter((v) => !v.querySelector('track[kind="captions"], track[kind="subtitles"]')).map(sel);
  let hasReducedMotion = false;
  for (const sheet of document.styleSheets) {
    try {
      for (const r of sheet.cssRules) {
        if (r.media && /prefers-reduced-motion/.test(r.media.mediaText)) hasReducedMotion = true;
      }
    } catch { /* cross-origin stylesheet */ }
  }
  const animations = document.getAnimations ? document.getAnimations().length : 0;
  const root = document.querySelector('main') || document.body;
  const text = [...root.querySelectorAll('p, li')].map((e) => e.innerText).join(' ');
  return {
    lang: document.documentElement.getAttribute('lang'),
    title: document.title,
    genericLinks, pdfs, embeds, autoplay, placeholderOnly, videosNoTrack, hasReducedMotion, animations, text,
  };
}

async function keyboardJourney(page, maxTabs = 50) {
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  const stops = [];
  let same = 0;
  let last = null;
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return { body: true };
      const sig = (e) => {
        const c = getComputedStyle(e);
        return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor,
          c.backgroundColor, c.color, c.textDecorationLine].join('|');
      };
      const focused = sig(el);
      el.blur();
      const blurred = sig(el);
      el.focus();
      const c = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.alt || '')
        .trim().slice(0, 40);
      const id = el.id ? `#${el.id}` : el.tagName.toLowerCase();
      return {
        id, name, tag: el.tagName.toLowerCase(),
        indicator: focused !== blurred,
        visible: r.width > 0 && r.height > 0 && c.visibility !== 'hidden',
        href: el.getAttribute('href') || '',
      };
    });
    if (info.body) break;
    const key = info.id + '|' + info.name;
    same = key === last ? same + 1 : 0;
    last = key;
    stops.push(info);
    if (same >= 3) return { stops, trapped: key };
  }
  return { stops, trapped: null };
}

async function reflowCheck(page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const w = document.documentElement.scrollWidth;
    const offenders = [...document.querySelectorAll('body *')]
      .filter((e) => e.getBoundingClientRect().right > 322)
      .slice(0, 3)
      .map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : ''));
    return { scrollWidth: w, offenders };
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  return r;
}

async function textSpacingCheck(page) {
  const handle = await page.addStyleTag({
    content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
      word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }`,
  });
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('p, li, a, button, h1, h2, h3, label, td, span, div')]
      .filter((e) => {
        const c = getComputedStyle(e);
        return c.overflow === 'hidden' && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 2
          && e.innerText.trim().length > 0;
      })
      .slice(0, 5)
      .map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')));
  await handle.evaluate((n) => n.remove());
  return clipped;
}

export async function runCustomChecks(page) {
  const findings = [];
  const add = (f) => findings.push(f);

  const c = await page.evaluate(inPageContentChecks);

  if (!c.lang) {
    // axe also reports this; kept so the language persona view is complete
  }
  if (c.genericLinks.length) {
    add({ id: 'generic-link-text', title: 'Links with vague text ("click here", "read more")',
      severity: 'Medium', personas: ['blind', 'cognitive', 'motor'], wcag: ['2.4.4'],
      detail: c.genericLinks.slice(0, 5).join('; ') });
  }
  if (c.placeholderOnly.length) {
    add({ id: 'placeholder-only-label', title: 'Form fields labelled only by placeholder text',
      severity: 'High', personas: ['cognitive', 'blind', 'low-vision'], wcag: ['3.3.2', '1.3.1'],
      detail: `${c.placeholderOnly.length} field(s): ${c.placeholderOnly.slice(0, 4).join(', ')}. Placeholder disappears on typing and often fails contrast.` });
  }
  if (c.videosNoTrack.length) {
    add({ id: 'video-no-captions-track', title: 'Video with no captions or subtitles track',
      severity: 'High', personas: ['deaf'], wcag: ['1.2.2'],
      detail: `${c.videosNoTrack.length} video element(s): ${c.videosNoTrack.slice(0, 4).join(', ')}. Burned-in captions would not be detected, so verify.` });
  }
  if (c.embeds.length) {
    add({ id: 'embedded-media-captions', title: 'Embedded video/audio: captions and transcript need checking by a person',
      severity: 'Advisory', personas: ['deaf'], wcag: ['1.2.1', '1.2.2'], advisory: true,
      detail: c.embeds.slice(0, 3).join('; ') });
  }
  if (c.autoplay.length) {
    add({ id: 'autoplay-media', title: 'Media that plays automatically',
      severity: 'High', personas: ['blind', 'cognitive', 'deaf'], wcag: ['1.4.2', '2.2.2'],
      detail: c.autoplay.join(', ') });
  }
  if (c.animations > 0 && !c.hasReducedMotion) {
    add({ id: 'no-reduced-motion', title: 'Animations running with no prefers-reduced-motion handling found',
      severity: 'Advisory', personas: ['cognitive'], wcag: ['2.3.3'], advisory: true,
      detail: `${c.animations} running animation(s)` });
  }
  if (c.pdfs.length) {
    add({ id: 'pdf-links', title: 'PDF documents linked: accessibility of the files is not tested here',
      severity: 'Advisory', personas: ['blind', 'cognitive'], wcag: [], advisory: true,
      detail: `${c.pdfs.length} PDF link(s), e.g. ${c.pdfs.slice(0, 3).join(', ')}` });
  }
  const rd = readability(c.text);
  if (rd && rd.grade > 9) {
    add({ id: 'reading-level', title: 'Main text reads above a lower-secondary level',
      severity: 'Advisory', personas: ['cognitive', 'language'], wcag: ['3.1.5'], advisory: true,
      detail: `Flesch ${rd.ease}, grade ${rd.grade} over ${rd.words} words. Rough heuristic only; plain-language review needs a person.` });
  }

  const kb = await keyboardJourney(page);
  const first = kb.stops[0];
  if (kb.stops.length && !(first && /skip|jump to/i.test(first.name))) {
    add({ id: 'no-skip-link', title: 'No skip-to-content link as first tab stop',
      severity: 'Medium', personas: ['blind', 'motor'], wcag: ['2.4.1'],
      detail: `First tab stop: "${first ? first.name || first.id : 'none'}"` });
  }
  if (kb.trapped) {
    add({ id: 'keyboard-trap', title: 'Possible keyboard trap',
      severity: 'Critical', personas: ['motor', 'blind'], wcag: ['2.1.2'],
      detail: `Focus stuck on ${kb.trapped}` });
  }
  const noInd = kb.stops.filter((s) => s.visible && !s.indicator);
  if (noInd.length) {
    add({ id: 'no-focus-indicator', title: 'Elements with no detectable visible focus change',
      severity: 'High', personas: ['motor', 'low-vision', 'blind'], wcag: ['2.4.7'],
      detail: `${noInd.length} of ${kb.stops.length} tab stops, e.g. ${noInd.slice(0, 4).map((s) => s.id + ' "' + s.name + '"').join('; ')}. Heuristic: confirm by eye.` });
  }

  const rf = await reflowCheck(page);
  if (rf.scrollWidth > 322) {
    add({ id: 'reflow-320', title: 'Horizontal scrolling at 320px wide (400% zoom equivalent)',
      severity: 'High', personas: ['low-vision', 'motor'], wcag: ['1.4.10'],
      detail: `Page is ${rf.scrollWidth}px wide. Wide elements: ${rf.offenders.join(', ')}` });
  }
  const clipped = await textSpacingCheck(page);
  if (clipped.length) {
    add({ id: 'text-spacing-clipping', title: 'Text clipped when WCAG text spacing is applied',
      severity: 'Medium', personas: ['low-vision', 'cognitive'], wcag: ['1.4.12'],
      detail: clipped.join(', ') });
  }
  return { findings, meta: { lang: c.lang, title: c.title, readability: rd, tabStops: kb.stops.length } };
}
