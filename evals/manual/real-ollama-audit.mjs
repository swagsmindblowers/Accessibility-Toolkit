// MANUAL check: runs the engine's AI judges on two fixture pages with a REAL model through a REAL Ollama (127.0.0.1:11434).
// Needs a vision model already downloaded (default moondream:latest). Prints what the model said, so a person can judge it.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAudit } from '../../engine/index.mjs';
import { LOCAL_URL } from '../../engine/ai/ollama.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'broken-site');
const model = process.argv[2] || 'moondream:latest';
const site = http.createServer(async (req, res) => { const p = req.url.split('?')[0]; try { const b = await fs.readFile(path.join(root, p)); res.writeHead(200, { 'content-type': p.endsWith('.png') ? 'image/png' : 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end('no'); } });
await new Promise((r) => site.listen(0, r));
const O = `http://localhost:${site.address().port}`;
const t0 = Date.now();
const res = await runAudit({ urls: [`${O}/ai-alt.html`, `${O}/ai-text.html`], delay: 0, senses: { reading: false, sight: 2, ocr: false }, noSandbox: !!process.env.A11Y_NO_SANDBOX,
  ai: { enabled: true, settings: { kind: 'ollama', service: 'ollama', baseUrl: `${LOCAL_URL}/v1`, model, local: true, prices: { inputPerM: 0, outputPerM: 0 }, costKnown: true, timeoutMs: 240000 }, consent: { accepted: true, provider: 'ollama', model }, cap: null, maxCalls: 12 } }, (e) => e.type === 'log' && console.log(e.message));
console.log(`took ${Math.round((Date.now() - t0) / 1000)} s; AI summary: ${JSON.stringify(res.crawl.ai)}`);
for (const p of res.pages) for (const f of p.custom.filter((x) => x.id.startsWith('ai-'))) console.log(`${p.url.split('/').pop()}: ${f.id}`, JSON.stringify(f.elements.map((e) => e.note)));
site.close();
