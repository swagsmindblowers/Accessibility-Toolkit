// Drives the real desktop app (Electron) under a virtual display, the way an owner would:
// type an address, tick the box, run a check, read the results, try the human-testing steps.
// Also checks the app's own screens with axe, by keyboard only, at 200% and 400% zoom, and that the page has no
// access to Node. Run with:  npm run eval:app   (needs xvfb-run on Linux)
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import { startMock } from './tools/mock-provider.mjs';
import { runAudit } from '../engine/index.mjs';
import { writeResults } from '../engine/output.mjs';
import { generateSession } from '../session/generate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'broken-site');
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const axeSource = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');

// ---- the same broken site the other eval uses ----
let port = 0;
const server = http.createServer(async (req, res) => {
  const p = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  try {
    const png = /\.(png|mp3|mp4)$/.test(p);
    let body = await fs.readFile(path.join(root, p));
    if (!png) body = body.toString().replaceAll('__WWW_ORIGIN__', `http://www.localhost:${port}`).replaceAll('__ORIGIN__', `http://localhost:${port}`);
    res.writeHead(200, { 'content-type': p.endsWith('.png') ? 'image/png' : p.endsWith('.mp3') ? 'audio/mpeg' : p.endsWith('.mp4') ? 'video/mp4' : p.endsWith('.xml') ? 'application/xml' : 'text/html' });
    res.end(body);
  } catch { res.writeHead(404); res.end('nope'); }
});
await new Promise((r) => server.listen(0, r));
port = server.address().port;
const ADDRESS = `http://localhost:${port}/`;

const runs = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-app-runs-'));
const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-app-user-'));
const photo = path.join(runs, 'photo.png');
await fs.writeFile(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

let fails = 0; let total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else console.log(`ok   ${name}`); };

// A stand-in for an AI service AND for Ollama (the program that runs a model on this computer). The app's test run is pointed at it.
const aiMock = { server: await startMock(), colour: 'red' };

// A11Y_APP_BINARY=/path/to/packaged/app tests the built app instead of the source tree.
const packaged = process.env.A11Y_APP_BINARY;
const app = await electron.launch({
  executablePath: packaged || electronPath, args: packaged ? ['--no-sandbox'] : [path.join(here, '..', 'app', 'main.mjs'), '--no-sandbox'], timeout: 60000,
  env: { ...process.env, A11Y_APP_TEST: '1', A11Y_NO_SANDBOX: '1', A11Y_RUNS_DIR: runs, A11Y_TEST_PHOTO: photo, A11Y_TEST_SAFESTORAGE: '1', A11Y_TEST_USERDATA: userData, A11Y_TEST_OLLAMA_URL: aiMock.server.base, A11Y_TEST_REGISTRY_URL: aiMock.server.base },
});
const win = await app.firstWindow();
win.setDefaultTimeout(240000);
const sizeWindow = (w, h) => app.evaluate(({ BrowserWindow }, [ww, hh]) => BrowserWindow.getAllWindows()[0].setSize(ww, hh), [w, h]);
const zoom = (f) => app.evaluate(({ BrowserWindow }, ff) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(ff), f);
const visibleScreen = () => win.evaluate(() => [...document.querySelectorAll('main > section')].find((s) => !s.hidden)?.id);
const focusedId = () => win.evaluate(() => document.activeElement && document.activeElement.id);
async function axeCheck(label) {
  await win.evaluate(axeSource);
  const v = await win.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })).violations.map((x) => `${x.id} x${x.nodes.length} ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`));
  check(`${label}: no axe violations`, v.length === 0, v.join(', '));
}
const waitConsent = async () => { try { await win.waitForFunction(() => !document.getElementById('screen-consent').hidden, null, { timeout: 30000 }); } catch (e) { console.log('NO CONSENT SCREEN: screen=' + (await visibleScreen()) + ' ai-error=' + JSON.stringify(await win.locator('#ai-error').innerText()) + ' form-error=' + JSON.stringify(await win.locator('#form-error').innerText())); throw e; } };
const noSideways = async (label) => check(`${label}: no sideways scrolling`, await win.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));

// ---------- picture text reading (OCR) works inside the app, packaged or not ----------
// Runs in the app's own process, so it proves the OCR files are found where the app really keeps them.
const hoursPng = path.join(root, 'hours.png');
let ocrText = '';
try {
  ocrText = await app.evaluate(async ({ app: a }, png) => {
    // The app's main file is an ES module, so `require` is not in scope here. Node can still make one.
    const bi = process.getBuiltinModule;
    const path = bi('node:path'); const fs = bi('node:fs/promises');
    const req = bi('node:module').createRequire(path.join(a.getAppPath(), 'package.json'));
    // from source the app path is the app/ folder; packaged, it is the archive root
    const fsSync = bi('node:fs');
    const root0 = fsSync.existsSync(path.join(a.getAppPath(), 'engine')) ? a.getAppPath() : path.join(a.getAppPath(), '..');
    const m = req(path.join(root0, 'engine', 'senses', 'ocr.mjs'));
    const ocr = await m.createOcr();
    try { return (await ocr.recognise(await fs.readFile(png))).text; } finally { await ocr.terminate(); }
  }, hoursPng);
} catch (e) { ocrText = 'ERROR ' + e.message; }
check('picture text reading works inside the app', /Opening hours 9 to 5 Monday to Friday/.test(ocrText), ocrText.slice(0, 200));

// ---------- speech recognition works inside the app, packaged or not ----------
// The worker thread, the speech model and the ONNX runtime are the parts most likely to be missing from an installer.
// The sound is decoded by the app's own browser, then handed to the real worker.
const speechMp3 = path.join(root, 'speech.mp3');
let heardText = '';
try {
  heardText = await app.evaluate(async ({ app: a, BrowserWindow }, mp3) => {
    const bi = process.getBuiltinModule;
    const path = bi('node:path'); const fs = bi('node:fs'); const fsp = bi('node:fs/promises');
    const req = bi('node:module').createRequire(path.join(a.getAppPath(), 'package.json'));
    const root0 = fs.existsSync(path.join(a.getAppPath(), 'engine')) ? a.getAppPath() : path.join(a.getAppPath(), '..');
    const asrMod = req(path.join(root0, 'engine', 'senses', 'asr.mjs'));
    const bytes = await fsp.readFile(mp3);
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    const b64 = await win.webContents.executeJavaScript(`(async () => { const bin = atob(${JSON.stringify(bytes.toString('base64'))}); const ab = new ArrayBuffer(bin.length); const v = new Uint8Array(ab); for (let i = 0; i < bin.length; i++) v[i] = bin.charCodeAt(i); const ctx = new AudioContext({ sampleRate: 16000 }); const buf = await ctx.decodeAudioData(ab); const d = buf.getChannelData(0); const out = new Uint8Array(new Int16Array(Array.from(d, (x) => Math.max(-1, Math.min(1, x)) * 32767)).buffer); let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000)); return btoa(s); })()`);
    win.destroy();
    const pcm = new Int16Array(Buffer.from(b64, 'base64').buffer.slice(0));
    const samples = new Float32Array(pcm.length); for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    const asr = await asrMod.createAsr();
    try { return (await asr.transcribe(samples)).text; } finally { await asr.terminate(); }
  }, speechMp3);
} catch (e) { heardText = 'ERROR ' + e.message; }
check('speech recognition works inside the app (worker, model and runtime are all found)', /fellow Americans/.test(heardText) && /your country/.test(heardText), heardText.slice(0, 200));

// ---------- the page is locked down ----------
check('the page has no access to Node', (await win.evaluate(() => [typeof require, typeof process, typeof module].join())) === 'undefined,undefined,undefined');
check('the page can only ask for the named requests', (await win.evaluate(() => Object.keys(window.a11y).sort().join())) === 'aiGet,aiKeyStatus,aiModels,aiRemoveKey,aiSave,aiTest,attachPhoto,cancelPull,feedbackInfo,getCheckPicture,getChecks,getSession,info,ollamaStatus,onEvent,onPullEvent,openCsv,openFolder,openLink,openReport,pullModel,readingPage,readingPages,rebuildReport,runs,saveFeedback,savePdf,setCheck,setStep,startAudit,stopAudit,summary');
check('a folder outside the results folder is refused', await win.evaluate(() => window.a11y.openFolder('/etc').then(() => false, () => true)));
check('a non-web link is refused', (await win.evaluate(() => window.a11y.openLink('file:///etc/passwd'))).ok === false);

// ---------- home screen ----------
check('home is shown with its heading focused', (await visibleScreen()) === 'screen-home' && (await focusedId()) === 'h-home');
await axeCheck('home');
await sizeWindow(1000, 800);
for (const z of [2, 4]) { await zoom(z); await noSideways(`home at ${z * 100}%`); }
await zoom(1);

// ---------- mistakes are explained, and focus goes to the problem ----------
await win.click('button[type=submit]');
check('empty address: plain error shown, field marked, focus moved to it',
  (await win.locator('#address-error').innerText()).includes('type your website address') && (await win.getAttribute('#address', 'aria-invalid')) === 'true' && (await focusedId()) === 'address');
await win.fill('#address', 'my site.org');
await win.click('button[type=submit]');
check('address with a space is explained', (await win.locator('#address-error').innerText()).includes('no spaces'));
await win.fill('#address', ADDRESS);
await win.click('button[type=submit]');
check('without the permission tick: asked to confirm, focus on the box',
  (await win.locator('#consent-error').innerText()).includes('permission') && (await focusedId()) === 'consent');
await axeCheck('home with errors showing');


// ---------- optional AI: choosing where it runs, services, local models, keys, consent (stand-ins only, never a real service) ----------
{
  const KEY = 'sk-app-SECRET-MARKER-777';
  const reply = (b) => { const t = JSON.stringify(b); return /"colour"|What is the main colour/.test(t) ? { colour: aiMock.colour || 'red' } : (/smiling dog on a beach/.test(t) && !aiMock.lenient) ? { verdict: 'poor', reason: 'does not match' } : /indicator_visible/.test(t) ? { indicator_visible: true, reason: 'x' } : /conveyed_by_colour_only/.test(t) ? { conveyed_by_colour_only: false, evidence: '' } : /Pieces of text/i.test(t) ? { items: [] } : { verdict: 'ok', reason: 'x' }; };
  const mock = aiMock.server;
  mock.set({ mode: 'ok', reply });
  const dataDir = await app.evaluate(({ app: a }) => a.getPath('userData'));
  const aiDir = path.join(dataDir, 'ai');
  const aiFiles = async (d) => { const out = []; const walk = async (x) => { for (const e of await fs.readdir(x, { withFileTypes: true }).catch(() => [])) { const f = path.join(x, e.name); if (e.isDirectory()) await walk(f); else out.push(f); } }; await walk(d); return out; };
  const contains = async (files, text) => { for (const f of files) if ((await fs.readFile(f)).toString('latin1').includes(text)) return f; return null; };
  const msg = () => win.locator('#ai-message').innerText();
  const waitMsg = (re) => win.waitForFunction((r) => new RegExp(r).test(document.getElementById('ai-message').textContent), re.source);

  // an older version left a settings file and a key with no service attached: the key is dropped, the choice is moved across
  await fs.mkdir(aiDir, { recursive: true });
  await fs.writeFile(path.join(aiDir, 'ai-settings.json'), JSON.stringify({ kind: 'openai-compatible', baseUrl: `${mock.base}/v1`, model: 'old-model', prices: { inputPerM: 0, outputPerM: 0 }, cap: 1 }));
  await fs.writeFile(path.join(aiDir, 'ai-key.bin'), 'OLD-KEY-WITH-NO-SERVICE');

  check('AI is off by default: the tick box is unticked and nothing is sent', !(await win.isChecked('#use-ai')) && mock.hits === 0);
  const hint = await win.locator('#use-ai-hint').innerText();
  check('home: the text says where the AI can run, that on this computer nothing leaves it, and that an online service gets pictures and text and costs money', /on this computer/.test(hint) && /nothing leaves it/.test(hint) && /online service/.test(hint) && /costs money/.test(hint) && !/paid provider/.test(hint), hint);
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  check('AI settings opens with its heading focused, and starts with one clear choice: on this computer, or an online service', (await visibleScreen()) === 'screen-ai' && (await focusedId()) === 'h-ai' && /On this computer/.test(await win.locator('label[for=ai-where-local]').innerText()) && /recommended/.test(await win.locator('label[for=ai-where-local]').innerText()) && /online AI service/.test(await win.locator('label[for=ai-where-online]').innerText()));
  check('AI settings still say plainly that it has not been tested against every real service', /Not yet verified/.test(await win.locator('#screen-ai .note').innerText()));
  const localNote = await win.locator('#ai-where-local-note').innerText();
  check('the local option is described as safer and free of keys and payment, and never as giving better answers', /stay on this computer/.test(localNote) && /No key and no payment/.test(localNote) && /does not give better answers/.test(localNote) && !/\b(better|smarter|more accurate) (than|answers)\b(?! than an online)/.test(localNote.replace('does not give better answers than an online service', '')));
  check('the old settings were moved across: the choice on this computer is already selected, and the online details are not on the screen', (await win.locator('input[name=aiwhere]:checked').getAttribute('value')) === 'local' && !(await win.locator('#ai-online').isVisible()));
  await win.evaluate(() => document.querySelectorAll('input[name=aiwhere]').forEach((r) => { r.checked = false; r.dispatchEvent(new Event('change')); }));
  check('with nothing chosen, neither the local nor the online details are on the screen', !(await win.locator('#ai-online').isVisible()) && !(await win.locator('#ai-local').isVisible()));
  check('an old key with no service attached was removed with an explanation, and the old settings were moved across as a choice on this computer', /older version/.test(await msg()) && !(await aiFiles(aiDir)).some((f) => f.endsWith('ai-key.bin')) && (await contains(await aiFiles(aiDir), 'OLD-KEY-WITH-NO-SERVICE')) === null);
  await axeCheck('AI settings, nothing chosen');
  // keyboard only: from the heading, Tab reaches the first choice, the arrow keys switch between the two choices, and Tab goes on to the next part
  await win.evaluate(() => document.getElementById('h-ai').focus());
  await win.keyboard.press('Tab');
  check('keyboard: from the heading, Tab goes to the first choice (on this computer)', (await focusedId()) === 'ai-where-local');
  await win.keyboard.press('ArrowDown');
  check('keyboard: the arrow key moves to the online choice and selects it, and the online steps appear', (await focusedId()) === 'ai-where-online' && await win.isChecked('#ai-where-online') && await win.locator('#ai-online').isVisible());
  await win.keyboard.press('Tab');
  check('keyboard: Tab then goes to the service list, the first step of the online choice', (await focusedId()) === 'ai-service');
  await win.evaluate(() => document.querySelectorAll('input[name=aiwhere]').forEach((r) => { r.checked = false; r.dispatchEvent(new Event('change')); }));
  await win.click('#ai-form button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('ai-where-error').hidden);
  check('saving with no choice asks where the AI should run and focus goes to the first choice', /where the AI should run/.test(await win.locator('#ai-where-error').innerText()) && (await focusedId()) === 'ai-where-local');

  // ---- on this computer ----
  await win.check('#ai-where-local');
  await win.waitForFunction(() => !document.getElementById('ai-local-ready').hidden);
  check('local: it finds Ollama, says so in words, and shows only downloaded models that read pictures (no cloud models, no text-only models) with a plain note about what was left out', /Ollama is running/.test(await win.locator('#ai-local-status').innerText()) && (await win.locator('input[name=ai-local-model]').count()) === 1 && (await win.locator('input[name=ai-local-model]').first().getAttribute('value')) === 'gemma3:4b' && /2 Ollama cloud models are left out/.test(await win.locator('#ai-local-hidden').innerText()) && /1 downloaded model left out because it cannot read pictures/.test(await win.locator('#ai-local-hidden').innerText()), await win.locator('#ai-local-hidden').innerText());
  const rec = await win.locator('#ai-recommended li').allInnerTexts();
  check('local: two models to download are shown by name with their size BEFORE any download, the memory they need, and a plain note; the first is the recommended one', rec.length === 2 && rec.every((t) => /\d(\.\d)? GB to download/.test(t) && /Needs about \d+ GB of memory/.test(t)) && /Recommended/.test(rec[0]) && /2\.3 GB to download/.test(rec[0]), rec[0]);
  check('local: it warns that a computer with no strong graphics card can be slow, and says how much memory and space this one has', /can be slow/.test(await win.locator('#ai-computer').innerText()) && /GB of memory/.test(await win.locator('#ai-computer').innerText()));
  check('local: no key box, service list or prices are shown (a local model never needs them)', !(await win.locator('#ai-key').isVisible()) && !(await win.locator('#ai-service').isVisible()) && !(await win.locator('#ai-in').isVisible()));
  await axeCheck('AI settings, on this computer');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`AI settings on this computer at ${z * 100}%`); }
  await zoom(1);
  await win.check('input[name=ai-local-model]');
  await win.click('#ai-form button[type=submit]');
  await waitMsg(/^Saved/);
  const saved1 = JSON.parse(await fs.readFile(path.join(aiDir, 'ai-settings.json'), 'utf8'));
  check('local: saving stores the choice and the model, and no key of any kind', saved1.where === 'local' && saved1.local.model === 'gemma3:4b' && !(await aiFiles(aiDir)).some((f) => /ai-keys?\.bin$/.test(f)), JSON.stringify(saved1) + ' ' + (await aiFiles(aiDir)).join(','));

  // download with progress and cancel (the stand-in plays the part of Ollama)
  mock.set({ mode: 'ok', reply, pullStepMs: 3000, ollamaModels: [{ name: 'gemma3:4b', size: 3350000000 }] });
  await win.click('#ai-recommended li:nth-of-type(2) button');
  await win.waitForFunction(() => !document.getElementById('ai-pull').hidden && /%\)/.test(document.getElementById('ai-pull-text').textContent));
  check('download: a progress bar and words (how much of how much) appear, and focus moves to Cancel', /Downloading Qwen/.test(await win.locator('#ai-pull-label').innerText()) && / of 2\.3 GB/.test(await win.locator('#ai-pull-text').innerText()) && (await focusedId()) === 'ai-pull-cancel');
  check('download: the other Download buttons are disabled while one runs', await win.evaluate(() => [...document.querySelectorAll('#ai-recommended button')].every((b) => b.disabled)));
  await axeCheck('AI settings, download running');
  await win.click('#ai-pull-cancel');
  await win.waitForFunction(() => /stopped/.test(document.getElementById('ai-pull-text').textContent));
  await win.waitForTimeout(300);
  check('download: Cancel stops it, says what happens to what was downloaded, and the connection to Ollama really closed', /What was already downloaded is kept/.test(await win.locator('#ai-pull-text').innerText()) && mock.pullAborted === true);
  mock.set({ mode: 'ok', reply, pullStepMs: 10, ollamaModels: [{ name: 'gemma3:4b', size: 3350000000 }, { name: 'qwen2.5vl:7b', size: 5970000000 }] });
  await win.waitForFunction(() => [...document.querySelectorAll('#ai-recommended button')].some((b) => !b.disabled));
  await win.click('#ai-recommended li:nth-of-type(2) button');
  await win.waitForFunction(() => /is ready/.test(document.getElementById('ai-message').textContent), null, { timeout: 60000 });
  check('download: it finishes, says the model is ready, shows it in the downloaded list and chooses it', /qwen2\.5vl:7b is ready/.test(await msg()) && (await win.locator('input[name=ai-local-model]:checked').getAttribute('value')) === 'qwen2.5vl:7b');
  await win.click('#ai-form button[type=submit]'); await waitMsg(/^Saved/);

  // test it: a small picture is sent and no key goes with it
  mock.set({ mode: 'ok', reply });
  await win.click('#ai-test');
  await win.waitForFunction(() => /It worked|did not work|did not describe/.test(document.getElementById('ai-message').textContent));
  const testBody = JSON.stringify(mock.requests.filter((r) => /chat\/completions/.test(r.path)).map((r) => r.body));
  check('test: it sends one small test picture and says the model can see it, without claiming more', /described the test picture correctly and judged two simple examples correctly/.test(await msg()) && /does not show that its opinions about your pages are good/.test(await msg()) && /image_url/.test(testBody) && /data:image\/png;base64/.test(testBody));
  aiMock.lenient = true;
  await win.click('#ai-test');
  await win.waitForFunction(() => /wrong answer to a simple example/.test(document.getElementById('ai-message').textContent));
  check('test: a model that accepts a clearly wrong description is warned that its opinions are likely unreliable, and told a larger model may do better', /likely to be unreliable/.test(await msg()) && /larger model usually does better/.test(await msg()));
  aiMock.lenient = false;
  check('test: no key header went to the local model', mock.requests.every((r) => !r.headers.authorization));
  aiMock.colour = 'blue';
  await win.click('#ai-test');
  await win.waitForFunction(() => /did not describe/.test(document.getElementById('ai-message').textContent));
  check('test: a model that cannot describe the test picture is told so in plain words', /may not read pictures well/.test(await msg()));
  aiMock.colour = 'red';

  // ---- an online service ----
  await win.check('#ai-where-online');
  await win.waitForFunction(() => !document.getElementById('ai-online').hidden);
  check('online: the local panel goes away and the service, key and model steps appear; the address, prices and limit are hidden under Advanced', !(await win.locator('#ai-local').isVisible()) && await win.locator('#ai-service').isVisible() && !(await win.locator('#ai-url').isVisible()) && !(await win.locator('#ai-in').isVisible()) && !(await win.locator('#ai-cap').isVisible()));
  check('online: services are picked by name (Anthropic, OpenAI, Google, Mistral, OpenRouter, other)', (await win.locator('#ai-service option').allInnerTexts()).join('|') === 'Anthropic (Claude)|OpenAI|Google (Gemini)|Mistral|OpenRouter|Another service');
  await win.selectOption('#ai-service', 'openai');
  await win.waitForFunction(() => /No key saved for this service yet/.test(document.getElementById('ai-key-hint').textContent));
  check('online: the key hint says where to get a key for the chosen service', /OpenAI platform/.test(await win.locator('#ai-key-hint').innerText()));
  await win.selectOption('#ai-service', 'other');
  await win.evaluate(() => { document.getElementById('ai-advanced').open = true; });
  await win.fill('#ai-url', mock.base); await win.press('#ai-url', 'Tab');
  check('online: under Advanced there is a plain explanation that empty prices mean the spending limit cannot work and requests are limited instead', /cannot count money/.test(await win.locator('#ai-prices-hint').innerText()) && /spending limit below does nothing/.test(await win.locator('#ai-prices-hint').innerText()) && /10 for a Quick check/.test(await win.locator('#ai-prices-hint').innerText()));
  await axeCheck('AI settings, online with Advanced open');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`AI settings online at ${z * 100}%`); }
  await zoom(1);
  await win.fill('#ai-key', KEY);
  mock.set({ mode: 'ok', reply });
  await win.click('#ai-load-models');
  await win.waitForFunction(() => /models found/.test(document.getElementById('ai-models-status').textContent));
  const opts = await win.locator('#ai-model-select option').allInnerTexts();
  check('online: the list of models is fetched from the service and shown to pick from (non-chat models left out)', opts.join('|') === 'm1|m2-vision' && /2 models found/.test(await win.locator('#ai-models-status').innerText()), opts.join('|'));
  check('online: the key typed was sent to the service as a header only', mock.requests.length >= 1 && mock.requests.every((r) => r.headers.authorization === 'Bearer ' + KEY) && mock.requests.every((r) => !JSON.stringify(r.body || '').includes(KEY)));
  await win.selectOption('#ai-model-select', 'm2-vision');
  await win.click('#ai-form button[type=submit]');
  await waitMsg(/^Saved/);
  check('online: saving without prices says in plain words that the spending limit cannot count money and requests will limit the check instead', /No prices were entered/.test(await msg()) && /limited by the number of requests/.test(await msg()));
  const saved2 = JSON.parse(await fs.readFile(path.join(aiDir, 'ai-settings.json'), 'utf8'));
  check('online: the saved choice holds the service, address and model, empty prices as "not entered" (never 0), and no key', saved2.where === 'online' && saved2.online.service === 'other' && saved2.online.model === 'm2-vision' && saved2.prices.inputPerM === null && saved2.cap === null && (await contains(await aiFiles(aiDir), KEY)) === null && !JSON.stringify(saved2).includes(KEY));
  check('online: the key is saved encrypted for this service and address', (await aiFiles(aiDir)).some((f) => f.endsWith('ai-keys.bin')) && /already saved/.test(await win.locator('#ai-key-hint').innerText()));

  // a list that cannot be loaded: say why, and let the person type the name
  mock.set({ mode: 'ok', reply, listMode: 'no-list' });
  await win.click('#ai-load-models');
  await win.waitForFunction(() => /does not offer a list/.test(document.getElementById('ai-models-status').textContent));
  check('online: when there is no list, it says so and offers to type the name instead', await win.locator('#ai-model').isVisible() && /Type the model name/.test(await win.locator('#ai-models-status').innerText()));
  mock.set({ mode: 'ok', reply, listMode: 'unauthorized' });
  await win.click('#ai-load-models');
  await win.waitForFunction(() => /did not accept the key/.test(document.getElementById('ai-models-status').textContent));
  check('online: a wrong key when loading the list is explained plainly', /did not accept the key/.test(await win.locator('#ai-models-status').innerText()));
  mock.set({ mode: 'ok', reply });

  // the saved key is tied to its service and address
  await win.selectOption('#ai-service', 'openai');
  await win.waitForFunction(() => /No key saved for this service yet/.test(document.getElementById('ai-key-hint').textContent));
  check('keys: after switching service the old key is not offered for the new one', /No key saved for this service yet/.test(await win.locator('#ai-key-hint').innerText()) && await win.isDisabled('#ai-remove'));
  await win.check('#ai-model-typed'); await win.fill('#ai-model', 'gpt-4o');
  await win.click('#ai-form button[type=submit]'); await waitMsg(/^Saved/);
  const hitsBefore = mock.hits;
  await win.click('#ai-back');
  await win.fill('#address', ADDRESS); await win.check('#consent'); await win.check('#use-ai'); await win.check('#size-quick');
  await win.click('button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('ai-error').hidden);
  check('keys: starting a check with the new service and no key of its own is refused with a plain reason, and nothing is sent anywhere', /OpenAI key/.test(await win.locator('#ai-error').innerText()) && /never used here/.test(await win.locator('#ai-error').innerText()) && mock.hits === hitsBefore);
  check('home: the note says which service it is set to and that pictures and text are sent to it', /online service \(OpenAI\)/.test(await win.locator('#use-ai-now').innerText()) && /sent to it/.test(await win.locator('#use-ai-now').innerText()));

  // consent for an online service with no prices
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  await win.selectOption('#ai-service', 'other');
  await win.evaluate(() => { document.getElementById('ai-advanced').open = true; });
  await win.fill('#ai-url', mock.base); await win.press('#ai-url', 'Tab');
  await win.waitForFunction(() => /already saved/.test(document.getElementById('ai-key-hint').textContent));
  await win.click('#ai-load-models');
  await win.waitForFunction(() => /models found/.test(document.getElementById('ai-models-status').textContent));
  await win.selectOption('#ai-model-select', 'm1');
  await win.uncheck('#ai-model-typed');
  await win.click('#ai-form button[type=submit]'); await waitMsg(/^Saved/);
  await win.click('#ai-back');
  await win.fill('#address', ADDRESS); await win.check('#consent'); await win.check('#use-ai'); await win.check('#size-quick');
  await win.click('button[type=submit]');
  await waitConsent();
  const cOnline = await win.locator('#screen-consent').innerText();
  check('consent (online): it names the service address, says pictures and text are sent over the internet, and says the cost is not estimated because no prices were entered', /sent over the internet to 127\.0\.0\.1/.test(cOnline) && /not estimated, because no prices were entered/.test(cOnline) && /limited to \d+ requests/.test(cOnline), cOnline.slice(0, 300));
  await axeCheck('consent, online');
  await win.click('#consent-no');
  await win.waitForFunction(() => !document.getElementById('screen-home').hidden);

  // consent for this computer, then a whole check
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  await win.check('#ai-where-local');
  await win.waitForFunction(() => !document.getElementById('ai-local-ready').hidden);
  await win.check('input[name=ai-local-model][value="gemma3:4b"]');
  await win.click('#ai-form button[type=submit]'); await waitMsg(/^Saved/);
  await win.click('#ai-back');
  check('home: the note now says it is set to run on this computer so nothing leaves it', /on this computer, so nothing leaves it/.test(await win.locator('#use-ai-now').innerText()));
  await fs.rm(path.join(aiDir, 'cache'), { recursive: true, force: true });
  mock.set({ mode: 'ok', reply });
  await win.fill('#address', ADDRESS); await win.check('#consent'); await win.check('#use-ai'); await win.check('#size-quick');
  await win.click('button[type=submit]');
  await waitConsent();
  const cLocal = await win.locator('#screen-consent').innerText();
  check('consent (local): it says the AI runs on this computer, that nothing is sent over the internet, that no key is used and nothing is paid, and does not talk of a provider or of paying', /runs on this computer/.test(cLocal) && /Nothing is sent over the internet/.test(cLocal) && /No key is used and nothing is paid/.test(cLocal) && /Cost: none/.test(cLocal) && !/provider|estimated cost/i.test(cLocal), cLocal.slice(0, 400));
  await axeCheck('consent, local');
  check('consent: nothing was sent before agreeing', mock.requests.filter((r) => /chat\/completions/.test(r.path)).length === 0);
  await win.click('#consent-yes');
  await win.waitForFunction(() => !document.getElementById('screen-results').hidden, null, { timeout: 240000 });
  const lastRun = (await fs.readdir(runs, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(runs, d.name)).sort().pop();
  const saved = JSON.parse(await fs.readFile(path.join(lastRun, 'results.json'), 'utf8'));
  const chat = mock.requests.filter((r) => /chat\/completions/.test(r.path));
  check('local run: the AI was used on this computer, it cost nothing, and the run says so', saved.crawl.ai.state === 'on' && saved.crawl.ai.where === 'local' && saved.crawl.ai.provider === 'ollama' && saved.crawl.ai.calls > 0 && saved.crawl.ai.calls === chat.length && saved.crawl.ai.cost === 0 && saved.crawl.ai.cap === null, JSON.stringify(saved.crawl.ai));
  check('local run: no key or login header was sent to the local model, and no key exists in the results or in what was sent', chat.every((r) => !r.headers.authorization) && (await contains(await aiFiles(lastRun), KEY)) === null && chat.every((r) => !JSON.stringify(r.body).includes(KEY)));
  const rep = await fs.readFile(path.join(lastRun, 'report.html'), 'utf8');
  check('local run: the report says it ran on this computer and that nothing was sent over the internet for this step', /What the AI check did/.test(rep) && /running on this computer through Ollama/.test(rep) && /nothing was sent over the internet/.test(rep));
  await win.click('#again');
  await win.uncheck('#use-ai');
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  await win.check('#ai-where-online'); await win.selectOption('#ai-service', 'other');
  await win.evaluate(() => { document.getElementById('ai-advanced').open = true; }); await win.fill('#ai-url', mock.base); await win.press('#ai-url', 'Tab');
  await win.waitForFunction(() => /already saved/.test(document.getElementById('ai-key-hint').textContent));
  await win.click('#ai-remove');
  await waitMsg(/removed/);
  check('Remove my saved key removes it for that service only', !(await aiFiles(aiDir)).some((f) => f.endsWith('ai-keys.bin')) && /No key saved for this service yet/.test(await win.locator('#ai-key-hint').innerText()));
  await win.click('#ai-back');
  await win.fill('#address', ''); await win.uncheck('#consent'); await win.check('#size-standard');
}

if (process.env.A11Y_APP_ONLY_AI) { await app.close(); await aiMock.server.close(); server.close(); console.log(`\nApp eval (AI screens only): ${total - fails} of ${total} checks passed.`); process.exit(fails ? 1 : 0); }

// ---------- alpha: version shown everywhere, and the feedback file ----------
{
  const pkgVersion = JSON.parse(await fs.readFile(path.join(here, '..', 'package.json'), 'utf8')).version;
  await win.waitForFunction(() => /Alpha version \d/.test(document.getElementById('ver').textContent));
  check('the footer says this is an alpha and shows the version, on the home screen', (await win.locator('#ver').innerText()) === `Alpha version ${pkgVersion}` && (await win.title()).includes(`Alpha ${pkgVersion}`), `ver=${JSON.stringify(await win.locator('#ver').innerText())} title=${JSON.stringify(await win.title())} pkg=${pkgVersion}`);
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  check('the footer is still there on another screen', (await visibleScreen()) === 'screen-ai' && await win.locator('#ver').isVisible());
  await win.click('#ai-back');
  await win.click('#open-feedback');
  check('Send feedback opens its own screen with the heading focused', (await visibleScreen()) === 'screen-feedback' && (await focusedId()) === 'h-feedback');
  check('it says what the file holds and that the tester can read it first', /Notepad/.test(await win.locator('#screen-feedback .note').innerText()) && /does not hold your results/.test(await win.locator('#screen-feedback .note').innerText()));
  await axeCheck('feedback');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`feedback at ${z * 100}%`); }
  await zoom(1);
  await win.click('#fb-form button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('fb-mood-error').hidden);
  check('no choice made: explained, focus on the first choice', /choose/i.test(await win.locator('#fb-mood-error').innerText()) && (await focusedId()) === 'fb-worked');
  await win.check('#fb-confused');
  await win.click('#fb-form button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('fb-text-error').hidden);
  check('no words written: explained, focus on the box', /little/i.test(await win.locator('#fb-text-error').innerText()) && (await focusedId()) === 'fb-text');
  await win.fill('#fb-trying', 'run a check on my site');
  await win.fill('#fb-text', 'I did not know what to press next');
  const fbDir = path.join(runs, 'Feedback');
  await win.click('#fb-form button[type=submit]');
  await win.waitForFunction(() => /^Saved/.test(document.getElementById('fb-message').textContent));
  const fbFiles = await fs.readdir(fbDir);
  check('saving writes exactly one file, and the screen says which and where', fbFiles.length === 1 && /^feedback-.*\.json$/.test(fbFiles[0]) && (await win.locator('#fb-message').innerText()).includes(fbFiles[0]) && /whoever gave you the app/.test(await win.locator('#fb-message').innerText()));
  const fbText = await fs.readFile(path.join(fbDir, fbFiles[0]), 'utf8');
  const fbj = JSON.parse(fbText);
  check('the file has the version, the mood, the words and a log, and says what it holds', fbj.app.version === pkgVersion && fbj.mood === 'confused' && fbj.whatHappened.includes('did not know') && fbj.log.length > 0 && /no page content/.test(fbj.note), JSON.stringify({ v: fbj.app && fbj.app.version, m: fbj.mood, n: fbj.log && fbj.log.length, note: fbj.note }));
  check('the file has no website address, no results and no key', !/localhost:\d+|127\.0\.0\.1|SECRET-MARKER|sk-app/.test(fbText) && fbj.site === null && !/"issues"|"pages":\s*\[/.test(fbText));
  check('the run numbers in it are counts only', fbj.run && typeof fbj.run.pages === 'number' && !JSON.stringify(fbj.run).includes('http'));
  await win.click('#fb-back');
  check('Back returns to where the tester was', (await visibleScreen()) === 'screen-home');
  await win.click('#open-help');
  await win.waitForFunction(() => !document.getElementById('screen-help').hidden);
  check('Help opens with its heading focused and covers install warnings, uninstall and the limits', (await focusedId()) === 'h-help' && /protected your PC/.test(await win.locator('#screen-help').innerText()) && /Uninstall/.test(await win.locator('#screen-help').innerText()) && /cannot tell you/.test(await win.locator('#screen-help').innerText()));
  await axeCheck('help');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`help at ${z * 100}%`); }
  await zoom(1);
  await win.click('#help-back');
  check('Back from Help returns to the home screen', (await visibleScreen()) === 'screen-home');
}

// ---------- a whole check by keyboard only ----------
await win.evaluate(() => { document.getElementById('address').value = ''; document.getElementById('h-home').focus(); });
await win.keyboard.press('Shift+Tab');
check('the skip link is one Shift+Tab back from the heading', (await win.evaluate(() => document.activeElement.className)) === 'skip');
await win.keyboard.press('Tab');
check('Tab from the skip link goes straight to the address box (the heading is not a tab stop)', (await focusedId()) === 'address');
await win.keyboard.type(ADDRESS);
await win.keyboard.press('Tab');                       // into the size choices (on the checked one)
await win.keyboard.press('ArrowUp');                   // Standard -> Quick
check('arrow keys change the size to Quick', await win.evaluate(() => document.getElementById('size-quick').checked));
check('the time estimate follows the choice', (await win.locator('#estimate').innerText()).includes('few minutes'), JSON.stringify(await win.evaluate(() => ({ est: document.getElementById('estimate').textContent, checked: document.querySelector('input[name=size]:checked').value }))));
await win.keyboard.press('Tab');
check('next Tab stop is the permission box', (await focusedId()) === 'consent');
await win.keyboard.press('Space');
await win.keyboard.press('Tab');
check('next Tab stop is the optional AI tick box, which is unticked', (await focusedId()) === 'use-ai' && !(await win.isChecked('#use-ai')));
await win.keyboard.press('Tab');
check('then the AI settings button', (await focusedId()) === 'open-ai');
await win.keyboard.press('Tab');
check('next Tab stop is the Start button', (await win.evaluate(() => document.activeElement.textContent)) === 'Start the check');
await win.keyboard.press('Enter');
await win.waitForFunction(() => !document.getElementById('screen-progress').hidden);
check('progress screen is shown with its heading focused', (await focusedId()) === 'h-progress');
check('progress bar has a name and a maximum', await win.evaluate(() => { const b = document.getElementById('bar'); return b.getAttribute('aria-labelledby') === 'progress-text' && +b.max > 0; }));
await axeCheck('progress');
await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
check('results screen is shown with its heading focused', (await focusedId()) === 'h-results');
const summary = await win.locator('#res-summary').innerText();
check('summary says how many pages of which site', /We checked \d+ pages? of localhost:\d+/.test(summary), summary);
check('the top things are listed in plain words', (await win.locator('#res-top li').count()) >= 1 && (await win.locator('#res-top li').first().innerText()).includes('What to do:'));
check('the results screen carries the "not a certificate" note', (await win.locator('#screen-results .note').last().innerText()).includes('does not show that a website is accessible'));
await axeCheck('results');
for (const z of [2, 4]) { await zoom(z); await noSideways(`results at ${z * 100}%`); }
await zoom(1);

// ---------- what was saved ----------
const dirs = await fs.readdir(runs);
const runDir = path.join(runs, dirs.filter((d) => d.startsWith('localhost')).sort().pop());
const saved = JSON.parse(await fs.readFile(path.join(runDir, 'results.json'), 'utf8'));
check('results.json records that the owner confirmed permission', saved.consent && saved.consent.ownerConfirmed === true && !!saved.consent.at);
check('the app listened for and watched flashing on 2 pages for a Quick check, with the speech checker on', saved.crawl.senses.hearing === 2 && saved.crawl.senses.asr === 'on' && saved.pages.filter((p) => p.hearing && p.hearing.flash).length === 2, JSON.stringify(saved.crawl.senses));
check('the results screen says what listening and flashing covered', /The check also .*watched 2 pages for flashing/.test(await win.locator('#res-heard').innerText()), await win.locator('#res-heard').innerText());
check('every page has a media inventory', saved.pages.every((p) => p.hearing && Array.isArray(p.hearing.media)));
check('the app ran the visual pass on 3 pages for a Quick check, and recorded it', saved.crawl.senses.sight === 3 && saved.pages.filter((p) => p.sight).length === 3 && saved.crawl.senses.reading === true, JSON.stringify(saved.crawl.senses));
check('every photographed page has 8 pictures on disk', (await Promise.all(saved.pages.filter((p) => p.sight).flatMap((p) => p.sight.modes.map((m) => fs.access(path.join(runDir, m.file)).then(() => true, () => false))))).length === 24);
check('picture text reading ran inside the app and the run says so', saved.crawl.senses.ocr === 'on', saved.crawl.senses.ocr);
check('every page has a screen reader transcript', saved.pages.every((p) => p.reading && p.reading.lines.length > 0));
check('the run recorded how long it took', typeof saved.crawl.elapsedSeconds === 'number' && saved.crawl.secondsPerPage > 0, `${saved.crawl.elapsedSeconds}s`);
check('the results screen says how long the check took and how many pages were looked at more closely', /The check took .*looked more closely at 3 pages/.test(await win.locator('#res-took').innerText()), await win.locator('#res-took').innerText());
check('report.html, report.md and session.json were saved', (await Promise.all(['report.html', 'report.md', 'session.json'].map((f) => fs.access(path.join(runDir, f)).then(() => true, () => false)))).every(Boolean));
check('the folder name has no characters Windows rejects', !/[<>:"|?*]/.test(path.basename(runDir)));

// ---------- the buttons ----------
await win.click('#open-report');
check('open report answers in words', (await win.locator('#res-message').innerText()).includes('opening'));
await win.click('#open-folder');
await win.waitForFunction(() => document.getElementById('res-message').textContent.includes('folder'));
check('open folder answers in words', (await win.locator('#res-message').innerText()).includes('opening'));
await win.click('#open-csv');
await win.waitForFunction(() => document.getElementById('res-message').textContent.includes('spreadsheet'));
check('open spreadsheet answers in words', (await win.locator('#res-message').innerText()).includes('spreadsheet'));
check('the run folder has issues.csv', await fs.access(path.join(runDir, 'issues.csv')).then(() => true, () => false));
await win.click('#save-pdf');
await win.waitForFunction(() => document.getElementById('res-message').textContent.includes('report.pdf'));
const pdf = await fs.readFile(path.join(runDir, 'report.pdf'));
check('the PDF is a real PDF', pdf.subarray(0, 4).toString() === '%PDF' && pdf.length > 5000, `${pdf.length} bytes`);

// ---------- hear a page read aloud ----------
// This machine has no voices, so speech is stubbed. What is tested is what the app asks the voice to do.
await win.evaluate(() => {
  window.__spoken = []; window.__calls = [];
  window.__voices = [{ name: 'Test Voice', lang: 'en-GB' }];
  const fake = {
    getVoices: () => window.__voices,
    speak(u) { window.__spoken.push({ text: u.text, rate: u.rate, voice: u.voice && u.voice.name }); setTimeout(() => u.onend && u.onend({}), window.__delay || 15); },
    cancel() { window.__calls.push('cancel'); }, pause() { window.__calls.push('pause'); }, resume() { window.__calls.push('resume'); },
  };
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
});
check('the results screen offers "Hear a page read aloud"', await win.locator('#open-hear').isVisible());
await win.click('#open-hear');
await win.waitForFunction(() => !document.getElementById('screen-hear').hidden);   // the app loads the pages first
check('the hear screen is shown with its heading focused', (await visibleScreen()) === 'screen-hear' && (await focusedId()) === 'h-hear');
const pageOptions = await win.locator('#hear-page option').count();
const announced = await win.locator('#hear-lines li').allInnerTexts();
check('it lists the scanned pages and shows what would be announced', pageOptions >= 10 && announced.length > 5 && /^page, /.test(announced[0]), `${pageOptions} pages, ${announced.length} lines`);
check('the voice list has the voice, and Read it aloud is available', (await win.locator('#hear-voice option').count()) === 1 && !(await win.locator('#hear-play').isDisabled()) && !(await win.locator('#hear-novoice').isVisible()));
await axeCheck('hear');
await sizeWindow(1000, 800);
await zoom(4); await noSideways('hear at 400%'); await zoom(1);
// keyboard only: page, voice, speed, then the Read it aloud button
await win.focus('#hear-page');
await win.keyboard.press('Tab'); await win.keyboard.press('Tab'); await win.keyboard.press('Tab');
check('Tab goes page, voice, speed, then Read it aloud', (await focusedId()) === 'hear-play');
await win.keyboard.press('Enter');
await win.waitForFunction((n) => window.__spoken.length >= n && document.getElementById('hear-status').textContent.startsWith('Finished'), announced.length);
const hearSpoken = await win.evaluate(() => window.__spoken);
check('every line is spoken, one at a time, in order', JSON.stringify(hearSpoken.map((x) => x.text)) === JSON.stringify(announced), `${hearSpoken.length} spoken of ${announced.length}`);
check('the chosen voice and speed are used', hearSpoken.every((x) => x.voice === 'Test Voice' && x.rate === 1));
check('when it finishes the marker is cleared and it says so', (await win.locator('#hear-lines li[aria-current="true"]').count()) === 0 && (await win.locator('#hear-status').innerText()) === 'Finished reading the page.');
await win.selectOption('#hear-rate', '1.3');
await win.evaluate(() => { window.__spoken = []; window.__calls = []; window.__delay = 500; });   // slow, so there is time to pause
await win.click('#hear-play');
await win.waitForFunction(() => window.__spoken.length >= 1);
check('the line being read is marked (not by colour alone: it is bold, has a bar and is announced as current)', (await win.locator('#hear-lines li[aria-current="true"]').count()) === 1);
check('a faster speed is used', (await win.evaluate(() => window.__spoken[0].rate)) === 1.3);
await win.click('#hear-pause');
const hearHeldAt = await win.evaluate(() => window.__spoken.length);
await win.waitForTimeout(200);
check('Pause pauses the voice, stops moving on, and the button becomes "Carry on"', (await win.evaluate(() => window.__calls.includes('pause'))) && (await win.evaluate(() => window.__spoken.length)) <= hearHeldAt + 1 && (await win.locator('#hear-pause').innerText()) === 'Carry on');
await win.click('#hear-pause');
check('Carry on resumes', (await win.evaluate(() => window.__calls.includes('resume'))) && (await win.locator('#hear-status').innerText()) === 'Reading the page aloud.');
await win.click('#hear-stop');
check('Stop cancels the voice and says so', (await win.evaluate(() => window.__calls.filter((c) => c === 'cancel').length)) >= 1 && (await win.locator('#hear-status').innerText()) === 'Stopped.' && (await win.locator('#hear-stop').isDisabled()));
const hearAfterStop = await win.evaluate(() => window.__spoken.length); await win.waitForTimeout(150);
check('nothing more is spoken after Stop', (await win.evaluate(() => window.__spoken.length)) === hearAfterStop);
await win.selectOption('#hear-page', { index: 1 });
let otherPage = true;
try { await win.waitForFunction(([first, n]) => { const li = document.querySelectorAll('#hear-lines li'); return li.length > 0 && (li[0].textContent !== first || li.length !== n); }, [announced[0], announced.length], { timeout: 10000 }); } catch { otherPage = false; }
check('choosing another page shows its own lines', otherPage);
// no voice installed
await win.evaluate(() => { window.__voices = []; });
await win.click('#hear-back');
await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
await win.click('#open-hear');
await win.waitForFunction(() => !document.getElementById('screen-hear').hidden);
check('with no voice installed it says so, disables reading aloud, and still shows the written version',
  (await win.locator('#hear-novoice').isVisible()) && (await win.locator('#hear-play').isDisabled()) && (await win.locator('#hear-lines li').count()) > 5);
await axeCheck('hear with no voice');
await win.click('#hear-back');
await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
check('back goes to the results', (await visibleScreen()) === 'screen-results');

// ---------- check problems one by one ----------
{
  const sessionFile = path.join(runDir, 'session.json');
  const readSession = async () => JSON.parse(await fs.readFile(sessionFile, 'utf8'));
  // The eval site's own pages hold few doubtful elements, so questions are made for real from two fixture pages
  // (the engine photographs them) and placed in this run's folder, as an audit of those pages would have done.
  const seedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-seed-'));
  const seedRes = await runAudit({ urls: [`${ADDRESS}checks-contrast.html`, `${ADDRESS}checks-second.html`], delay: 0, senses: { reading: false, sight: 0, checks: 10 }, noSandbox: true }, () => {});
  await writeResults(seedDir, seedRes, {});
  const seedSession = generateSession(seedRes);
  await fs.cp(path.join(seedDir, 'checks'), path.join(runDir, 'checks'), { recursive: true });
  const curSession = await readSession(); curSession.checks = seedSession.checks; curSession.checksSeen = seedSession.checksSeen; await fs.writeFile(sessionFile, JSON.stringify(curSession));
  const curResults = JSON.parse(await fs.readFile(path.join(runDir, 'results.json'), 'utf8')); curResults.checks = seedSession.checks.map(({ answer, notes, ...c }) => c); await fs.writeFile(path.join(runDir, 'results.json'), JSON.stringify(curResults));
  await win.evaluate(async (d) => showResults(await window.a11y.summary(d)), runDir);
  check('the results screen offers "Check problems one by one" because the check saved questions', await win.locator('#open-checks').isVisible() && (await readSession()).checks.length > 0, String((await readSession()).checks.length));
  await win.click('#open-checks');
  await win.waitForFunction(() => !document.getElementById('screen-checks').hidden && document.querySelectorAll('#chk-pics img').length > 0);
  check('the screen opens with its heading focused and the first question shown with a picture that has a text description', (await visibleScreen()) === 'screen-checks' && (await focusedId()) === 'h-checks' && (await win.locator('#chk-q').innerText()).length > 10 && await win.evaluate(() => [...document.querySelectorAll('#chk-pics img')].every((i) => i.alt.length > 10 && i.naturalWidth > 0)));
  await axeCheck('check problems one by one');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`check problems one by one at ${z * 100}%`); }
  await zoom(1);
  const total = (await readSession()).checks.length;
  const where = await win.locator('#chk-where').innerText();
  check('it says which question this is and how many there are', new RegExp(`Question 1 of ${total}`).test(where), where);
  // answer by keyboard only: focus the Yes/No radios and press Space
  await win.focus('#chk-no'); await win.keyboard.press('Space');
  await win.waitForFunction(() => /1 of \d+ answered/.test(document.getElementById('chk-progress').textContent));
  await win.fill('#chk-notes', 'could not read the second word'); await win.focus('#chk-prev'); // change event fires when the box loses focus
  await win.waitForTimeout(300);
  await win.click('#chk-next');
  await win.waitForFunction(() => /Question 2 of/.test(document.getElementById('chk-where').textContent) && document.querySelectorAll('#chk-pics img').length > 0);
  check('Next moves to question 2 and puts focus on its text', (await focusedId()) === 'chk-q');
  // quick changes of mind must not be lost
  await win.check('#chk-yes'); await win.check('#chk-unsure'); await win.check('#chk-no'); await win.check('#chk-yes');
  await win.waitForFunction(() => /2 of \d+ answered/.test(document.getElementById('chk-progress').textContent));
  await win.waitForTimeout(400);
  let ses = await readSession();
  check('answers are saved: the first is "no" with its note, and rapid changes of mind end on the last choice', ses.checks[0].answer === 'no' && ses.checks[0].notes === 'could not read the second word' && ses.checks[1].answer === 'yes', JSON.stringify(ses.checks.slice(0, 2).map((c) => [c.answer, c.notes])));
  if (total >= 3) {
    await win.click('#chk-next');
    await win.waitForFunction(() => /Question 3 of/.test(document.getElementById('chk-where').textContent));
    await win.check('#chk-unsure');
    await win.waitForTimeout(400);
    ses = await readSession();
    check('"I can\'t tell" is saved as unsure and is not counted as fine or a problem', ses.checks[2].answer === 'unsure');
  }
  await win.click('#chk-prev');
  await win.waitForFunction(() => /Question 2 of/.test(document.getElementById('chk-where').textContent));
  check('going back shows the saved answer', await win.isChecked('#chk-yes'));
  await win.click('#chk-update');
  await win.waitForFunction(() => document.getElementById('chk-message').textContent.startsWith('Done'));
  const rep2 = await fs.readFile(path.join(runDir, 'report.html'), 'utf8');
  check('the report now has the single-element section, counts and the confirmed problem', rep2.includes('Single elements a person looked at') && rep2.includes('Problems a person confirmed') && rep2.includes('could not read the second word'));
  await win.click('#chk-back');
  await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
  await win.click('#open-checks');
  await win.waitForFunction(() => !document.getElementById('screen-checks').hidden);
  await win.waitForFunction((t) => /Question \d+ of/.test(document.getElementById('chk-where').textContent), total);
  check('opening it again carries on from the first question that has no answer', total < 4 ? true : /Question 4 of/.test(await win.locator('#chk-where').innerText()), await win.locator('#chk-where').innerText());
  await win.click('#chk-back');
  await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
}

// ---------- human-testing session ----------
await win.click('#start-session');
await win.waitForFunction(() => !document.getElementById('screen-session').hidden);
check('session screen is shown with its heading focused', (await visibleScreen()) === 'screen-session' && (await focusedId()) === 'h-session');
const stepCount = await win.locator('#steps fieldset').count();
check('session has steps', stepCount >= 8, `${stepCount}`);
await win.locator('#steps fieldset').first().getByLabel('It worked').check();
await win.waitForFunction(() => document.getElementById('ses-progress').textContent.startsWith('1 of'));
const second = win.locator('#steps fieldset').nth(1);
await second.getByLabel('It did not work').check();
await second.getByLabel('What you noticed').fill('Pictures had no description when read aloud');
await second.getByLabel('What you noticed').blur();
await second.getByRole('button', { name: /Add a picture/ }).click();
await win.waitForFunction(() => document.getElementById('steps').textContent.includes('A picture is attached'));
await win.waitForFunction(() => document.getElementById('ses-progress').textContent.includes('2 of') && document.getElementById('ses-progress').textContent.includes('1 with a problem'));
check('progress counts done steps and problems', true);
await axeCheck('session');
await sizeWindow(1000, 800);
await zoom(4); await noSideways('session at 400%'); await zoom(1);
const sessionOnDisk = JSON.parse(await fs.readFile(path.join(runDir, 'session.json'), 'utf8'));
check('answers, notes and the picture were saved to disk', sessionOnDisk.steps[0].result === 'worked' && sessionOnDisk.steps[1].result === 'did-not-work'
  && sessionOnDisk.steps[1].notes.includes('Pictures had no description') && /^photos\//.test(sessionOnDisk.steps[1].photo));
// Many saves at once must all survive (a note typed while a picture is attached used to be lost on a slow machine)
await win.evaluate(async () => {
  const data = await window.a11y.getSession(currentDir);
  const ids = data.session.steps.slice(10, 18).map((x) => x.id);
  await Promise.all([...ids.map((id, i) => window.a11y.setStep({ dir: currentDir, id, notes: 'overlap note ' + i, result: i % 2 ? 'worked' : 'did-not-work' })),
    window.a11y.attachPhoto({ dir: currentDir, id: ids[0] }), window.a11y.setStep({ dir: currentDir, id: ids[0], notes: 'overlap note 0 again' })]);
});
const overlapped = JSON.parse(await fs.readFile(path.join(runDir, 'session.json'), 'utf8')).steps.slice(10, 18);
check('eight overlapping saves, a picture and a note on the same step: every one survives on disk', overlapped.every((x, i) => (i === 0 ? x.notes === 'overlap note 0 again' && /^photos\//.test(x.photo) : x.notes === 'overlap note ' + i) && x.result === (i % 2 ? 'worked' : 'did-not-work')), JSON.stringify(overlapped.map((x) => [x.notes, !!x.photo, x.result])));
await win.click('#ses-update');
await win.waitForFunction(() => document.getElementById('ses-message').textContent.startsWith('Done'));
const rebuilt = await fs.readFile(path.join(runDir, 'report.html'), 'utf8');
check('the rebuilt report keeps the visual pictures and the screen reader part', rebuilt.includes('How the page looks to different people') && rebuilt.includes('What a screen reader would announce') && (rebuilt.match(/<figure><figcaption><strong>(?!The order the Tab)/g) || []).length === 24);
check('the rebuilt report has a "Confirmed by a person" section with the notes', rebuilt.includes('Confirmed by a person') && rebuilt.includes('Pictures had no description when read aloud'));
await win.click('#ses-back');
await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
check('back goes to the results', (await visibleScreen()) === 'screen-results');

// ---------- a second run of the same site is compared with the first ----------
await win.click('#again');
await win.waitForFunction(() => !document.getElementById('screen-home').hidden);   // the app loads the list, then shows the screen
const listed = await win.locator('#runs li').count();
check('earlier checks are listed on the home screen (the AI run and the keyboard run)', listed === 2, `${listed} listed`);
await win.waitForTimeout(1100);                       // folder names have a one-minute clock: make sure the names differ
await win.fill('#address', ADDRESS);
await win.check('#size-quick');
await win.check('#consent');
// folder name has minute precision; wait for the next minute so the two runs do not share a folder
await win.waitForTimeout(61000 - (Date.now() % 60000) + 500);
await win.click('button[type=submit]');
await win.waitForFunction(() => !document.getElementById('screen-results').hidden);
const cmp = await win.locator('#res-compare').innerText();
check('the second run says what changed since the first', /Since your last check/.test(cmp) && /0 new/.test(cmp), cmp);
check('and shows how many kinds of problem the last checks found, as counts only', await win.locator('#res-trend').isVisible() && /Your last \d+ checks/.test(await win.locator('#res-trend').innerText()) && /counts only/.test(await win.locator('#res-trend').innerText()), await win.locator('#res-trend').innerText());

// ---------- stopping ----------
await win.click('#again');
await win.waitForFunction(() => !document.getElementById('screen-home').hidden);
await win.waitForTimeout(61000 - (Date.now() % 60000) + 500);
await win.fill('#address', ADDRESS);
await win.check('#size-quick');
await win.check('#consent');
await win.click('button[type=submit]');
await win.waitForFunction(() => !document.getElementById('screen-progress').hidden);
await win.waitForFunction(() => document.getElementById('progress-text').textContent.includes('Now looking at'));
await win.click('#stop');
check('stopping is acknowledged in words', (await win.locator('#progress-text').innerText()).includes('Stopping'));
await win.waitForFunction(() => !document.getElementById('screen-results').hidden || !document.getElementById('screen-home').hidden, null, { timeout: 120000 });
const afterStop = await visibleScreen();
check('stopping ends cleanly, with partial results or an explanation', afterStop === 'screen-results' || (await win.locator('#form-error').innerText()).includes('stopped'));
if (afterStop === 'screen-results') check('a stopped check says it is only part of the picture', await win.locator('#res-stopped').isVisible());

// last, because Playwright waits for a blocked navigation to finish and would stall later clicks
await win.evaluate(() => { location.href = 'https://example.com/'; });
await win.waitForTimeout(500);
check('the window cannot be navigated away from the app', (await win.evaluate(() => location.protocol)) === 'file:');

await app.close();
await aiMock.server.close();
server.close();
await fs.rm(runs, { recursive: true, force: true });
await fs.rm(userData, { recursive: true, force: true });
console.log(`\nApp eval: ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
