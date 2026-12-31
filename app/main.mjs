// Desktop app: the window, and the handful of things the page is allowed to ask for.
// Test switches (used only by evals/app.mjs): A11Y_APP_TEST=1, A11Y_RUNS_DIR, A11Y_TEST_PHOTO.
import { app, BrowserWindow, ipcMain, dialog, shell, Menu, safeStorage } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runAudit, TOOL_VERSION } from '../engine/index.mjs';
import { writeResults, rebuildReport } from '../engine/output.mjs';
import { topThree, compareRuns } from '../engine/plain.mjs';
import { generateSession } from '../session/generate.mjs';
import { saveSession, loadSession, setStep, progress, attachPhoto, setCheck, checkSummary } from '../session/store.mjs';
import { normaliseAddress } from './address.mjs';
import os from 'node:os';
import { createKeystore } from './keystore.mjs';
import { createLog, buildFeedback, runNumbers, MOODS } from './feedback.mjs';
import { createProvider, REASON_TEXT } from '../engine/ai/provider.mjs';
import { describeConsent } from '../engine/ai/consent.mjs';
import { estimateCost, estimateTokens } from '../engine/ai/cost.mjs';
import { SERVICES, keyId } from '../engine/ai/services.mjs';
import { normaliseSaved, validateChoice, effectiveSettings } from '../engine/ai/setup.mjs';
import { listOnlineModels } from '../engine/ai/models.mjs';
import { ollamaStatus, localModels, modelSizes, pullModel, PULL_TEXT, RECOMMENDED, LOCAL_URL, INSTALL_URL } from '../engine/ai/ollama.mjs';
import { selfCheck, selfCheckText } from '../engine/ai/selfcheck.mjs';
import { runFolderName, inside, listRuns, previousRun, summaryFor, buildHistory } from './runs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.join(here, 'ui');
const TEST = process.env.A11Y_APP_TEST === '1';
if (TEST || process.env.A11Y_NO_SANDBOX) app.commandLine.appendSwitch('no-sandbox');
// the app's own test run keeps its settings and keys in a folder of its own, so it never reads or changes a real person's
if (TEST && process.env.A11Y_TEST_USERDATA) app.setPath('userData', process.env.A11Y_TEST_USERDATA);
const runsRoot = TEST && process.env.A11Y_RUNS_DIR ? process.env.A11Y_RUNS_DIR : path.join(app.getPath('documents'), 'Accessibility Checks');
const SIZES = { quick: 10, standard: 50, thorough: 150 };
// how many pages also get the heavier visual pass (zoom, colours, contrast over pictures, picture text)
const SIGHT = { quick: 3, standard: 10, thorough: 25 };
// how many pages get the listening and flashing pass, and how many recordings are listened to in all
const HEARING = { quick: 2, standard: 6, thorough: 15 };
const MEDIA = { quick: 1, standard: 3, thorough: 6 };
// how many single-element questions (can you read this text? does this description match?) are saved for a person to answer
const CHECKS = { quick: 10, standard: 30, thorough: 60 };

// AI settings: everything except the key lives in a plain settings file; the key is encrypted by the operating system.
// In the test run only, a fake encryptor stands in, because a virtual display has no key store.
const fakeSafe = { isEncryptionAvailable: () => true, encryptString: (t) => Buffer.from([...Buffer.from(t)].reverse()), decryptString: (b) => Buffer.from([...b].reverse()).toString() };
const keystore = createKeystore(path.join(app.getPath('userData'), 'ai'), TEST && process.env.A11Y_TEST_SAFESTORAGE === '1' ? fakeSafe : safeStorage);
const sessionKeys = new Map(); // keys this computer could not protect, kept for this session only and never written anywhere
// Where Ollama is. Only the app's own test run may point this elsewhere (at a stand-in), and it must still be on this computer.
const AI_CALLS = { quick: 10, standard: 30, thorough: 80 };
const OLLAMA_BASE = (TEST && process.env.A11Y_TEST_OLLAMA_URL) || LOCAL_URL;
const REGISTRY_BASE = (TEST && process.env.A11Y_TEST_REGISTRY_URL) || undefined;
async function aiSaved() { return normaliseSaved(await keystore.loadSettings()); }
// Keys by the service and address they were saved for. A key is only ever found under its own id.
async function keyLookup() {
  const m = new Map();
  for (const id of await keystore.idsWithKeys()) m.set(id, await keystore.loadKey(id));
  for (const [id, k] of sessionKeys) m.set(id, k);
  return { get: (id) => m.get(id) || null };
}
const typicalCall = estimateTokens({ system: 'x'.repeat(900), user: 'x'.repeat(200), images: [1, 2] }, 300);

const log = createLog();
log.add('app', `started, version ${TOOL_VERSION}`);
let lastRun = null; // { host, numbers } for the most recent finished check, kept in memory only
let win = null;
let current = null; // { ac, dir } while a check is running

const send = (payload) => {
  if (payload && ['finished', 'error', 'log'].includes(payload.type)) log.add(payload.type, payload.message || (payload.empty ? 'finished with no pages' : 'finished'));
  if (win && !win.isDestroyed()) win.webContents.send('audit:event', payload); };

// Only our own page may call in, and only with folders inside the results folder.
function guard(e) {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(pathToFileURL(uiDir).href)) throw new Error('Request not allowed.');
}
function dirArg(root, dir) {
  if (typeof dir !== 'string' || !inside(root, dir)) throw new Error('That folder is not one of your results folders.');
  return path.resolve(dir);
}
const plainError = (err) => (err && err.code === 'NO_BROWSER'
  ? 'We could not find a web browser to use. Please install Google Chrome or Microsoft Edge and try again.'
  : `Something went wrong: ${err && err.message ? err.message : err}`);

function createWindow() {
  win = new BrowserWindow({
    width: 1000, height: 820, minWidth: 360, minHeight: 480, show: !TEST || process.env.A11Y_SHOW === '1',
    title: 'Website Accessibility Check', icon: path.join(here, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (ev) => ev.preventDefault());
  win.loadFile(path.join(uiDir, 'index.html'));
  // The app must be easy to zoom for the people who use it: keep the standard zoom keys.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ role: 'quit' }] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
  ]));
}

ipcMain.handle('app:info', (e) => { guard(e); return { version: TOOL_VERSION, alpha: /alpha|0\./.test(TOOL_VERSION), platform: process.platform, runsRoot, test: TEST }; });

ipcMain.handle('audit:start', async (e, { address, size, consent, useAi, aiConsent } = {}) => {
  guard(e);
  // Mistakes are reported in the order the fields appear on the screen, so focus moves top to bottom.
  const a = normaliseAddress(address);
  if (!a.ok) return { ok: false, field: 'address', error: a.error };
  const maxPages = SIZES[size];
  if (!maxPages) return { ok: false, field: 'size', error: 'Please choose how thorough the check should be.' };
  if (!consent) return { ok: false, field: 'consent', error: 'Please tick the box to confirm you own this website or have permission to test it.' };
  if (current) return { ok: false, error: 'A check is already running.' };
  let ai = null;
  if (useAi) {
    const eff = effectiveSettings(await aiSaved(), await keyLookup(), { localUrl: OLLAMA_BASE });
    if (!eff.ok) return { ok: false, field: 'ai', error: eff.problem };
    if (eff.where === 'local') {
      const st = await ollamaStatus(OLLAMA_BASE);
      if (!st.running) return { ok: false, field: 'ai', error: 'Ollama is not running on this computer. Start it, or change the AI settings.' };
      const lm = await localModels(OLLAMA_BASE);
      if (!lm.models.some((m) => m.id === eff.settings.model)) return { ok: false, field: 'ai', error: 'The model you chose is not on this computer (or cannot read pictures). Open the AI settings and choose or download one.' };
    }
    const st = eff.settings;
    const plan = { maxCalls: AI_CALLS[size], cap: st.cap, estimatedCost: st.costKnown ? Math.round(AI_CALLS[size] * estimateCost(typicalCall, st.prices) * 10000) / 10000 : 0 };
    if (!aiConsent) return { ok: false, needConsent: true, consent: describeConsent(st, plan) };
    ai = { enabled: true, settings: st, consent: { accepted: true, provider: st.kind, model: st.model, at: new Date().toISOString() }, cap: st.cap, maxCalls: AI_CALLS[size], cacheDir: path.join(app.getPath('userData'), 'ai', 'cache') };
  }
  const host = new URL(a.url).host;
  // two checks of one site in the same minute must not share a folder, or the second would overwrite the first
  const base = path.join(runsRoot, runFolderName(host));
  let dir = base;
  for (let n = 2; await fs.access(dir).then(() => true, () => false); n++) dir = `${base}-${n}`;
  await fs.mkdir(dir, { recursive: true });
  const ac = new AbortController();
  current = { ac, dir };
  log.add('run', `started, size ${size}${ai ? ', AI on' : ''}`);
  (async () => {
    try {
      const results = await runAudit({ target: a.url, maxPages, sitemap: true, concurrency: 2, screenshots: true, senses: { reading: true, sight: SIGHT[size], hearing: HEARING[size], media: MEDIA[size], checks: CHECKS[size] }, signal: ac.signal, ai }, send);
      if (results.pages.length === 0) {
        await fs.rm(dir, { recursive: true, force: true });
        send({ type: 'finished', empty: true, message: results.cancelled ? 'The check was stopped before any page was checked.' : 'No pages could be checked. Please check the address and your internet connection.' });
        return;
      }
      const prev = await previousRun(runsRoot, host, dir);
      const comparison = prev ? compareRuns(prev, results) : null;
      lastRun = { host, numbers: runNumbers({ ...results, crawl: results.crawl }) };
      log.add('run', `finished: ${results.pages.length} pages`);
      const consent_ = { ownerConfirmed: true, at: new Date().toISOString() };
      await writeResults(dir, results, { comparison, consent: consent_, history: buildHistory(prev, results, comparison) });
      await saveSession(path.join(dir, 'session.json'), generateSession(results));
      const saved = JSON.parse(await fs.readFile(path.join(dir, 'results.json'), 'utf8'));
      send({ type: 'finished', dir, summary: summaryFor(saved, topThree) });
    } catch (err) {
      send({ type: 'error', message: plainError(err) });
    } finally { current = null; }
  })();
  return { ok: true, dir };
});

const gb = (b) => Math.round((b / 1e9) * 10) / 10;
async function computerInfo() {
  let freeGb = null;
  try { const st = await fs.statfs(os.homedir()); freeGb = gb(st.bavail * st.bsize); } catch { /* unknown */ }
  return { memoryGb: gb(os.totalmem()), freeDiskGb: freeGb };
}
ipcMain.handle('ai:get', async (e) => {
  guard(e);
  const legacyKeyDropped = await keystore.dropLegacyKey();
  return {
    saved: await aiSaved(), canSaveKey: keystore.available(), legacyKeyDropped,
    services: Object.entries(SERVICES).map(([id, sv]) => ({ id, label: sv.label, keyUrl: sv.keyUrl, keyWhere: sv.keyWhere, needsAddress: !!sv.needsAddress, defaultBase: sv.baseUrl })),
    computer: await computerInfo(), installUrl: INSTALL_URL,
  };
});
// Is there a key saved (or held for this session) for exactly this service and address?
ipcMain.handle('ai:keystatus', async (e, { service, baseUrl } = {}) => {
  guard(e);
  const id = keyId(service, baseUrl);
  return { has: !!(await keyLookup()).get(id), sessionOnly: sessionKeys.has(id) && !(await keystore.hasKey(id)) };
});
ipcMain.handle('ai:save', async (e, { choice, key } = {}) => {
  guard(e);
  const v = validateChoice(choice);
  if (!v.ok) return v;
  await keystore.saveSettings(v.saved);
  let note = '';
  if (v.saved.where === 'online' && key && String(key).trim()) {
    const id = keyId(v.saved.online.service, v.saved.online.baseUrl);
    const r = await keystore.saveKey(id, key);
    if (r.ok) sessionKeys.delete(id); else { sessionKeys.set(id, String(key).trim()); note = r.reason + ' It will be used until you close the app.'; }
  }
  return { ok: true, note };
});
ipcMain.handle('ai:removeKey', async (e, { service, baseUrl } = {}) => { guard(e); const id = keyId(service, baseUrl); sessionKeys.delete(id); await keystore.removeKey(id); return { ok: true }; });
// The list of models an online service offers. The key typed on the screen is used for this one request only.
ipcMain.handle('ai:models', async (e, { service, baseUrl, key } = {}) => {
  guard(e);
  const apiKey = (key && String(key).trim()) || (await keyLookup()).get(keyId(service, baseUrl)) || '';
  return listOnlineModels({ service, baseUrl, apiKey });
});
// What Ollama (the program that runs a model on this computer) is doing: running or not, which models are already here,
// and the download size of each model we recommend, asked of Ollama's library.
ipcMain.handle('ollama:status', async (e) => {
  guard(e);
  const [st, sizes, computer] = await Promise.all([ollamaStatus(OLLAMA_BASE), modelSizes(RECOMMENDED.map((r) => r.id), { registry: REGISTRY_BASE }), computerInfo()]);
  const lm = st.running ? await localModels(OLLAMA_BASE) : { models: [], hidden: { cloud: 0, noVision: 0 } };
  lastSizes = Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, v.bytes]));
  const have = new Set(lm.models.map((m) => m.id));
  return { running: st.running, version: st.version || null, models: lm.models, hidden: lm.hidden, installUrl: INSTALL_URL, computer,
    recommended: RECOMMENDED.map((r) => ({ ...r, sizeBytes: (sizes[r.id] && sizes[r.id].bytes) || r.sizeBytes, sizeFromLibrary: !!(sizes[r.id] && sizes[r.id].fromLibrary), downloaded: have.has(r.id) })) };
});
let currentPull = null;
let lastSizes = {};   // download sizes most recently asked of Ollama's library, so the progress bar knows the real total
const sendPull = (payload) => { if (win && !win.isDestroyed()) win.webContents.send('ai:pull', payload); };
ipcMain.handle('ollama:pull', async (e, { model } = {}) => {
  guard(e);
  if (!RECOMMENDED.some((r) => r.id === model)) return { ok: false, error: 'That model is not on the list.' };
  if (currentPull) return { ok: false, error: 'A download is already running.' };
  const ac = new AbortController(); currentPull = { ac, model };
  log.add('ai', 'local model download started');
  (async () => {
    const r = await pullModel({ base: OLLAMA_BASE, model, expectedTotal: lastSizes[model] || (RECOMMENDED.find((x) => x.id === model) || {}).sizeBytes || 0, signal: ac.signal, onProgress: (p) => sendPull({ type: 'progress', model, ...p }) });
    currentPull = null;
    log.add('ai', `local model download ${r.ok ? 'finished' : 'ended: ' + r.reason}`);
    sendPull({ type: 'done', model, ok: r.ok, reason: r.reason || null, text: r.ok ? 'The model is ready.' : (PULL_TEXT[r.reason] || PULL_TEXT.failed) });
  })();
  return { ok: true };
});
ipcMain.handle('ollama:cancel', (e) => { guard(e); if (currentPull) currentPull.ac.abort(); return { ok: true }; });

// One tiny request to see whether the settings work, with a small picture so we also learn whether the model can see it.
// This is the only live path that the app's own tests cannot check against a real service.
ipcMain.handle('ai:test', async (e) => {
  guard(e);
  const eff = effectiveSettings(await aiSaved(), await keyLookup(), { localUrl: OLLAMA_BASE });
  if (!eff.ok) return { ok: false, reason: 'not-configured', message: eff.problem };
  if (eff.where === 'local') {
    const st = await ollamaStatus(OLLAMA_BASE);
    if (!st.running) return { ok: false, reason: 'unreachable', message: 'Ollama is not running on this computer. Start it and try again.' };
  }
  const provider = createProvider({ ...eff.settings, timeoutMs: eff.where === 'local' ? 240000 : 30000 });
  const r = await selfCheck(provider);
  if (!r.ok) return { ok: false, reason: r.reason, message: (REASON_TEXT[r.reason] || 'The test did not work.') + (r.reason === 'malformed' ? ' The model did not answer in the form this check needs, so it is not suitable.' : '') };
  return { ok: true, where: eff.where, sawPicture: r.sawPicture, judgedRight: r.judgedRight, message: selfCheckText(r, eff.where) };
});

ipcMain.handle('audit:stop', (e) => { guard(e); log.add('run', 'stop pressed'); if (current) current.ac.abort(); return { ok: true }; });
ipcMain.handle('runs:list', async (e) => { guard(e); return listRuns(runsRoot); });
ipcMain.handle('runs:summary', async (e, dir) => {
  guard(e);
  const d = dirArg(runsRoot, dir);
  return summaryFor(JSON.parse(await fs.readFile(path.join(d, 'results.json'), 'utf8')), topThree);
});

const openPath = async (p) => { if (TEST) return { ok: true, path: p }; const err = await shell.openPath(p); return err ? { ok: false, error: err } : { ok: true, path: p }; };
// The "hear a page read aloud" screen: the list of pages, and the lines for one page, from the saved results.
ipcMain.handle('reading:pages', async (e, dir) => {
  guard(e);
  const r = JSON.parse(await fs.readFile(path.join(dirArg(runsRoot, dir), 'results.json'), 'utf8'));
  return r.pages.map((p, index) => ({ index, url: p.url, title: p.title || p.url, lines: p.reading && p.reading.lines ? p.reading.lines.length : 0 })).filter((p) => p.lines > 0);
});
ipcMain.handle('reading:page', async (e, { dir, index } = {}) => {
  guard(e);
  const r = JSON.parse(await fs.readFile(path.join(dirArg(runsRoot, dir), 'results.json'), 'utf8'));
  const p = r.pages[index];
  if (!p || !p.reading || !p.reading.lines) throw new Error('No reading for that page.');
  return { title: p.title || p.url, url: p.url, lines: p.reading.lines, truncated: !!p.reading.truncated, total: p.reading.totalLines };
});

// Feedback: one small file the tester can read, saved where they can find it.
ipcMain.handle('feedback:save', async (e, { text, mood, wasTrying, includeHost } = {}) => {
  guard(e);
  if (!MOODS.includes(mood)) return { ok: false, field: 'fb-mood', error: 'Please choose how it went.' };
  if (!String(text || '').trim()) return { ok: false, field: 'fb-text', error: 'Please say a little about what happened.' };
  const dir = path.join(runsRoot, 'Feedback');
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fb = buildFeedback({ version: TOOL_VERSION, platform: process.platform, osRelease: os.release(), log: log.lines(), text, mood, wasTrying,
    numbers: lastRun ? lastRun.numbers : null, includeHost: !!includeHost, host: lastRun ? lastRun.host : null });
  const file = path.join(dir, `feedback-${stamp}.json`);
  await fs.writeFile(file, JSON.stringify(fb, null, 2));
  log.add('feedback', 'saved');
  await openPath(dir);
  return { ok: true, file, dir };
});
ipcMain.handle('feedback:preview', async (e) => { guard(e); return { lines: log.size(), hasRun: !!lastRun, host: lastRun ? lastRun.host : null }; });
ipcMain.handle('report:open', async (e, dir) => { guard(e); return openPath(path.join(dirArg(runsRoot, dir), 'report.html')); });
ipcMain.handle('csv:open', async (e, dir) => { guard(e); const f = path.join(dirArg(runsRoot, dir), 'issues.csv'); if (!(await fs.access(f).then(() => true, () => false))) return { ok: false, error: 'This check was made by an older version and has no spreadsheet. Run the check again to get one.' }; return openPath(f); });
ipcMain.handle('folder:open', async (e, dir) => { guard(e); return openPath(dirArg(runsRoot, dir)); });
ipcMain.handle('link:open', async (e, url) => {
  guard(e);
  let u; try { u = new URL(url); } catch { return { ok: false }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false };
  if (!TEST) await shell.openExternal(u.href);
  return { ok: true, url: u.href };
});

// PDF is printed from the finished report by the app's own browser, so nothing extra has to be installed.
ipcMain.handle('report:pdf', async (e, dir) => {
  guard(e);
  const d = dirArg(runsRoot, dir);
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await pdfWin.loadFile(path.join(d, 'report.html'));
    const data = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: 'A4', generateTaggedPDF: true, generateDocumentOutline: true });
    const file = path.join(d, 'report.pdf');
    await fs.writeFile(file, data);
    return { ok: true, path: file };
  } finally { pdfWin.destroy(); }
});

// Two requests that both read the session file, change it and write it back must not overlap: the later write would wipe
// out the earlier change (a note typed at the moment a picture was attached would vanish). Changes to one file go one at a time.
const queues = new Map();
function inOrder(key, task) {
  const run = (queues.get(key) || Promise.resolve()).catch(() => {}).then(task);
  queues.set(key, run);
  run.catch(() => {}).finally(() => { if (queues.get(key) === run) queues.delete(key); });
  return run;
}

ipcMain.handle('session:get', async (e, dir) => {
  guard(e);
  const s = await loadSession(path.join(dirArg(runsRoot, dir), 'session.json'));
  return s ? { session: s, progress: progress(s) } : null;
});
ipcMain.handle('session:set', async (e, { dir, id, result, notes } = {}) => {
  guard(e);
  const file = path.join(dirArg(runsRoot, dir), 'session.json');
  return inOrder(file, async () => {
    const s = setStep(await loadSession(file), id, { result, notes });
    await saveSession(file, s);
    return { session: s, progress: progress(s) };
  });
});
ipcMain.handle('session:photo', async (e, { dir, id } = {}) => {
  guard(e);
  const d = dirArg(runsRoot, dir);
  let src = process.env.A11Y_TEST_PHOTO;
  if (!(TEST && src)) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
    src = r.filePaths[0];
  }
  try {
    const rel = await attachPhoto(d, id, src);
    const file = path.join(d, 'session.json');
    return await inOrder(file, async () => {
      const s = setStep(await loadSession(file), id, { photo: rel });
      await saveSession(file, s);
      return { ok: true, session: s, progress: progress(s) };
    });
  } catch (err) { return { ok: false, error: err.message }; }
});

// One-element questions. The list comes without pictures; each picture is fetched when its question is shown.
ipcMain.handle('checks:get', async (e, dir) => {
  guard(e);
  const session = await loadSession(path.join(dirArg(runsRoot, dir), 'session.json'));
  const checks = (session && session.checks) || [];
  return { checks: checks.map(({ id, type, question, describe, pages, answer, notes, text, alt, selector }) => ({ id, type, question, describe, pages, answer, notes, text, alt, selector })), summary: checkSummary(session || {}, { seen: session && session.checksSeen }) };
});
ipcMain.handle('checks:picture', async (e, { dir, id } = {}) => {
  guard(e);
  const d = dirArg(runsRoot, dir);
  const session = await loadSession(path.join(d, 'session.json'));
  const c = ((session && session.checks) || []).find((x) => x.id === id);
  if (!c) throw new Error('No such question.');
  const out = [];
  for (const f of c.files || []) {
    const full = path.join(d, f.file);
    if (!inside(d, full)) continue;   // a picture must be inside the results folder
    try { out.push({ label: f.label, uri: 'data:image/jpeg;base64,' + (await fs.readFile(full)).toString('base64') }); } catch { /* missing picture */ }
  }
  return out;
});
ipcMain.handle('checks:set', async (e, { dir, id, answer, notes } = {}) => {
  guard(e);
  const file = path.join(dirArg(runsRoot, dir), 'session.json');
  return inOrder(file, async () => {
    const s = setCheck(await loadSession(file), id, { answer, notes });
    await saveSession(file, s);
    return { ok: true, summary: checkSummary(s, { seen: s.checksSeen }) };
  });
});
ipcMain.handle('report:rebuild', async (e, dir) => {
  guard(e);
  const d = dirArg(runsRoot, dir);
  const session = await loadSession(path.join(d, 'session.json'));
  const anyDone = session && ((session.steps || []).some((s) => s.result) || (session.checks || []).some((c) => c.answer));
  await rebuildReport(d, { session: anyDone ? session : null });
  return { ok: true };
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (current) current.ac.abort(); app.quit(); });
