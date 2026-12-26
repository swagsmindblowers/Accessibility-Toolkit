// Questions for a person, one element at a time. Axe lists some things as "needs review" because only a human can
// decide (can you read this text? can you tell this link from the words around it?), and our own alt text check can
// only spot useless descriptions, not wrong ones. For each such element we save a small picture during the audit,
// because the page is gone by the time the owner reviews. The app then asks one plain question per element.
// An answer speaks for that one element only.
import crypto from 'node:crypto';
import { inPageArgs } from '../../scanners/evidence.mjs';

export const TYPES = {
  contrast: { issueKey: 'axe:color-contrast', title: 'Text that might be hard to read', rank: 0 },
  link: { issueKey: 'axe:link-in-text-block', title: 'Links that might only be told apart by colour', rank: 1 },
  alt: { issueKey: 'custom:poor-alt-text', title: 'Picture descriptions that might not match', rank: 2 },
};
export const ANSWERS = ['yes', 'no', 'unsure'];
const MAX_PER_PAGE = 4;
const CROP = { w: 600, h: 300, pad: 16 };

export const signature = (type, selector, html) => crypto.createHash('sha1').update(`${type}|${selector}|${String(html).slice(0, 120)}`).digest('hex').slice(0, 12);
const say = (t, n = 80) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).trim() + '...' : s; };

// The question for each element, in words an owner can answer. "Yes" always means "fine".
export function questionFor(c) {
  if (c.type === 'contrast') return { question: 'Can you read this text comfortably?', describe: `A picture of some text${c.text ? `, "${say(c.text)}"` : ''}, as it appears on the page.` };
  if (c.type === 'link') return { question: `In this grey picture, can you tell the link "${say(c.text, 50)}" apart from the words around it?`, describe: `A grey picture of a sentence that contains the link "${say(c.text, 50)}", with the colour taken out.` };
  return { question: `Does the description "${say(c.alt, 100)}" say what this picture shows, or what it is for?`, describe: `A picture on the page. Its description is: "${say(c.alt, 100)}".` };
}

// Runs in the page: finds each wanted element, checks it is a real first-party visible element, and says where it is.
function inPageGather(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const old = document.querySelectorAll('[data-a11y-chk]'); old.forEach((e) => e.removeAttribute('data-a11y-chk'));
  let n = 0;
  const usable = (e) => {
    if (!e || !e.getBoundingClientRect) return false;
    const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
    return r.width >= 4 && r.height >= 4 && c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0' && e.getAttribute('aria-hidden') !== 'true';
  };
  const grab = (type, sel, extra = {}) => {
    let e = null; try { e = document.querySelector(sel); } catch { /* bad selector */ }
    if (!e) return { type, selector: sel, gone: true };
    if (!usable(e)) return { type, selector: sel, gone: true };
    if (H.isThirdParty(e)) return { type, selector: sel, thirdParty: true };
    const id = `k${n++}`; e.setAttribute('data-a11y-chk', id);
    return { type, selector: sel, id, html: H.snippet(e), text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200), ...extra };
  };
  const out = [];
  for (const s of a.contrast) out.push(grab('contrast', s));
  for (const s of a.links) out.push(grab('link', s));
  // pictures with a description: the ones we already doubted first, then the biggest
  const imgs = [...document.querySelectorAll('img[alt]')].filter((i) => (i.getAttribute('alt') || '').trim().length >= 3 && usable(i) && i.getBoundingClientRect().width >= 48 && i.getBoundingClientRect().height >= 48 && !i.closest('form'));
  const doubted = new Set(a.altDoubted);
  imgs.sort((x, y) => {
    const dx = doubted.has(H.cssPath(x)) ? 1 : 0, dy = doubted.has(H.cssPath(y)) ? 1 : 0;
    return (dy - dx) || (y.getBoundingClientRect().width * y.getBoundingClientRect().height - x.getBoundingClientRect().width * x.getBoundingClientRect().height);
  });
  for (const i of imgs.slice(0, a.maxAlt)) out.push(grab('alt', H.cssPath(i), { alt: i.getAttribute('alt') }));
  return out;
}

const setGrey = (on) => (on
  ? "document.documentElement.style.setProperty('filter','grayscale(1)')"
  : "document.documentElement.style.removeProperty('filter')");

async function crop(page, selector, { block = false } = {}) {
  const loc = page.locator(`[data-a11y-chk="${selector}"]`).first();
  await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
  let box = await loc.boundingBox();
  if (block) {
    // for a link: the sentence or paragraph around it, so the surrounding words are in the picture
    const b2 = await loc.evaluate((e) => { const p = e.closest('p, li, td, dd, blockquote, div') || e.parentElement; const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
    if (b2.width > 0 && b2.height > 0) box = b2;
  }
  if (!box) return null;
  const vp = page.viewportSize() || { width: 1280, height: 800 };
  const x = Math.max(0, box.x - CROP.pad), y = Math.max(0, box.y - CROP.pad);
  const width = Math.max(8, Math.min(box.width + 2 * CROP.pad, CROP.w, vp.width - x)), height = Math.max(8, Math.min(box.height + 2 * CROP.pad, CROP.h, vp.height - y));
  return page.screenshot({ type: 'jpeg', quality: 60, clip: { x, y, width, height }, timeout: 5000 });
}

// run: { cap, asked, seen:Set, byKey:Map, skippedThirdParty } shared by the whole audit.
// Returns nothing; adds to run.byKey. Never throws.
export async function collectChecks(page, { site, run, axeIncomplete = [], decidedContrast = [], findings = [] }) {
  if (!run || run.asked >= run.cap) return;
  const url = page.url();
  const start = Date.now();
  try {
    const single = (n) => (n.target.length === 1 && typeof n.target[0] === 'string' ? n.target[0] : null);
    const decided = new Set(decidedContrast);
    const contrast = [...new Set(axeIncomplete.filter((v) => v.id === 'color-contrast').flatMap((v) => v.nodes.map(single)).filter((s) => s && !decided.has(s)))].slice(0, 12);
    const links = [...new Set(axeIncomplete.filter((v) => v.id === 'link-in-text-block').flatMap((v) => v.nodes.map(single)).filter(Boolean))].slice(0, 8);
    const altDoubted = findings.filter((f) => f.id === 'poor-alt-text' || f.id === 'text-in-image-not-in-alt').flatMap((f) => (f.elements || []).map((e) => e.selector));
    const found = await page.evaluate(inPageGather, { ...inPageArgs(site), contrast, links, altDoubted, maxAlt: 6 });
    let onThisPage = 0;
    // most likely to matter first: contrast, then links, then pictures
    // take turns between the types, so a page full of contrast items cannot crowd out its links and pictures
    const queues = Object.keys(TYPES).map((t) => found.filter((c) => c.type === t));
    const turns = [];
    for (let i = 0; queues.some((q) => i < q.length); i++) for (const q of queues) if (i < q.length) turns.push(q[i]);
    for (const c of turns) {
      if (c.gone) continue;
      if (c.thirdParty) { run.skippedThirdParty++; continue; }
      const sig = signature(c.type, c.selector, c.html);
      run.seen.add(sig);
      const have = run.byKey.get(sig);
      if (have) { if (!have.pages.includes(url)) have.pages.push(url); continue; }   // the same element on another page is the same question
      if (run.asked >= run.cap || onThisPage >= MAX_PER_PAGE || Date.now() - start > 20000) continue;
      try {
        const files = [];
        if (c.type === 'link') {
          const a = await crop(page, c.id, { block: true }); if (!a) continue;
          await page.evaluate(setGrey(true));
          let b; try { b = await crop(page, c.id, { block: true }); } finally { await page.evaluate(setGrey(false)).catch(() => {}); }
          if (!b) continue;
          files.push({ suffix: 'a', bytes: a, label: 'in colour' }, { suffix: 'b', bytes: b, label: 'in grey' });
        } else {
          const a = await crop(page, c.id); if (!a) continue;
          files.push({ suffix: 'a', bytes: a, label: 'normal' });
        }
        const rec = { sig, type: c.type, selector: c.selector, html: c.html, text: c.text, ...(c.alt != null ? { alt: c.alt } : {}), pages: [url], _files: files, issueKey: TYPES[c.type].issueKey };
        Object.assign(rec, questionFor(rec));
        run.byKey.set(sig, rec); run.asked++; onThisPage++;
      } catch { /* this element could not be photographed: skip it */ }
    }
  } catch { /* a page that fails here just has no questions */ } finally {
    await page.evaluate(() => { document.documentElement.style.removeProperty('filter'); document.querySelectorAll('[data-a11y-chk]').forEach((e) => e.removeAttribute('data-a11y-chk')); }).catch(() => {});
  }
}

export const newRun = (cap) => ({ cap, asked: 0, seen: new Set(), byKey: new Map(), skippedThirdParty: 0 });

// The list that goes into the results: stable ids, most pages first within each type.
export function finishChecks(run) {
  if (!run) return { checks: [], summary: null };
  const list = [...run.byKey.values()].sort((a, b) => TYPES[a.type].rank - TYPES[b.type].rank || b.pages.length - a.pages.length);
  list.forEach((c, i) => { c.id = `c${String(i + 1).padStart(3, '0')}`; });
  return { checks: list, summary: { cap: run.cap, candidates: run.seen.size, asked: list.length, skippedThirdParty: run.skippedThirdParty } };
}
