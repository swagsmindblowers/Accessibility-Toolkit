// MANUAL check, not part of `npm run eval`: drives the real app against a REAL Ollama on this computer (127.0.0.1:11434).
// Needs Ollama running, a display (xvfb-run -a node evals/manual/real-ollama.mjs) and network access for the download.
// It downloads the first recommended model (about 3.4 GB) if it is not there yet, and takes screenshots into ./out-real-ollama/.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const electronPath = createRequire(import.meta.url)('electron');
const shots = path.join(here, '..', '..', 'out-real-ollama'); await fs.mkdir(shots, { recursive: true });
const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-real-')); const runs = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-real-runs-'));
const app = await electron.launch({ executablePath: electronPath, args: [path.join(here, '..', '..', 'app', 'main.mjs'), '--no-sandbox'], timeout: 60000,
  env: { ...process.env, A11Y_APP_TEST: '1', A11Y_NO_SANDBOX: '1', A11Y_RUNS_DIR: runs, A11Y_TEST_USERDATA: userData, A11Y_TEST_SAFESTORAGE: '1', A11Y_SHOW: '1' } });
const win = await app.firstWindow(); win.setDefaultTimeout(600000);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 1400));
const log = (m) => console.log(m);
await win.click('#open-ai');
await win.check('#ai-where-local');
await win.waitForFunction(() => !/Looking for Ollama/.test(document.getElementById('ai-local-status').textContent));
log('status: ' + await win.locator('#ai-local-status').innerText());
log('downloaded (vision, local): ' + (await win.locator('input[name=ai-local-model]').evaluateAll((l) => l.map((x) => x.value))).join(', '));
log('hidden note: ' + (await win.locator('#ai-local-hidden').innerText().catch(() => '')));
log('recommended:\n  ' + (await win.locator('#ai-recommended li').allInnerTexts()).map((t) => t.replace(/\n+/g, ' | ')).join('\n  '));
await win.screenshot({ path: path.join(shots, '1-local-before.png') });
const mdBtn = win.locator('#ai-recommended li:nth-of-type(1) button');
if (!(await mdBtn.isDisabled())) {
  await mdBtn.click();
  let last = -1; const t0 = Date.now();
  for (;;) {
    await win.waitForTimeout(3000);
    const t = await win.locator('#ai-pull-text').innerText(); const pct = await win.evaluate(() => Number(document.getElementById('ai-pull-bar').value));
    if (pct !== last) { log(`  ${Math.round((Date.now() - t0) / 1000)} s: ${t}`); last = pct; }
    if (pct >= 15 && !global.shotMid) { global.shotMid = true; await win.screenshot({ path: path.join(shots, '2-downloading.png') }); }
    if (/is ready/.test(await win.locator('#ai-message').innerText()) || /did not finish|not running|cannot read|stopped/.test(t)) break;
  }
}
log('message: ' + await win.locator('#ai-message').innerText());
log('downloaded now: ' + (await win.locator('input[name=ai-local-model]').evaluateAll((l) => l.map((x) => x.value))).join(', '));
await win.screenshot({ path: path.join(shots, '3-local-after.png') });
await win.check('input[name=ai-local-model]');
await win.click('#ai-form button[type=submit]');
await win.waitForFunction(() => /^Saved/.test(document.getElementById('ai-message').textContent));
await win.click('#ai-test');
const t1 = Date.now();
await win.waitForFunction(() => /It worked|did not work|did not describe/.test(document.getElementById('ai-message').textContent), null, { timeout: 600000 });
log(`test (${Math.round((Date.now() - t1) / 1000)} s): ` + await win.locator('#ai-message').innerText());
await win.screenshot({ path: path.join(shots, '4-test.png') });
await app.close();
await fs.rm(userData, { recursive: true, force: true }); await fs.rm(runs, { recursive: true, force: true });
