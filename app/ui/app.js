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
for (const r of document.querySelectorAll('input[name=size]')) r.addEventListener('change', updateEstimate);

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
// Two clear choices: on this computer (through Ollama), or an online service picked by name. Technical details are filled in or tucked under Advanced.
let aiInfo = null;            // what the app knows: services, saved choice, computer
let aiOllama = null;          // last look at Ollama
let aiModels = [];            // models fetched from the online service
const bytesText = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const AI_ERRORS = ['ai-where', 'ai-service', 'ai-url', 'ai-model'];
function clearAiErrors() { for (const id of AI_ERRORS) { const e = $(id + '-error'); e.hidden = true; e.textContent = ''; } }
function showAiError(field, text) { const e = $(field + '-error'); if (!e) { $('ai-message').textContent = text; return; } e.textContent = text; e.hidden = false; announce(text); }
const whereChosen = () => (document.querySelector('input[name=aiwhere]:checked') || {}).value || null;

function homeAiNote(saved) {
  $('use-ai-now').textContent = saved && saved.where === 'local' ? 'Currently set to run on this computer, so nothing leaves it. '
    : saved && saved.where === 'online' ? `Currently set to use an online service (${(aiInfo.services.find((x) => x.id === saved.online.service) || {}).label || 'online'}), so pictures and text are sent to it. `
      : 'Not set up yet. ';
}

function fillServices() {
  const sel = $('ai-service'); sel.textContent = '';
  for (const sv of aiInfo.services) sel.append(el('option', { value: sv.id, text: sv.label }));
}
const currentService = () => aiInfo.services.find((x) => x.id === $('ai-service').value) || aiInfo.services[0];
const chosenModel = () => ($('ai-model-typed').checked ? $('ai-model').value.trim() : ($('ai-model-select').value || ''));
const currentAddress = () => $('ai-url').value.trim();

async function refreshKeyHint() {
  const sv = currentService();
  const st = await window.a11y.aiKeyStatus({ service: sv.id, baseUrl: currentAddress() });
  $('ai-key-hint').textContent = (st.has ? (st.sessionOnly ? 'A key is held for this session only, because this computer could not protect a saved one. ' : 'A key for this service is already saved on this computer, protected by Windows. Paste a new one only to replace it. ') : 'No key saved for this service yet. ')
    + `You get a key from ${sv.keyWhere}.`;
  $('ai-remove').disabled = !st.has;
  $('ai-key-where').hidden = !sv.keyUrl;
  $('ai-url').placeholder = sv.defaultBase || 'https://...';
  return st;
}
function showModelChoices(models, selected) {
  aiModels = models;
  const sel = $('ai-model-select'); sel.textContent = '';
  for (const m of models) sel.append(el('option', { value: m.id, text: m.label + (m.vision === true ? ' (reads pictures)' : m.vision === false ? ' (cannot read pictures)' : '') }));
  if (selected && !models.some((m) => m.id === selected)) sel.append(el('option', { value: selected, text: selected }));
  if (selected) sel.value = selected;
  $('ai-model-pick').hidden = models.length === 0 && !selected;
}
function modelTyped(on) {
  $('ai-model').hidden = !on; $('ai-model-label').hidden = !on; $('ai-model-hint').hidden = !on; $('ai-model-pick').hidden = on || (!aiModels.length && !$('ai-model-select').options.length);
}
async function loadModels(quiet) {
  const sv = currentService();
  $('ai-models-status').textContent = 'Asking the service for its models';
  const r = await window.a11y.aiModels({ service: sv.id, baseUrl: currentAddress(), key: $('ai-key').value });
  if (r.ok) {
    showModelChoices(r.models, chosenModel());
    $('ai-models-status').textContent = `${r.models.length} models found. Models marked "reads pictures" are the ones this check needs; others may not work.`;
    if (!$('ai-model-typed').checked) modelTyped(false);
  } else {
    $('ai-models-status').textContent = r.message;
    if (!quiet) { $('ai-model-typed').checked = true; modelTyped(true); }
  }
  if (!quiet) announce($('ai-models-status').textContent);
}

// ---- on this computer ----
function renderLocal() {
  const o = aiOllama, ready = $('ai-local-ready'), inst = $('ai-local-install');
  if (!o) { $('ai-local-status').textContent = 'Looking for Ollama'; return; }
  inst.hidden = o.running; ready.hidden = !o.running;
  $('ai-local-status').textContent = o.running ? `Ollama is running on this computer (version ${o.version || 'unknown'}).` : 'Ollama was not found on this computer. It is either not installed yet or not running.';
  if (!o.running) return;
  const saved = aiInfo.saved.local.model;
  const list = $('ai-local-have-list'); list.textContent = '';
  if (!o.models.length) list.append(el('p', { text: 'None yet. Download one below.' }));
  for (const m of o.models) {
    const id = 'ai-lm-' + m.id.replace(/[^a-z0-9]/gi, '_');
    const inp = el('input', { type: 'radio', id, name: 'ai-local-model', value: m.id });
    if (m.id === saved || (!saved && o.models.length === 1)) inp.checked = true;
    list.append(el('p', { class: 'radio' }, inp, el('label', { for: id, text: `${m.id}${m.sizeBytes ? ' (' + bytesText(m.sizeBytes) + ')' : ''}` })));
  }
  const hid = $('ai-local-hidden'); const hs = [];
  if (o.hidden.cloud) hs.push(`${o.hidden.cloud} Ollama cloud model${o.hidden.cloud === 1 ? ' is' : 's are'} left out, because ${o.hidden.cloud === 1 ? 'it runs' : 'they run'} on another company's computers and would send your data away`);
  if (o.hidden.noVision) hs.push(`${o.hidden.noVision} downloaded model${o.hidden.noVision === 1 ? '' : 's'} left out because ${o.hidden.noVision === 1 ? 'it cannot' : 'they cannot'} read pictures`);
  hid.hidden = !hs.length; hid.textContent = hs.join('. ') + (hs.length ? '.' : '');
  const c = o.computer;
  $('ai-computer').textContent = `Each model below can read pictures. The size is what is downloaded and kept on this computer. Smaller models are not offered, because the ones we tried could not follow the instructions this check needs. After a download, choose "Test it".${c.memoryGb ? ` This computer has about ${c.memoryGb} GB of memory` : ''}${c.freeDiskGb != null ? ` and about ${c.freeDiskGb} GB of free space.` : '.'} Without a powerful graphics card a model can be slow: in one test on an ordinary computer each request took around half a minute, which would add about 5 minutes to a Quick check, 15 to a Standard check and 40 or more to a Thorough check.`;
  const ul = $('ai-recommended'); ul.textContent = '';
  for (const r of o.recommended) {
    const enough = !c.memoryGb || c.memoryGb >= r.memoryGb;
    const b = el('button', { type: 'button', text: r.downloaded ? 'Downloaded' : `Download (${bytesText(r.sizeBytes)})` });
    b.disabled = !!r.downloaded || !!pulling;
    b.setAttribute('aria-label', r.downloaded ? `${r.name} is already downloaded` : `Download ${r.name}, ${bytesText(r.sizeBytes)}`);
    b.addEventListener('click', () => startPull(r));
    ul.append(el('li', { class: 'card' }, el('h4', { text: `${r.name}${r.tag ? ' (' + r.tag + ')' : ''}` }),
      el('p', { text: `${bytesText(r.sizeBytes)} to download${r.sizeFromLibrary ? '' : ' (about)'}. Needs about ${r.memoryGb} GB of memory. ${r.note}` }),
      enough ? '' : el('p', { class: 'hint', text: `This computer has less memory than this model needs (${c.memoryGb} GB), so it may be very slow or fail.` }), b));
  }
}
async function loadOllama() {
  $('ai-local-status').textContent = 'Looking for Ollama';
  aiOllama = await window.a11y.ollamaStatus();
  renderLocal();
}
let pulling = null;
function startPull(r) {
  if (pulling) return;
  pulling = r.id;
  $('ai-pull').hidden = false; $('ai-pull-label').textContent = `Downloading ${r.name} (${bytesText(r.sizeBytes)})`;
  $('ai-pull-bar').value = 0; $('ai-pull-text').textContent = 'Starting. Please keep the app open.';
  for (const b of $('ai-recommended').querySelectorAll('button')) b.disabled = true;
  announce(`Downloading ${r.name}.`);
  window.a11y.pullModel({ model: r.id }).then((res) => { if (!res.ok) { pulling = null; $('ai-pull-text').textContent = res.error; renderLocal(); } });
  $('ai-pull-cancel').focus();
}
window.a11y.onPullEvent((ev) => {
  if (ev.type === 'progress') {
    $('ai-pull-bar').value = ev.percent;
    $('ai-pull-text').textContent = ev.total ? `${bytesText(ev.completed)} of ${bytesText(ev.total)} (${ev.percent}%)` : (ev.status || 'Working');
    if (ev.percent % 25 === 0 && ev.percent > 0) announce(`${ev.percent} per cent downloaded.`);
  } else if (ev.type === 'done') {
    pulling = null;
    $('ai-pull-text').textContent = ev.text;
    announce(ev.text);
    if (ev.ok) { aiInfo.saved.local.model = ev.model; }
    loadOllama().then(() => { if (ev.ok) { const rb = document.querySelector(`input[name=ai-local-model][value="${CSS.escape(ev.model)}"]`); if (rb) rb.checked = true; $('ai-pull').hidden = true; $('ai-message').textContent = `${ev.model} is ready. Choose Save to use it.`; } });
  }
});
$('ai-pull-cancel').addEventListener('click', async () => { $('ai-pull-text').textContent = 'Stopping'; await window.a11y.cancelPull(); });
$('ai-ollama-open').addEventListener('click', () => window.a11y.openLink(aiInfo.installUrl));
$('ai-ollama-recheck').addEventListener('click', () => loadOllama());

// ---- the screen ----
function applyWhere() {
  const w = whereChosen();
  $('ai-local').hidden = w !== 'local'; $('ai-online').hidden = w !== 'online';
  $('ai-remove').hidden = w !== 'online';
  if (w === 'local' && !aiOllama) loadOllama();
}
async function openAi() {
  clearAiErrors(); $('ai-message').textContent = ''; $('ai-key').value = '';
  aiInfo = await window.a11y.aiGet();
  const sv = aiInfo.saved;
  fillServices();
  // the recommended choice is local, but nothing is preselected for someone who has not chosen yet
  document.querySelectorAll('input[name=aiwhere]').forEach((r) => { r.checked = r.value === sv.where; });
  $('ai-service').value = sv.online.service; $('ai-url').value = sv.online.baseUrl || '';
  $('ai-in').value = sv.prices.inputPerM == null ? '' : String(sv.prices.inputPerM); $('ai-out').value = sv.prices.outputPerM == null ? '' : String(sv.prices.outputPerM); $('ai-cap').value = sv.cap == null ? '' : String(sv.cap);
  aiModels = []; $('ai-model-select').textContent = ''; $('ai-models-status').textContent = '';
  $('ai-model').value = sv.online.model; $('ai-model-typed').checked = false;
  showModelChoices(sv.online.model ? [{ id: sv.online.model, label: sv.online.model, vision: null }] : [], sv.online.model);
  modelTyped(false);
  await refreshKeyHint();
  if (aiInfo.legacyKeyDropped) $('ai-message').textContent = 'A key saved by an older version could not be tied to a service, so it was removed. Please paste your key again.';
  if (sv.where === 'local') { aiOllama = null; }
  applyWhere();
  show('ai');
}
$('open-ai').addEventListener('click', openAi);
$('ai-back').addEventListener('click', async () => { homeAiNote((await window.a11y.aiGet()).saved); show('home'); });
document.querySelectorAll('input[name=aiwhere]').forEach((r) => r.addEventListener('change', applyWhere));
$('ai-service').addEventListener('change', async () => { aiModels = []; $('ai-model-select').textContent = ''; $('ai-model-pick').hidden = true; $('ai-models-status').textContent = ''; $('ai-url').value = ''; await refreshKeyHint(); });
$('ai-url').addEventListener('change', async () => { await refreshKeyHint(); });
$('ai-key-where').addEventListener('click', () => { const sv = currentService(); if (sv.keyUrl) window.a11y.openLink(sv.keyUrl); });
$('ai-load-models').addEventListener('click', () => loadModels(false));
$('ai-model-typed').addEventListener('change', () => { modelTyped($('ai-model-typed').checked); if ($('ai-model-typed').checked && !$('ai-model').value) $('ai-model').value = $('ai-model-select').value || ''; });

function collectChoice() {
  const w = whereChosen();
  const local = (document.querySelector('input[name=ai-local-model]:checked') || {}).value || '';
  return { where: w, local: { model: local }, online: { service: $('ai-service').value, baseUrl: currentAddress(), model: chosenModel() },
    prices: { inputPerM: $('ai-in').value, outputPerM: $('ai-out').value }, cap: $('ai-cap').value };
}
$('ai-form').addEventListener('submit', async (ev) => {
  ev.preventDefault(); clearAiErrors();
  const choice = collectChoice();
  if (choice.where === 'local' && !choice.local.model) { showAiError('ai-model', 'Please choose a model on this computer, or download one.'); return; }
  const r = await window.a11y.aiSave({ choice, key: $('ai-key').value });
  if (!r.ok) {
    showAiError(r.field, r.error);
    const target = { 'ai-where': 'ai-where-local', 'ai-service': 'ai-service', 'ai-url': 'ai-url', 'ai-model': $('ai-model-typed').checked ? 'ai-model' : 'ai-model-select' }[r.field];
    if (r.field === 'ai-url') $('ai-advanced').open = true;
    if (target) $(target).focus(); return;
  }
  aiInfo = await window.a11y.aiGet(); homeAiNote(aiInfo.saved);
  $('ai-key').value = ''; await refreshKeyHint();
  const noPrices = choice.where === 'online' && (choice.prices.inputPerM === '' || choice.prices.outputPerM === '');
  $('ai-message').textContent = 'Saved.' + (r.note ? ' ' + r.note : '') + (noPrices ? ' No prices were entered, so the spending limit cannot count money. The check will be limited by the number of requests instead.' : '');
  announce('Saved.');
});
$('ai-remove').addEventListener('click', async () => { const sv = currentService(); await window.a11y.aiRemoveKey({ service: sv.id, baseUrl: currentAddress() }); await refreshKeyHint(); $('ai-message').textContent = `Your saved key for ${sv.label} has been removed.`; announce('Key removed.'); });
$('ai-test').addEventListener('click', async () => {
  $('ai-message').textContent = 'Testing. This sends one small test picture to the AI. On this computer it can take a minute.';
  announce($('ai-message').textContent);
  const choice = collectChoice();
  // test what is on the screen: save it first
  const r0 = await window.a11y.aiSave({ choice, key: $('ai-key').value });
  if (!r0.ok) { $('ai-message').textContent = ''; showAiError(r0.field, r0.error); return; }
  $('ai-key').value = ''; await refreshKeyHint();
  const r = await window.a11y.aiTest();
  $('ai-message').textContent = r.ok ? r.message : `It did not work. ${r.message}`;
  announce($('ai-message').textContent);
});

function showConsent(c) {
  $('consent-who').textContent = c.local
    ? `The AI runs on this computer (through Ollama), using the model ${c.model}. Up to ${c.maxCalls} requests will be made. No key is used and nothing is paid.`
    : `Service: ${c.service ? (aiInfo && aiInfo.services.find((x) => x.id === c.service) || {}).label || c.service : c.provider} (${c.host}), model: ${c.model}. Up to ${c.maxCalls} requests will be made.`;
  const fill = (id, items) => { const u = $(id); u.textContent = ''; for (const t of items) u.append(el('li', { text: t })); };
  fill('consent-sends', c.sends); fill('consent-not', c.doesNotSend);
  $('consent-to').textContent = c.sendsTo;
  $('consent-cost').textContent = c.local ? "Cost: none. The AI's answers are opinions, and are always marked \"please confirm\"."
    : (c.costKnown === false ? `Cost: not estimated, because no prices were entered, so the cost cannot be counted. The check is limited to ${c.maxCalls} requests instead. The AI's answers are opinions, and are always marked "please confirm".`
      : `Estimated cost: about ${c.estimatedCost} in your service's money (from the prices you typed, so only an estimate). The check stops asking the AI when it reaches your limit${c.cap != null ? ' of ' + c.cap : ''}. The AI's answers are opinions, and are always marked "please confirm".`);
  show('consent');
}
$('consent-no').addEventListener('click', () => show('home'));
$('consent-yes').addEventListener('click', async () => {
  const r = await startWith(true);
  if (!r.ok) { show('home'); showError(r.field, r.error || 'That did not work.'); return; }
  began(r);
});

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
window.a11y.aiGet().then((i) => { aiInfo = i; homeAiNote(i.saved); }).catch(() => {});
window.a11y.info().then((i) => { appVersion = i.version; $('ver').textContent = `Alpha version ${i.version}`; document.title = document.title + ` (Alpha ${i.version})`; });
offEvent = window.a11y.onEvent(onEvent);
updateEstimate();
loadRuns().then(() => { $('h-home').focus(); });
