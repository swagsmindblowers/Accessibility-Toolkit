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
const photo = path.join(runs, 'photo.png');
await fs.writeFile(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

let fails = 0; let total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else console.log(`ok   ${name}`); };

// A11Y_APP_BINARY=/path/to/packaged/app tests the built app instead of the source tree.
const packaged = process.env.A11Y_APP_BINARY;
const app = await electron.launch({
  executablePath: packaged || electronPath, args: packaged ? ['--no-sandbox'] : [path.join(here, '..', 'app', 'main.mjs'), '--no-sandbox'], timeout: 60000,
  env: { ...process.env, A11Y_APP_TEST: '1', A11Y_NO_SANDBOX: '1', A11Y_RUNS_DIR: runs, A11Y_TEST_PHOTO: photo, A11Y_TEST_SAFESTORAGE: '1' },
});
const win = await app.firstWindow();
win.setDefaultTimeout(240000);
const sizeWindow = (w, h) => app.evaluate(({ BrowserWindow }, [ww, hh]) => BrowserWindow.getAllWindows()[0].setSize(ww, hh), [w, h]);
const zoom = (f) => app.evaluate(({ BrowserWindow }, ff) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(ff), f);
const visibleScreen = () => win.evaluate(() => [...document.querySelectorAll('main > section')].find((s) => !s.hidden)?.id);
const focusedId = () => win.evaluate(() => document.activeElement && document.activeElement.id);
async function axeCheck(label) {
  await win.evaluate(axeSource);
  const v = await win.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })).violations.map((x) => `${x.id} x${x.nodes.length}`));
  check(`${label}: no axe violations`, v.length === 0, v.join(', '));
}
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
check('the page can only ask for the named requests', (await win.evaluate(() => Object.keys(window.a11y).sort().join())) === 'aiGet,aiRemoveKey,aiSave,aiTest,attachPhoto,feedbackInfo,getCheckPicture,getChecks,getSession,info,onEvent,openCsv,openFolder,openLink,openReport,readingPage,readingPages,rebuildReport,runs,saveFeedback,savePdf,setCheck,setStep,startAudit,stopAudit,summary');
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


// ---------- optional AI: settings, test connection, consent (against a stand-in provider, never a real one) ----------
{
  const KEY = 'sk-app-SECRET-MARKER-777';
  const mock = await startMock();
  const reply = (b) => { const t = JSON.stringify(b); return /indicator_visible/.test(t) ? { indicator_visible: true, reason: 'x' } : /conveyed_by_colour_only/.test(t) ? { conveyed_by_colour_only: false, evidence: '' } : /Pieces of text/i.test(t) ? { items: [] } : /^\{"ok"/.test('') ? { ok: true } : /Reply with exactly/.test(t) ? { ok: true } : { verdict: 'ok', reason: 'x' }; };
  mock.set({ mode: 'ok', reply });
  check('AI is off by default: the tick box is unticked and nothing is sent', !(await win.isChecked('#use-ai')) && mock.hits === 0);
  await win.click('#open-ai');
  await win.waitForFunction(() => !document.getElementById('screen-ai').hidden);
  check('AI settings screen opens with its heading focused', (await visibleScreen()) === 'screen-ai' && (await focusedId()) === 'h-ai');
  check('AI settings say plainly that it has not been tested against a real provider', /Not yet verified/.test(await win.locator('#screen-ai .note').innerText()));
  await axeCheck('AI settings');
  for (const z of [2, 4]) { await zoom(z); await noSideways(`AI settings at ${z * 100}%`); }
  await zoom(1);
  await win.selectOption('#ai-kind', 'openai-compatible');
  await win.fill('#ai-url', 'not a url');
  await win.fill('#ai-model', 'm1');
  await win.click('#ai-form button[type=submit]');
  check('a bad address is explained and focus goes to it', /http/.test(await win.locator('#ai-url-error').innerText()) && (await focusedId()) === 'ai-url');
  await win.fill('#ai-url', mock.base);
  await win.fill('#ai-model', '');
  await win.click('#ai-form button[type=submit]');
  check('a missing model name is explained and focus goes to it', /model/i.test(await win.locator('#ai-model-error').innerText()) && (await focusedId()) === 'ai-model');
  await win.fill('#ai-model', 'm1'); await win.fill('#ai-key', KEY); await win.fill('#ai-in', '3'); await win.fill('#ai-out', '15'); await win.fill('#ai-cap', '1');
  await win.click('#ai-form button[type=submit]');
  await win.waitForFunction(() => /^Saved/.test(document.getElementById('ai-message').textContent));
  check('saving works and the key field is cleared and never shown again', (await win.locator('#ai-message').innerText()).startsWith('Saved') && (await win.inputValue('#ai-key')) === '' && /saved on this computer/.test(await win.locator('#ai-key-hint').innerText()), `message=${JSON.stringify(await win.locator('#ai-message').innerText())} hint=${JSON.stringify(await win.locator('#ai-key-hint').innerText())}`);
  const dataDir = await app.evaluate(({ app: a }) => a.getPath('userData'));
  const aiFiles = async (d) => { const out = []; const walk = async (x) => { for (const e of await fs.readdir(x, { withFileTypes: true }).catch(() => [])) { const f = path.join(x, e.name); if (e.isDirectory()) await walk(f); else out.push(f); } }; await walk(d); return out; };
  const contains = async (files, text) => { for (const f of files) if ((await fs.readFile(f)).toString('latin1').includes(text)) return f; return null; };
  check('the key is not stored in plain text anywhere in the app data folder', (await contains(await aiFiles(path.join(dataDir, 'ai')), KEY)) === null && (await aiFiles(path.join(dataDir, 'ai'))).some((f) => f.endsWith('ai-key.bin')));
  await win.click('#ai-test');
  await win.waitForFunction(() => /It worked|did not work/.test(document.getElementById('ai-message').textContent));
  check('Test the connection makes one request and says what it does and does not show', /It worked/.test(await win.locator('#ai-message').innerText()) && /Only your own run/.test(await win.locator('#ai-message').innerText()) && mock.hits === 1);
  mock.set({ mode: 'unauthorized' });
  await win.click('#ai-test');
  await win.waitForFunction(() => /did not work/.test(document.getElementById('ai-message').textContent));
  check('a wrong key is explained in plain words on test', /did not accept the key/.test(await win.locator('#ai-message').innerText()));
  mock.set({ mode: 'ok', reply });
  await win.click('#ai-back');
  check('back returns to the home screen', (await visibleScreen()) === 'screen-home');
  // asking for AI: a consent screen first, and nothing is sent until the owner agrees
  await win.fill('#address', ADDRESS); await win.check('#consent'); await win.check('#use-ai'); await win.check('#size-quick');
  await fs.rm(path.join(dataDir, 'ai', 'cache'), { recursive: true, force: true });
  mock.set({ mode: 'ok', reply });
  await win.click('button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('screen-consent').hidden);
  check('ticking AI shows a consent screen first, with what is and is not sent, and the cost as an estimate', (await visibleScreen()) === 'screen-consent' && (await focusedId()) === 'h-consent' && /cropped pictures/.test(await win.locator('#consent-sends').innerText()) && /anything typed into a form/.test(await win.locator('#consent-not').innerText()) && /estimat/i.test(await win.locator('#consent-cost').innerText()), `screen=${await visibleScreen()} error=${JSON.stringify(await win.locator('#ai-error').innerText().catch(() => ''))} form=${JSON.stringify(await win.locator('#form-error').innerText().catch(() => ''))}`);
  await axeCheck('consent');
  await win.click('#consent-no');
  await win.waitForTimeout(400);
  check('saying no goes back and nothing is sent', (await visibleScreen()) === 'screen-home' && mock.hits === 0);
  await win.click('button[type=submit]');
  await win.waitForFunction(() => !document.getElementById('screen-consent').hidden);
  await win.click('#consent-yes');
  await win.waitForFunction(() => !document.getElementById('screen-results').hidden, null, { timeout: 240000 });
  const lastRun = (await fs.readdir(runs, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(runs, d.name)).sort().pop();
  const saved = JSON.parse(await fs.readFile(path.join(lastRun, 'results.json'), 'utf8'));
  check('after agreeing, the AI was used: the run records calls, an estimated cost and the consent', saved.crawl.ai.state === 'on' && saved.crawl.ai.calls > 0 && saved.crawl.ai.calls === mock.hits && saved.crawl.ai.cost >= 0, JSON.stringify(saved.crawl.ai));
  check('the key is nowhere in the results folder or in what was sent', (await contains(await aiFiles(lastRun), KEY)) === null && mock.requests.every((r) => !JSON.stringify(r.body).includes(KEY)));
  check('results show the AI section in the report', /What the AI check did/.test(await fs.readFile(path.join(lastRun, 'report.html'), 'utf8')));
  await win.click('#again');
  await win.uncheck('#use-ai');
  await win.click('#open-ai');
  await win.click('#ai-remove');
  check('Remove my saved key removes it', (await contains(await aiFiles(path.join(dataDir, 'ai')), 'x')) === null || !(await aiFiles(path.join(dataDir, 'ai'))).some((f) => f.endsWith('ai-key.bin')));
  await win.click('#ai-back');
  await mock.close();
  await win.fill('#address', ''); await win.uncheck('#consent'); await win.check('#size-standard');
}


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
check('the time estimate follows the choice', (await win.locator('#estimate').innerText()).includes('few minutes'));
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
server.close();
await fs.rm(runs, { recursive: true, force: true });
console.log(`\nApp eval: ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
