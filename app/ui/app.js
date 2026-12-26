// Screen logic. Plain JavaScript, no framework. Text is always set with textContent, never as HTML.
'use strict';
const $ = (id) => document.getElementById(id);
const SCREENS = ['home', 'progress', 'results', 'session', 'hear', 'ai', 'consent', 'feedback', 'help', 'checks'];
const TITLES = { home: 'Check your website', progress: 'Checking your website', results: 'Your results', session: 'Check it with a real person', hear: 'Hear a page read aloud', ai: 'AI settings', consent: 'Before anything is sent', feedback: 'Send feedback', help: 'Help for testers', checks: 'Check problems one by one' };
const SEVERITY = { Critical: 'Fix first', High: 'Serious', Medium: 'Moderate', Low: 'Minor' };
const RESULTS = [['worked', 'It worked'], ['did-not-work', 'It did not work'], ['could-not-do', 'I could not do it']];
const ESTIMATES = {
  quick: 'A quick check usually takes a few minutes.',
  standard: 'A standard check usually takes 10 to 20 minutes. Listening to recordings adds a few more.',
  thorough: 'A thorough check can take 40 minutes to an hour. It is best left running.',
};
let appVersion = '';
let cameFrom = 'home';
let currentDir = null;
let doneCount = 0;
let offEvent = null;

function announce(text) { const l = $('live'); l.textContent = ''; setTimeout(() => { l.textContent = text; }, 50); }

function show(name, message) {
  for (const s of SCREENS) $('screen-' + s).hidden = s !== name;
  document.title = TITLES[name] + ' | Website Accessibility Check' + (appVersion ? ` (Alpha ${appVersion})` : '');
  const h = $('screen-' + name).querySelector('h1');
  h.focus();
  window.scrollTo(0, 0);
  if (message) announce(message);
}

function clearErrors() {
  for (const id of ['address', 'size', 'consent', 'ai', 'form']) {
    const e = $(id + '-error'); e.hidden = true; e.textContent = '';
  }
  $('address').removeAttribute('aria-invalid');
  $('consent').removeAttribute('aria-invalid');
}

function showError(field, text) {
  const id = ['address', 'size', 'consent', 'ai'].includes(field) ? field : 'form';
  const e = $(id + '-error'); e.textContent = text; e.hidden = false;
  const target = id === 'address' ? $('address') : id === 'consent' ? $('consent') : id === 'ai' ? $('use-ai') : id === 'size' ? document.querySelector('input[name=size]:checked') || $('size-quick') : null;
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
  const r = await startWith(false);
  if (r.needConsent) { showConsent(r.consent); return; }
  if (!r.ok) { showError(r.field, r.error); return; }
  began(r);
});
const startWith = (aiConsent) => window.a11y.startAudit({
  address: $('address').value, size: document.querySelector('input[name=size]:checked').value, consent: $('consent').checked, useAi: $('use-ai').checked, aiConsent,
});
function began(r) {
  currentDir = r.dir;
  doneCount = 0;
  $('bar').value = 0; $('bar').max = 100;
  $('progress-site').textContent = `Website: ${new URL(/^https?:/i.test($('address').value) ? $('address').value : 'https://' + $('address').value.trim()).host}`;
  $('progress-text').textContent = 'Getting ready';
  show('progress', 'The check has started.');
}

// ---------- AI: settings and consent ----------
const KEY_HINT = { saved: 'A key is saved on this computer, protected by Windows. Type a new one to replace it.', session: 'A key is held for this session only. This computer could not protect a saved key.', none: 'No key saved yet.' };
function clearAiErrors() { for (const id of ['ai-url', 'ai-model']) { const e = $(id + '-error'); e.hidden = true; e.textContent = ''; } }
async function openAi() {
  clearAiErrors(); $('ai-message').textContent = ''; $('ai-key').value = '';
  const g = await window.a11y.aiGet();
  const st = g.settings;
  $('ai-kind').value = st.kind; $('ai-url').value = st.baseUrl || ''; $('ai-model').value = st.model || '';
  $('ai-in').value = String(st.prices.inputPerM || ''); $('ai-out').value = String(st.prices.outputPerM || ''); $('ai-cap').value = String(st.cap);
  $('ai-key-hint').textContent = g.hasKey ? (g.keyIsSessionOnly ? KEY_HINT.session : KEY_HINT.saved) : KEY_HINT.none;
  $('ai-remove').disabled = !g.hasKey;
  show('ai');
}
$('open-ai').addEventListener('click', openAi);
$('ai-back').addEventListener('click', () => show('home'));
$('ai-form').addEventListener('submit', async (ev) => {
  ev.preventDefault(); clearAiErrors();
  const r = await window.a11y.aiSave({ key: $('ai-key').value, settings: { kind: $('ai-kind').value, baseUrl: $('ai-url').value, model: $('ai-model').value, cap: $('ai-cap').value, prices: { inputPerM: $('ai-in').value, outputPerM: $('ai-out').value } } });
  if (!r.ok) {
    const e = $((r.field || 'ai-model') + '-error'); e.textContent = r.error; e.hidden = false; ($(r.field === 'ai-url' ? 'ai-url' : 'ai-model')).focus(); return;
  }
  // update the key line first, then say "Saved", so nobody (or any test) sees the message before the screen is up to date
  const g = await window.a11y.aiGet(); $('ai-key-hint').textContent = g.hasKey ? (g.keyIsSessionOnly ? KEY_HINT.session : KEY_HINT.saved) : KEY_HINT.none; $('ai-key').value = ''; $('ai-remove').disabled = !g.hasKey;
  $('ai-message').textContent = 'Saved.' + (r.note ? ' ' + r.note : ''); announce('Saved.');
});
$('ai-remove').addEventListener('click', async () => { await window.a11y.aiRemoveKey(); $('ai-key-hint').textContent = KEY_HINT.none; $('ai-remove').disabled = true; $('ai-message').textContent = 'Your saved key has been removed.'; announce('Key removed.'); });
$('ai-test').addEventListener('click', async () => {
  $('ai-message').textContent = 'Testing. This makes one tiny request to the provider.';
  const r = await window.a11y.aiTest();
  $('ai-message').textContent = r.ok ? `It worked: ${r.host || 'the provider'} answered. ${r.unverifiedNote}` : `It did not work. ${r.message}`;
  announce($('ai-message').textContent);
});
function showConsent(c) {
  $('consent-who').textContent = `Provider: ${c.provider}${c.host ? ' (' + c.host + ')' : ''}, model: ${c.model}. Up to ${c.maxCalls} requests will be made.`;
  const fill = (id, items) => { const u = $(id); u.textContent = ''; for (const t of items) u.append(el('li', { text: t })); };
  fill('consent-sends', c.sends); fill('consent-not', c.doesNotSend);
  $('consent-cost').textContent = `Estimated cost: about ${c.estimatedCost} in your provider's money (from the prices you typed, so only an estimate). The check stops asking the AI when it reaches your limit of ${c.cap}. The AI's answers are opinions, and are always marked "please confirm".`;
  show('consent');
}
$('consent-no').addEventListener('click', () => show('home'));
$('consent-yes').addEventListener('click', async () => {
  const r = await startWith(true);
  if (!r.ok) { show('home'); showError(r.field, r.error || 'That did not work.'); return; }
  began(r);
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
  const tr = $('res-trend'); const hist = s.history || [];
  tr.hidden = hist.length < 2;
  if (hist.length >= 2) tr.textContent = `Your last ${hist.length} checks of this site found ${hist.map((h) => h.kindsOfProblem).join(', then ')} kinds of problem. These are counts only, and checks of different sizes are not comparable.`;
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
  $('open-checks').hidden = !s.checksAsked;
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
$('open-csv').addEventListener('click', () => act(window.a11y.openCsv(currentDir), 'The spreadsheet is opening.'));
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

// ---------- check problems one by one ----------
let chk = { list: [], i: 0, summary: null };
const chkLabel = () => `Question ${chk.i + 1} of ${chk.list.length}`;
function chkProgressText() {
  const s = chk.summary; if (!s) return '';
  const done = s.fine + s.problem + s.unsure;
  return `${done} of ${s.total} answered.${s.notAsked ? ` The check saw ${s.notAsked} more that it did not ask about.` : ''}`;
}
async function chkShow(i, speak = true) {
  chk.i = Math.max(0, Math.min(chk.list.length - 1, i));
  const c = chk.list[chk.i];
  $('chk-q').textContent = c.question;
  const box = $('chk-pics'); box.textContent = '';
  $('chk-where').textContent = `${chkLabel()}. Seen on ${c.pages.length} page${c.pages.length === 1 ? '' : 's'}.`;
  for (const r of ['yes', 'no', 'unsure']) $('chk-' + r).checked = c.answer === r;
  $('chk-notes').value = c.notes || '';
  $('chk-prev').disabled = chk.i === 0;
  $('chk-next').textContent = chk.i === chk.list.length - 1 ? 'Finish' : 'Next';
  $('chk-progress').textContent = chkProgressText();
  const pics = await window.a11y.getCheckPicture({ dir: currentDir, id: c.id });
  if (chk.list[chk.i] !== c) return;   // the person moved on while it loaded
  for (const p of pics) box.append(el('figure', {}, p.label && p.label !== 'normal' ? el('figcaption', { text: `Shown ${p.label}` }) : '', el('img', { src: p.uri, alt: c.describe + (p.label && p.label !== 'normal' ? ` Shown ${p.label}.` : '') })));
  if (speak) { $('chk-q').focus(); announce(`${chkLabel()}. ${c.question}`); }
}
async function openChecks() {
  const data = await window.a11y.getChecks(currentDir);
  chk = { list: data.checks, i: 0, summary: data.summary };
  $('chk-message').textContent = '';
  $('chk-empty').hidden = data.checks.length > 0;
  $('chk-card').hidden = data.checks.length === 0;
  show('checks');
  if (data.checks.length) { const first = Math.max(0, data.checks.findIndex((c) => !c.answer)); await chkShow(first, false); $('h-checks').focus(); }
}
async function chkSave(patch) {
  const c = chk.list[chk.i];
  const r = await window.a11y.setCheck({ dir: currentDir, id: c.id, ...patch });
  Object.assign(c, patch);
  chk.summary = r.summary;
  $('chk-progress').textContent = chkProgressText();
  announce('Saved. ' + chkProgressText());
}
for (const r of ['yes', 'no', 'unsure']) $('chk-' + r).addEventListener('change', () => chkSave({ answer: r }));
$('chk-notes').addEventListener('change', () => chkSave({ notes: $('chk-notes').value }));
$('chk-prev').addEventListener('click', () => chkShow(chk.i - 1));
$('chk-next').addEventListener('click', async () => {
  if (chk.i === chk.list.length - 1) { $('chk-message').textContent = `That was the last question. ${chkProgressText()} Choose "Add my answers to the report" to put them in the report.`; announce($('chk-message').textContent); return; }
  await chkShow(chk.i + 1);
});
$('chk-update').addEventListener('click', async () => {
  $('chk-message').textContent = 'Updating the report';
  await window.a11y.rebuildReport(currentDir);
  $('chk-message').textContent = 'Done. Your answers are in the report under "Confirmed by a person". Open the full report from your results.';
});
$('chk-back').addEventListener('click', async () => showResults(await window.a11y.summary(currentDir)));
$('open-checks').addEventListener('click', openChecks);

// ---------- feedback ----------
function currentScreen() { return (SCREENS.find((n) => !$('screen-' + n).hidden)) || 'home'; }
$('open-feedback').addEventListener('click', async () => {
  const here = currentScreen();
  if (here !== 'feedback') cameFrom = here === 'progress' ? 'progress' : here;
  for (const id of ['fb-mood', 'fb-text']) { $(id + '-error').hidden = true; $(id + '-error').textContent = ''; }
  $('fb-message').textContent = '';
  show('feedback');
});
$('open-help').addEventListener('click', () => { const here = currentScreen(); if (here !== 'help' && here !== 'feedback') cameFrom = here; show('help'); });
$('help-back').addEventListener('click', () => show(cameFrom));
$('help-feedback').addEventListener('click', () => $('open-feedback').click());
$('fb-back').addEventListener('click', () => show(cameFrom === 'feedback' ? 'home' : cameFrom));
$('fb-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const mood = (document.querySelector('input[name=mood]:checked') || {}).value;
  const r = await window.a11y.saveFeedback({ mood, text: $('fb-text').value, wasTrying: $('fb-trying').value, includeHost: $('fb-host').checked });
  if (!r.ok) { const e = $(r.field + '-error'); e.textContent = r.error; e.hidden = false; (r.field === 'fb-mood' ? $('fb-worked') : $('fb-text')).focus(); return; }
  $('fb-message').textContent = `Saved. The file is "${r.file.split(/[\\/]/).pop()}" in the Feedback folder, which has been opened for you. Please send that file to whoever gave you the app.`;
  announce('Your feedback file is saved.');
  $('fb-text').value = ''; $('fb-trying').value = '';
});

// ---------- start ----------
window.a11y.info().then((i) => { appVersion = i.version; $('ver').textContent = `Alpha version ${i.version}`; document.title = document.title + ` (Alpha ${i.version})`; });
offEvent = window.a11y.onEvent(onEvent);
updateEstimate();
loadRuns().then(() => { $('h-home').focus(); });
