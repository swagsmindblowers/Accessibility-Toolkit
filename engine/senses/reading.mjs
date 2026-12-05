// "Reading": what a screen reader user would meet on the page.
//
// Chrome's accessibility tree (the same tree screen readers are built on) is turned into a transcript, in reading order,
// plus the lists a screen reader user jumps between (headings, landmarks, links, form fields).
//
// This is an APPROXIMATION. Real screen readers (NVDA, JAWS, Narrator, VoiceOver) add their own rules and wording.
// It is good for spotting missing names and a confusing structure, not for saying how a page "sounds" exactly.

export const MAX_LINES = 300;
const MAX_LIST = 400;

const LANDMARKS = {
  banner: 'banner landmark', main: 'main landmark', contentinfo: 'content information landmark',
  complementary: 'complementary landmark', search: 'search landmark', navigation: 'navigation landmark',
  form: 'form landmark', region: 'region landmark',
};
// A form and a region are only landmarks when they have a name.
const NEEDS_NAME = new Set(['form', 'region']);
const FIELD_WORDS = {
  textbox: 'edit text', searchbox: 'search edit text', combobox: 'combo box', spinbutton: 'spin button',
  slider: 'slider', checkbox: 'checkbox', radio: 'radio button', switch: 'switch', listbox: 'list box',
  textarea: 'edit text',
};
// roles whose children are never announced separately (the name already carries the text)
const LEAF = new Set(['heading', 'link', 'button', 'image', 'img', ...Object.keys(FIELD_WORDS)]);
const SKIP = new Set(['InlineTextBox', 'ListMarker', 'LabelText', 'MenuListPopup', 'MenuListOption', 'option', 'LineBreak']);
const BLOCK = new Set(['paragraph', 'listitem', 'list', 'table', 'row', 'cell', 'columnheader', 'rowheader', 'blockquote', 'article', 'section', 'group', 'figure', 'figcaption', 'caption', 'Details', 'DescriptionList', 'term', 'definition']);

const prop = (n, name) => {
  const p = (n.properties || []).find((x) => x.name === name);
  return p ? p.value.value : undefined;
};
const role = (n) => (n.role && n.role.value) || '';
const nameOf = (n) => ((n.name && n.name.value) || '').replace(/\s+/g, ' ').trim();

// Join pieces of text the way they read: a space between them unless one side already has a space,
// or the next piece starts with punctuation.
export function joinText(parts) {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    if (!out) { out = p; continue; }
    const glue = /\s$/.test(out) || /^\s/.test(p) || /^[.,;:!?)\]]/.test(p) || /[(\[]$/.test(out) ? '' : ' ';
    out += glue + p;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// nodes: the array from Accessibility.getFullAXTree. Returns { record, internal }.
//   record   is saved in results.json
//   internal keeps the DOM ids so checks can find the elements (never saved)
export function buildTranscript(nodes, { title = '' } = {}) {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const root = nodes.find((n) => !n.parentId) || nodes[0];
  const lines = [];
  const internal = { headings: [], landmarks: [], links: [], fields: [], images: [], buttons: [] };
  const stats = { headings: 0, landmarks: 0, links: 0, buttons: 0, images: 0, fields: 0, unnamedLinks: 0, unnamedButtons: 0, unnamedFields: 0, imagesNoDescription: 0 };
  let buf = [];
  const flush = () => { const t = joinText(buf); buf = []; if (t) lines.push(t); };
  const say = (t) => { flush(); lines.push(t); };
  const state = (n) => {
    const out = [];
    const checked = prop(n, 'checked');
    if (checked !== undefined) out.push(checked === true || checked === 'true' ? 'checked' : checked === 'mixed' ? 'partly checked' : 'not checked');
    const expanded = prop(n, 'expanded');
    if (expanded !== undefined) out.push(expanded === true ? 'expanded' : 'collapsed');
    const pressed = prop(n, 'pressed');
    if (pressed !== undefined) out.push(pressed === true || pressed === 'true' ? 'pressed' : 'not pressed');
    if (prop(n, 'required') === true) out.push('required');
    if (prop(n, 'disabled') === true) out.push('unavailable');
    return out;
  };

  const walk = (n) => {
    const r = role(n);
    const kids = () => { for (const id of n.childIds || []) { const c = byId.get(id); if (c) walk(c); } };
    if (n.ignored) { kids(); return; }
    if (SKIP.has(r)) return;
    if (r === 'StaticText') { buf.push(n.name && n.name.value ? n.name.value : ''); return; }
    const name = nameOf(n);
    const id = n.backendDOMNodeId;

    if (r === 'RootWebArea' || r === 'WebArea') { kids(); return; }
    if (LANDMARKS[r] && !(NEEDS_NAME.has(r) && !name)) {
      say(`${LANDMARKS[r]}${name ? ', ' + name : ''}`);
      stats.landmarks++; internal.landmarks.push({ role: r, name, id });
      kids(); flush(); return;
    }
    if (r === 'heading') {
      const level = prop(n, 'level') || 2;
      say(name ? `heading level ${level}, ${name}` : `heading level ${level}, (empty)`);
      stats.headings++; internal.headings.push({ level, text: name, id });
      return;
    }
    if (r === 'link') {
      say(`link, ${name || '(no name)'}`);
      stats.links++; if (!name) stats.unnamedLinks++;
      internal.links.push({ name, id });
      return;
    }
    if (r === 'button') {
      const st = state(n);
      say(`button${st.length ? ', ' + st.join(', ') : ''}, ${name || '(no name)'}`);
      stats.buttons++; if (!name) stats.unnamedButtons++;
      internal.buttons.push({ name, id });
      return;
    }
    if (r === 'image' || r === 'img') {
      say(`image, ${name || '(no description)'}`);
      stats.images++; if (!name) stats.imagesNoDescription++;
      internal.images.push({ name, id });
      return;
    }
    if (FIELD_WORDS[r]) {
      const st = state(n);
      say(`${FIELD_WORDS[r]}${st.length ? ', ' + st.join(', ') : ''}, ${name || '(no name)'}`);
      stats.fields++; if (!name) stats.unnamedFields++;
      internal.fields.push({ role: r, name, id });
      return;
    }
    if (r === 'Iframe' || r === 'iframe') { say(`frame, ${name || '(no title)'}`); return; }
    if (r === 'list') {
      const items = (n.childIds || []).map((c) => byId.get(c)).filter((c) => c && role(c) === 'listitem').length;
      say(`list, ${items} item${items === 1 ? '' : 's'}`);
      kids(); flush(); return;
    }
    if (r === 'table') { say('table'); kids(); flush(); return; }
    if (BLOCK.has(r)) { flush(); kids(); flush(); return; }
    if (LEAF.has(r)) return;
    kids();
  };
  walk(root);
  flush();

  const total = lines.length;
  const record = {
    title: title || nameOf(root),
    lines: [`page, ${title || nameOf(root) || '(no title)'}`, ...lines].slice(0, MAX_LINES),
    totalLines: total + 1,
    truncated: total + 1 > MAX_LINES,
    headings: internal.headings.slice(0, MAX_LIST).map((h) => ({ level: h.level, text: h.text })),
    landmarks: internal.landmarks.slice(0, MAX_LIST).map((l) => ({ role: l.role, name: l.name })),
    links: internal.links.slice(0, MAX_LIST).map((l) => ({ name: l.name })),
    fields: internal.fields.slice(0, MAX_LIST).map((f) => ({ role: f.role, name: f.name })),
    stats,
  };
  return { record, internal };
}

// Captures the tree from a live page. One DevTools call, usually a few milliseconds.
export async function captureReading(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const out = buildTranscript(nodes, { title: await page.title() });
    out.cdp = cdp;   // the caller closes it once it has finished resolving elements
    out.nodes = nodes;
    return out;
  } catch (e) { await cdp.detach().catch(() => {}); throw e; }
}

// ---------------------------------------------------------------------------------------------------------------
// Checks that need the elements behind the transcript
// ---------------------------------------------------------------------------------------------------------------
import { makeEmitter, splitDescribed } from './emit.mjs';
import { inPageArgs } from '../../scanners/evidence.mjs';

const GENERIC_LINK = /^(click here|here|read more|more|learn more|link|this|more info|details)$/i;
const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Describe elements by their DOM id (selector, snippet, third-party or not). Only used for the few that are flagged.
async function describeIds(cdp, ids, args) {
  const out = [];
  for (const id of ids) {
    try {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: id });
      const r = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId, returnByValue: true, arguments: [{ value: args }],
        functionDeclaration: `function(a){const H=new Function('return ('+a.src+')')()(a.site,a.tp,a.maxSnippet);return {selector:H.cssPath(this),html:H.snippet(this),thirdParty:H.isThirdParty(this)}}`,
      });
      out.push(r.result.value);
      await cdp.send('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {});
    } catch { /* element went away, skip it */ }
  }
  return out;
}

// Where does each link go? Read the href attribute straight from the DOM by node id.
async function withHrefs(cdp, links, base) {
  const out = [];
  for (let i = 0; i < links.length; i += 40) {
    const chunk = links.slice(i, i + 40);
    const attrs = await Promise.all(chunk.map((l) => cdp.send('DOM.describeNode', { backendNodeId: l.id }).then((r) => r.node.attributes || []).catch(() => [])));
    attrs.forEach((a, k) => {
      const at = a.indexOf('href');
      let dest = null;
      if (at >= 0) { try { const u = new URL(a[at + 1], base); u.hash = ''; dest = u.href.replace(/\/$/, ''); } catch { /* not a URL */ } }
      out.push({ ...chunk[k], dest });
    });
  }
  return out;
}

// Same link name, different places. Context can make this acceptable (a "Housing" link in each of two clearly
// labelled boxes), so it is a heuristic. Names already covered by the vague-link check, single characters and
// numbers (page 1, 2, 3) are left out.
export function duplicateLinkGroups(links) {
  const groups = new Map();
  for (const l of links) {
    const key = norm(l.name);
    if (!key || key.length < 2 || /^\d+$/.test(key) || GENERIC_LINK.test(l.name.trim()) || !l.dest) continue;
    if (!groups.has(key)) groups.set(key, { name: l.name, links: [] });
    groups.get(key).links.push(l);
  }
  return [...groups.values()].filter((g) => new Set(g.links.map((l) => l.dest)).size > 1);
}

// Runs in the page. Finds (1) controls whose spoken name leaves out their visible label (voice control users say
// what they see, so "click Search" does nothing when the name is "Go"), and (2) containers where CSS changes the order
// on screen compared with the order a screen reader uses.
function inPageReadingChecks(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const visible = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const normT = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const pack = (els, extra) => {
    const first = [], third = [];
    for (const e of els) (H.isThirdParty(e.el) ? third : first).push(e);
    const mk = (l) => ({ count: l.length, items: l.slice(0, 5).map((e) => ({ selector: H.cssPath(e.el), html: H.snippet(e.el), ...(extra ? extra(e) : {}) })) });
    return { first: mk(first), third: mk(third) };
  };

  // 1. label in name
  const sel = 'a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],input,textarea,select';
  const mism = [];
  for (const el of document.querySelectorAll(sel)) {
    if (el.tagName === 'INPUT' && ['hidden', 'image'].includes(el.type)) continue;
    let name = (el.getAttribute('aria-label') || '').trim();
    const by = el.getAttribute('aria-labelledby');
    if (!name && by) name = by.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' ').trim();
    if (!name || !visible(el)) continue;     // the name comes from the content, so it cannot disagree with it
    let vis = '';
    if (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type)) vis = el.value || '';
    else if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
      const lab = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
      vis = lab ? lab.innerText : '';
    } else vis = el.innerText || '';
    const v = normT(vis);
    if (!v || v.length < 2 || vis.length > 80) continue;   // icon-only or very long text: nothing sensible to compare
    if (!normT(name).includes(v)) mism.push({ el, name, vis: vis.trim() });
  }

  // 2. reading order vs visual order, inside one flex or grid container
  const meaningful = (e) => visible(e) && (/^(H[1-6]|A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || (e.innerText || '').trim().length >= 3);
  const order = [];
  for (const c of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(c);
    if (!/flex|grid/.test(cs.display) || cs.direction === 'rtl' || c.closest('[aria-hidden="true"]')) continue;
    const kids = [...c.children].filter(meaningful);
    if (kids.length < 2 || kids.length > 12) continue;
    const rects = kids.map((k) => k.getBoundingClientRect());
    const idx = kids.map((_, i) => i);
    // Two items are on the same line when their vertical ranges overlap by at least half of the shorter one
    // (so a tall card beside a short, vertically centred one still counts as one row).
    const sameLine = (i, j) => {
      const a = rects[i]; const b = rects[j];
      const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return overlap >= 0.5 * Math.min(a.height, b.height);
    };
    // reading order on screen: top to bottom, left to right within a line
    const visual = [...idx].sort((i, j) => (sameLine(i, j) ? rects[i].left - rects[j].left : rects[i].top - rects[j].top));
    if (visual.some((v, k) => v !== idx[k])) {
      order.push({ el: c, dom: kids.map((k) => (k.innerText || k.value || k.tagName).trim().slice(0, 25)), screen: visual.map((i) => (kids[i].innerText || kids[i].value || kids[i].tagName).trim().slice(0, 25)) });
    }
  }
  // keep the outermost container only (a reordered parent usually reorders what is inside it too)
  const outer = order.filter((o) => !order.some((p) => p !== o && p.el.contains(o.el)));
  return {
    labelInName: pack(mism, (e) => ({ note: `name "${e.name}" does not include the visible text "${e.vis}"` })),
    readingOrder: pack(outer.map((o) => ({ el: o.el, o })), (e) => ({ note: `read as: ${e.o.dom.join(' | ')}. Shown as: ${e.o.screen.join(' | ')}` })),
  };
}

// Findings for the reading sense. `r` is what captureReading returned (record, internal, cdp, nodes).
export async function readingChecks(page, r, { site }) {
  const args = inPageArgs(site);
  const { findings, thirdParty, emit } = makeEmitter(page.url());
  const cdp = r.cdp;

  // link purpose
  const links = await withHrefs(cdp, r.internal.links.slice(0, 400), page.url());
  const groups = duplicateLinkGroups(links);
  if (groups.length) {
    const ids = groups.flatMap((g) => g.links.slice(0, 2).map((l) => l.id)).slice(0, 10);
    const described = await describeIds(cdp, ids, args);
    const total = groups.reduce((n, g) => n + g.links.length, 0);
    const names = groups.slice(0, 3).map((g) => `"${g.name}" goes to ${new Set(g.links.map((l) => l.dest)).size} different places`);
    emit({ id: 'link-purpose-duplicate', title: 'Links with the same name that go to different places', severity: 'Medium',
      personas: ['blind', 'cognitive', 'motor'], wcag: ['2.4.4'] }, splitDescribed(described, total),
    () => `${groups.length} link name${groups.length === 1 ? '' : 's'} used for different destinations, for example ${names.join('; ')}. Surrounding text can make this acceptable, so please check.`);
  }

  // label in name, and reading order
  const c = await page.evaluate(inPageReadingChecks, args);
  emit({ id: 'label-in-name', title: 'Controls whose spoken name leaves out their visible label', severity: 'Medium',
    personas: ['motor', 'blind'], wcag: ['2.5.3'] }, c.labelInName,
  (s) => `${s.count} control${s.count === 1 ? '' : 's'}. People using voice control say what they see on the button, so it does not respond.`);
  emit({ id: 'reading-order-mismatch', title: 'Order on screen differs from the order a screen reader reads', severity: 'Medium',
    personas: ['blind', 'low-vision', 'cognitive', 'motor'], wcag: ['1.3.2', '2.4.3'] }, c.readingOrder,
  (s) => `${s.count} block${s.count === 1 ? '' : 's'} where CSS changes the visual order. Check that the meaning still makes sense when read in code order.`);
  return { findings, thirdParty };
}
