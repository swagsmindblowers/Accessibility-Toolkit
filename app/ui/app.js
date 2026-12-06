// Screen logic. Plain JavaScript, no framework. Text is always set with textContent, never as HTML.
'use strict';
const $ = (id) => document.getElementById(id);
const SCREENS = ['home', 'progress', 'results', 'session', 'hear'];
const TITLES = { home: 'Check your website', progress: 'Checking your website', results: 'Your results', session: 'Check it with a real person', hear: 'Hear a page read aloud' };
const SEVERITY = { Critical: 'Fix first', High: 'Serious', Medium: 'Moderate', Low: 'Minor' };
const RESULTS = [['worked', 'It worked'], ['did-not-work', 'It did not work'], ['could-not-do', 'I could not do it']];
const ESTIMATES = {
  quick: 'A quick check usually takes a few minutes.',
  standard: 'A standard check usually takes 10 to 20 minutes. Listening to recordings adds a few more.',
  thorough: 'A thorough check can take 40 minutes to an hour. It is best left running.',
};
let currentDir = null;
let doneCount = 0;
let offEvent = null;

function announce(text) { const l = $('live'); l.textContent = ''; setTimeout(() => { l.textContent = text; }, 50); }

function show(name, message) {
  for (const s of SCREENS) $('screen-' + s).hidden = s !== name;
  document.title = TITLES[name] + ' | Website Accessibility Check';
  const h = $('screen-' + name).querySelector('h1');
  h.focus();
  window.scrollTo(0, 0);
  if (message) announce(message);
}

function clearErrors() {
  for (const id of ['address', 'size', 'consent', 'form']) {
    const e = $(id + '-error'); e.hidden = true; e.textContent = '';
  }
  $('address').removeAttribute('aria-invalid');
  $('consent').removeAttribute('aria-invalid');
}

function showError(field, text) {
  const id = ['address', 'size', 'consent'].includes(field) ? field : 'form';
  const e = $(id + '-error'); e.textContent = text; e.hidden = false;
  const target = id === 'address' ? $('address') : id === 'consent' ? $('consent') : id === 'size' ? document.querySelector('input[name=size]:checked') || $('size-quick') : null;
  if (target) { if (id !== 'size') target.setAttribute('aria-invalid', 'true'); target.focus(); } else announce(text);
}

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'text') n.textContent = v; else n.setAttribute(k, v); }
  for (const k of kids) n.append(k);
  return n;
}

// ---------- home ----------
function updateEstimate() { $('estimate').textContent = ESTIMATES[document.querySelector('input[name=size]:checked').value]; }

async function loadRuns() {
  const runs = await window.a11y.runs();
  $('runs-empty').hidden = runs.length > 0;
  const ul = $('runs'); ul.textContent = '';
  for (const r of runs) {
    const b = el('button', { type: 'button', text: `Open results for ${r.host}` });
    b.addEventListener('click', async () => { currentDir = r.dir; showResults(await window.a11y.summary(r.dir)); });
    ul.append(el('li', {}, b, el('span', { text: ` ${r.started}, ${r.pages} page${r.pages === 1 ? '' : 's'} checked${r.cancelled ? ' (stopped early)' : ''}` })));
  }
}

$('form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  clearErrors();
  const r = await window.a11y.startAudit({
    address: $('address').value, size: document.querySelector('input[name=size]:checked').value, consent: $('consent').checked,
  });
  if (!r.ok) { showError(r.field, r.error); return; }
  currentDir = r.dir;
  doneCount = 0;
  $('bar').value = 0; $('bar').max = 100;
  $('progress-site').textContent = `Website: ${new URL(/^https?:/i.test($('address').value) ? $('address').value : 'https://' + $('address').value.trim()).host}`;
  $('progress-text').textContent = 'Getting ready';
  show('progress', 'The check has started.');
});

for (const r of document.querySelectorAll('input[name=size]')) r.addEventListener('change', updateEstimate);

// ---------- progress ----------
$('stop').addEventListener('click', async () => { $('progress-text').textContent = 'Stopping. Finishing the page we are on'; announce('Stopping the check.'); await window.a11y.stopAudit(); });

function onEvent(ev) {
  if (ev.type === 'page-start') {
    if (ev.max) $('bar').max = ev.max;
    $('progress-text').textContent = `Checked ${doneCount} of up to ${ev.max || 'all'} pages. Now looking at ${ev.url}`;
  } else if (ev.type === 'page-done' || ev.type === 'page-failed') {
    if (ev.type === 'page-done') doneCount += 1;
    $('bar').value = doneCount;
    if (doneCount % 5 === 0 && doneCount > 0) announce(`${doneCount} pages checked.`);
  } else if (ev.type === 'finished') {
    if (ev.empty) { loadRuns().then(() => { show('home', ev.message); showError('form', ev.message); }); return; }
    currentDir = ev.dir;
    showResults(ev.summary, true);
  } else if (ev.type === 'error') {
    show('home', ev.message); showError('form', ev.message);
  }
}

// ---------- results ----------
function showResults(s, fresh) {
  $('res-summary').textContent = `We checked ${s.pages} page${s.pages === 1 ? '' : 's'} of ${s.site} and found ${s.issues} different kind${s.issues === 1 ? '' : 's'} of problem` +
    (s.thirdParty ? `, plus ${s.thirdParty} more inside content from other companies, such as an embedded map or video.` : '.');
  $('res-stopped').hidden = !s.cancelled;
  const c = $('res-compare');
  c.hidden = !s.comparison;
  if (s.comparison) c.textContent = `Since your last check of the same pages: ${s.comparison.fixed} problem${s.comparison.fixed === 1 ? '' : 's'} no longer found, ${s.comparison.new} new, ${s.comparison.remaining} still there.`;
  $('h-top').textContent = s.top.length ? `The ${s.top.length} thing${s.top.length === 1 ? '' : 's'} that matter most` : 'No serious problems were found by the tests that ran';
  const ol = $('res-top'); ol.textContent = '';
  for (const t of s.top) {
    ol.append(el('li', { class: 'card' },
      el('h3', {}, el('span', { class: 'tag', text: SEVERITY[t.severity] || t.severity }), document.createTextNode(t.title)),
      t.what ? el('p', { text: t.what }) : '',
      el('p', {}, el('strong', { text: 'What to do: ' }), document.createTextNode(t.fix)),
      el('p', { class: 'hint', text: `Found on ${t.pages} page${t.pages === 1 ? '' : 's'}.` })));
  }
  const heard = $('res-heard');
  const bits = [];
  if (s.asr === 'on') bits.push(s.mediaListenedTo ? `listened to ${s.mediaListenedTo} recording${s.mediaListenedTo === 1 ? '' : 's'} and compared them with their captions` : 'found no recordings of its own to listen to');
  if (s.asr === 'unavailable') bits.push('could not listen to recordings, because speech checking is not available on this computer');
  if (s.flashWatched) bits.push(`watched ${s.flashWatched} page${s.flashWatched === 1 ? '' : 's'} for flashing${s.flashFound ? ` (${s.flashFound} flashed too much)` : ''}`);
  heard.hidden = !bits.length;
  if (bits.length) heard.textContent = `The check also ${bits.join(', and ')}. Listening and flashing are estimates.`;
  $('open-hear').hidden = !s.hasReading;
  const took = $('res-took');
  took.hidden = s.elapsedSeconds == null;
  if (s.elapsedSeconds != null) took.textContent = `The check took ${s.elapsedSeconds < 90 ? s.elapsedSeconds + ' seconds' : Math.round(s.elapsedSeconds / 60) + ' minutes'}${s.sightPages ? `, and looked more closely at ${s.sightPages} page${s.sightPages === 1 ? '' : 's'} (zoomed in, in different colours, and at the pictures)` : ''}.`;
  $('res-message').textContent = '';
  show('results', fresh ? 'The check is finished.' : undefined);
}

async function act(promise, okText) {
  const r = await promise;
  $('res-message').textContent = r && r.ok === false ? (r.error || 'That did not work.') : okText;
}
$('open-report').addEventListener('click', () => act(window.a11y.openReport(currentDir), 'The report is opening in your web browser.'));
$('open-folder').addEventListener('click', () => act(window.a11y.openFolder(currentDir), 'The results folder is opening.'));
$('save-pdf').addEventListener('click', async () => {
  $('res-message').textContent = 'Making the PDF';
  try { const r = await window.a11y.savePdf(currentDir); $('res-message').textContent = r.ok ? 'The PDF is saved in the results folder as report.pdf.' : 'The PDF could not be made.'; }
  catch { $('res-message').textContent = 'The PDF could not be made.'; }
});
$('again').addEventListener('click', async () => { await loadRuns(); show('home'); });
$('start-session').addEventListener('click', openSession);
$('open-hear').addEventListener('click', openHear);

// ---------- hear a page read aloud ----------
// Each line is spoken on its own. Chrome cuts off long utterances, and this also lets us mark the line being read.
let hearLines = []; let hearState = 'stopped';   // 'stopped' | 'playing' | 'paused'
const speech = () => window.speechSynthesis;

function hearVoices() {
  const sel = $('hear-voice'); sel.textContent = '';
  const voices = speech() && speech().getVoices ? speech().getVoices() : [];
  const english = voices.filter((v) => /^en/i.test(v.lang));
  for (const v of (english.length ? english : voices)) sel.append(el('option', { value: v.name, text: `${v.name} (${v.lang})` }));
  $('hear-novoice').hidden = voices.length > 0;
  $('hear-play').disabled = voices.length === 0;
  return voices;
}

function hearMark(i) {
  [...$('hear-lines').children].forEach((li, k) => { if (k === i) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current'); });
  const cur = $('hear-lines').children[i]; if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
}

function hearSetState(state, text) {
  hearState = state;
  $('hear-status').textContent = text;
  $('hear-pause').textContent = state === 'paused' ? 'Carry on' : 'Pause';
  $('hear-pause').disabled = state === 'stopped';
  $('hear-stop').disabled = state === 'stopped';
}

function hearSpeak(i) {
  if (hearState !== 'playing') return;
  if (i >= hearLines.length) { hearMark(-1); hearSetState('stopped', 'Finished reading the page.'); announce('Finished reading the page.'); return; }
  hearMark(i);
  const u = new SpeechSynthesisUtterance(hearLines[i]);
  const voice = (speech().getVoices() || []).find((v) => v.name === $('hear-voice').value);
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.rate = parseFloat($('hear-rate').value) || 1;
  u.onend = () => { if (hearState === 'playing') hearSpeak(i + 1); };
  u.onerror = (ev) => { if (hearState === 'playing' && ev.error !== 'canceled' && ev.error !== 'interrupted') hearSpeak(i + 1); };
  speech().speak(u);
}

function hearStop(text) {
  if (speech()) speech().cancel();
  hearMark(-1);
  hearSetState('stopped', text || '');
}

async function hearLoadPage() {
  hearStop('');
  const idx = parseInt($('hear-page').value, 10);
  const r = await window.a11y.readingPage({ dir: currentDir, index: idx });
  hearLines = r.lines;
  const ol = $('hear-lines'); ol.textContent = '';
  for (const l of hearLines) ol.append(el('li', { text: l }));
  const more = $('hear-more');
  more.hidden = !r.truncated;
  if (r.truncated) more.textContent = `Only the first ${hearLines.length} of ${r.total} things are shown and read here. The report has the rest.`;
}

async function openHear() {
  const pages = await window.a11y.readingPages(currentDir);
  const sel = $('hear-page'); sel.textContent = '';
  for (const p of pages) sel.append(el('option', { value: String(p.index), text: `${p.title} (${p.lines} things)` }));
  hearVoices();
  if (speech() && 'onvoiceschanged' in speech()) speech().onvoiceschanged = () => { if (!$('screen-hear').hidden) hearVoices(); };
  hearSetState('stopped', '');
  if (pages.length) await hearLoadPage();
  show('hear');
}

$('hear-page').addEventListener('change', hearLoadPage);
$('hear-play').addEventListener('click', () => {
  if (!speech()) return;
  hearStop('');
  hearSetState('playing', 'Reading the page aloud.');
  announce('Reading the page aloud.');
  hearSpeak(0);
});
$('hear-pause').addEventListener('click', () => {
  if (hearState === 'playing') { speech().pause(); hearSetState('paused', 'Paused.'); announce('Paused.'); }
  else if (hearState === 'paused') { speech().resume(); hearSetState('playing', 'Reading the page aloud.'); announce('Carrying on.'); }
});
$('hear-stop').addEventListener('click', () => { hearStop('Stopped.'); announce('Stopped.'); });
$('hear-back').addEventListener('click', async () => { hearStop(''); showResults(await window.a11y.summary(currentDir)); });

// ---------- human session ----------
function sessionProgressText(p) { return `${p.done} of ${p.total} steps done${p.failed ? `, ${p.failed} with a problem` : ''}.`; }

async function openSession() {
  const data = await window.a11y.getSession(currentDir);
  const box = $('steps'); box.textContent = '';
  $('ses-message').textContent = '';
  if (!data) { box.append(el('p', { text: 'There are no steps for this check.' })); show('session'); return; }
  $('ses-progress').textContent = sessionProgressText(data.progress);
  for (const s of data.session.steps) {
    const fs = el('fieldset', { class: 'card' }, el('legend', { text: s.title }));
    if (s.page) {
      const b = el('button', { type: 'button', text: 'Open this page in your browser' });
      b.addEventListener('click', () => window.a11y.openLink(s.page));
      fs.append(el('p', { text: `Page: ${s.page}` }), b);
    }
    const ol = el('ol'); for (const t of s.instructions) ol.append(el('li', { text: t }));
    fs.append(ol);
    const grp = el('div', { role: 'radiogroup', 'aria-label': `How did it go: ${s.title}` });
    for (const [value, label] of RESULTS) {
      const id = `${s.id}-${value}`;
      const input = el('input', { type: 'radio', id, name: s.id, value });
      if (s.result === value) input.checked = true;
      input.addEventListener('change', () => save(s.id, { result: value }));
      grp.append(el('p', { class: 'radio' }, input, el('label', { for: id, text: label })));
    }
    fs.append(grp);
    const nid = `${s.id}-notes`;
    const ta = el('textarea', { id: nid, rows: '3' }); ta.value = s.notes || '';
    ta.addEventListener('change', () => save(s.id, { notes: ta.value }));
    fs.append(el('label', { for: nid, text: 'What you noticed (optional)' }), ta);
    const pb = el('button', { type: 'button', text: s.photo ? 'Change the picture' : 'Add a picture (optional)' });
    const ps = el('span', { class: 'hint', text: s.photo ? ' A picture is attached.' : '' });
    pb.addEventListener('click', async () => {
      const r = await window.a11y.attachPhoto({ dir: currentDir, id: s.id });
      if (r.ok) { ps.textContent = ' A picture is attached.'; pb.textContent = 'Change the picture'; announce('Picture added.'); }
      else if (!r.cancelled) { ps.textContent = ' ' + r.error; announce(r.error); }
    });
    fs.append(el('p', {}, pb, ps));
    box.append(fs);
  }
  show('session');
}

async function save(id, patch) {
  const r = await window.a11y.setStep({ dir: currentDir, id, ...patch });
  $('ses-progress').textContent = sessionProgressText(r.progress);
  announce('Saved. ' + sessionProgressText(r.progress));
}
$('ses-back').addEventListener('click', async () => showResults(await window.a11y.summary(currentDir)));
$('ses-update').addEventListener('click', async () => {
  $('ses-message').textContent = 'Updating the report';
  await window.a11y.rebuildReport(currentDir);
  $('ses-message').textContent = 'Done. Your answers are in the report under "Confirmed by a person". Open the full report from your results.';
});

// ---------- start ----------
offEvent = window.a11y.onEvent(onEvent);
updateEstimate();
loadRuns().then(() => { $('h-home').focus(); });
