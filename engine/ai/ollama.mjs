// Running an AI model on this computer through Ollama (a free program the owner installs from ollama.com).
// Everything here talks to Ollama on this computer only (127.0.0.1). Never throws.
import { isLoopbackHost, hostOf } from './services.mjs';

export const LOCAL_URL = 'http://127.0.0.1:11434';
export const REGISTRY = 'https://registry.ollama.ai';
export const INSTALL_URL = 'https://ollama.com/download';

// Models that can read pictures. Sizes are the download sizes from Ollama's library on 30 December 2026; the app asks the library for the
// current size before showing it, and falls back to these. Only models that passed the app's own basic check ("Test it") in our trials are
// offered. Smaller ones were tried and left out: moondream (1.7 GB) and granite3.2-vision:2b (2.4 GB) could not follow the answer format or
// judged a simple example wrongly, and qwen2.5vl:3b (3.2 GB) judged a simple example wrongly. That was a handful of trials on one computer.
export const RECOMMENDED = [
  { id: 'gemma3:4b', name: 'Gemma 3 (4 billion)', tag: 'Recommended', sizeBytes: 3.35e9, memoryGb: 8, note: 'The smallest one that passed our basic check. Fine for most computers with 8 GB of memory or more.' },
  { id: 'qwen2.5vl:7b', name: 'Qwen 2.5 VL (7 billion)', tag: 'Larger', sizeBytes: 5.97e9, memoryGb: 16, note: 'Also passed our basic check. Larger, so slower, and it needs a computer with plenty of memory.' },
];

const CLOUD_NAME = /(^|[:\-])cloud$/i;
export const isCloudModel = (m) => !!(m && (m.remote_host || m.remote_model || CLOUD_NAME.test(String(m.name || m.model || ''))));
export const assertLoopback = (base) => isLoopbackHost(hostOf(base));

async function getJson(fetchFn, url, opts = {}, timeoutMs = 4000) {
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), timeoutMs);
  try { const res = await fetchFn(url, { ...opts, signal: ac.signal }); if (!res.ok) return { status: res.status }; return { status: res.status, json: await res.json() }; }
  catch { return { status: 0 }; } finally { clearTimeout(timer); }
}

export async function ollamaStatus(base = LOCAL_URL, fetchFn = globalThis.fetch) {
  if (!assertLoopback(base)) return { running: false, reason: 'not-local' };
  const r = await getJson(fetchFn, `${base}/api/version`, {}, 2500);
  return r.json ? { running: true, version: r.json.version || null } : { running: false, reason: 'not-running' };
}

async function visionOf(fetchFn, base, name) {
  const r = await getJson(fetchFn, `${base}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }) }, 8000);
  const j = r.json;
  if (!j) return false;
  if (Array.isArray(j.capabilities)) return j.capabilities.includes('vision');
  // older Ollama versions do not list capabilities: a picture reader has a "projector"
  return !!(j.projector_info || (j.details && Array.isArray(j.details.families) && j.details.families.some((f) => /clip|mllama/i.test(f))));
}

// Models already downloaded that can read pictures and really run here. Ollama's cloud-hosted models are left out
// because they send the data to another company.
export async function localModels(base = LOCAL_URL, fetchFn = globalThis.fetch) {
  if (!assertLoopback(base)) return { ok: false, reason: 'not-local', models: [], hidden: { cloud: 0, noVision: 0 } };
  const r = await getJson(fetchFn, `${base}/api/tags`, {}, 5000);
  if (!r.json) return { ok: false, reason: 'not-running', models: [], hidden: { cloud: 0, noVision: 0 } };
  const hidden = { cloud: 0, noVision: 0 };
  const models = [];
  for (const m of (r.json.models || [])) {
    const name = m.name || m.model;
    if (!name) continue;
    if (isCloudModel(m)) { hidden.cloud++; continue; }
    if (!(await visionOf(fetchFn, base, name))) { hidden.noVision++; continue; }
    models.push({ id: name, sizeBytes: m.size || null });
  }
  return { ok: true, models, hidden };
}

// Download size of each model, from Ollama's library (the pieces add up). Falls back to the built-in figure.
export async function modelSizes(ids, { registry = REGISTRY, fetchFn = globalThis.fetch } = {}) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    const [name, tag = 'latest'] = id.split(':');
    const fallback = (RECOMMENDED.find((r) => r.id === id) || {}).sizeBytes || null;
    const r = await getJson(fetchFn, `${registry}/v2/library/${name}/manifests/${tag}`, { headers: { accept: 'application/vnd.docker.distribution.manifest.v2+json' } }, 6000);
    const layers = r.json && Array.isArray(r.json.layers) ? r.json.layers : null;
    out[id] = layers ? { bytes: layers.reduce((n, l) => n + (+l.size || 0), 0), fromLibrary: true } : { bytes: fallback, fromLibrary: false };
  }));
  return out;
}

// Downloads a model. onProgress({ status, completed, total, percent }) is called as it goes. Resolves { ok } or { ok:false, reason }.
// Cancelling (the signal) stops the download; what was already fetched is kept by Ollama, so starting again carries on.
// expectedTotal is the download size we showed the owner. Ollama only announces each piece when it reaches it, so its own total grows as it goes;
// using the size we expect keeps the bar honest and never moving backwards.
export async function pullModel({ base = LOCAL_URL, model, fetchFn = globalThis.fetch, onProgress = () => {}, signal, expectedTotal = 0 }) {
  if (!assertLoopback(base)) return { ok: false, reason: 'not-local' };
  const layers = new Map();
  let res; let best = 0;
  try { res = await fetchFn(`${base}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal }); }
  catch { return signal && signal.aborted ? { ok: false, reason: 'cancelled' } : { ok: false, reason: 'not-running' }; }
  if (!res.ok) return { ok: false, reason: res.status === 404 ? 'not-found' : 'failed' };
  try {
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let success = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) return { ok: false, reason: /not found|file does not exist/i.test(j.error) ? 'not-found' : /space|disk/i.test(j.error) ? 'no-space' : 'failed', detail: String(j.error).slice(0, 200) };
        if (j.digest && j.total) layers.set(j.digest, { total: j.total, completed: j.completed || 0 });
        const seen = [...layers.values()].reduce((n, l) => n + l.total, 0), completed = [...layers.values()].reduce((n, l) => n + l.completed, 0);
        const total = Math.max(seen, expectedTotal || 0);
        best = Math.max(best, total ? Math.min(100, Math.floor((completed / total) * 100)) : 0);
        onProgress({ status: j.status || '', completed: Math.min(completed, total), total, percent: j.status === 'success' ? 100 : best });
        if (j.status === 'success') success = true;
      }
    }
    if (!success) return { ok: false, reason: 'failed' };
  } catch { return signal && signal.aborted ? { ok: false, reason: 'cancelled' } : { ok: false, reason: 'failed' }; }
  if (!(await visionOf(fetchFn, base, model))) return { ok: false, reason: 'no-vision' };
  return { ok: true };
}

export const PULL_TEXT = {
  cancelled: 'The download was stopped. What was already downloaded is kept, so starting again carries on.',
  'not-running': 'Ollama is not running. Start it, then try again.',
  'not-found': 'Ollama does not know that model name.',
  'no-space': 'There is not enough free space on this computer for the download.',
  'no-vision': 'This model downloaded, but it cannot read pictures, so it cannot be used here.',
  failed: 'The download did not finish. Check your internet connection and try again.',
  'not-local': 'For safety, the local option only works with Ollama on this same computer.',
};
