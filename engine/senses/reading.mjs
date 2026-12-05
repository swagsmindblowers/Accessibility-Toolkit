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
