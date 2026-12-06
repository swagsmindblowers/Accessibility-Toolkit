// Offline speech recognition (Whisper, English). Everything about starting it, stopping it and failing safely lives here.
// A speech model is the most likely part of the program to be slow, to run out of memory or to be missing files, so:
//   - the files are checked first (a missing one is an ordinary "not available", not a crash),
//   - it runs on a separate thread,
//   - starting it and every transcription have a time limit, and when one is hit the thread is stopped for good.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// Inside the packaged app the models sit next to the archive, because a worker thread cannot read from inside it.
const unpacked = (p) => { const u = p.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'); return u !== p && fs.existsSync(u) ? u : p; };
export const modelsRoot = () => unpacked(path.join(here, '..', '..', 'models'));
export const DEFAULT_MODEL = 'whisper-tiny.en';
export const SAMPLE_RATE = 16000;

// Throws a plain-English Error if anything the model needs is missing or the wrong size.
export function preflightAsr({ model = DEFAULT_MODEL, root = modelsRoot() } = {}) {
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')); } catch { throw new Error('the list of speech model files is missing'); }
  const m = manifest.models && manifest.models[model];
  if (!m) throw new Error(`there is no speech model called ${model}`);
  const missing = [];
  for (const [file, want] of Object.entries(m.files)) {
    const p = path.join(root, 'files', 'Xenova', model, file);
    let size = -1; try { size = fs.statSync(p).size; } catch { /* missing */ }
    if (size !== want.size) missing.push(file);
  }
  if (missing.length) throw new Error(`the speech model files are missing or damaged: ${missing.join(', ')}`);
  return path.join(root, 'files');
}

const withTimeout = (promise, ms, what) => {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds`)), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
};

// How long a transcription may take before it is given up on: 30 seconds plus 4 seconds for each second of audio, which is
// far slower than any computer that can run the model at all.
export const transcribeLimit = (seconds) => 30000 + seconds * 4000;

// options: model, root, startTimeout (ms), workerFile (tests only)
export async function createAsr({ model = DEFAULT_MODEL, root, startTimeout = 90000, workerFile, mediaLimit = 3 } = {}) {
  const modelsDir = preflightAsr({ model, root });
  const file = workerFile || unpacked(path.join(here, 'asr-worker.mjs'));
  const worker = new Worker(pathToFileURL(file), { workerData: { modelsDir, model } });
  let dead = null;
  const pending = new Map();
  let nextId = 1;
  const die = (why) => {
    if (dead) return;
    dead = why;
    for (const p of pending.values()) p.reject(new Error(why));
    pending.clear();
    worker.terminate().catch(() => {});
  };
  worker.on('error', (e) => die(`the speech worker stopped: ${e && e.message || e}`));
  worker.on('exit', (code) => die(`the speech worker exited (${code})`));
  const ready = new Promise((resolve, reject) => {
    worker.on('message', (m) => {
      if (m.type === 'ready') resolve();
      else if (m.type === 'failed') { reject(new Error(m.error)); die(m.error); }
      else if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        if (m.ok) p.resolve(m); else p.reject(new Error(m.error));
      }
    });
    worker.on('error', reject);
    worker.on('exit', () => reject(new Error('the speech worker exited before it was ready')));
  });
  try { await withTimeout(ready, startTimeout, 'starting speech checking'); } catch (e) { die(e.message); throw e; }

  // samples: Float32Array of 16 kHz mono audio. The time allowed grows with the length of the audio.
  const transcribe = (samples, { timeoutMs } = {}) => {
    if (dead) return Promise.reject(new Error(dead));
    const seconds = samples.length / SAMPLE_RATE;
    const limit = timeoutMs ?? transcribeLimit(seconds);
    const id = nextId++;
    const t0 = Date.now();
    const p = new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, samples }, [samples.buffer]); });
    return withTimeout(p, limit, 'transcribing').then((m) => ({ text: m.text, words: m.words, seconds: +seconds.toFixed(1), took: Date.now() - t0 }),
      (e) => { if (/took longer/.test(e.message)) die(e.message); throw e; });
  };
  return { transcribe, terminate: () => { die('stopped'); return worker.terminate().catch(() => {}); }, isDead: () => !!dead, model, budget: { left: mediaLimit }, cache: new Map() };
}
