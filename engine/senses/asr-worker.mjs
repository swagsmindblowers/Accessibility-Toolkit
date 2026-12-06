// Runs speech recognition on its own thread so a slow or broken model can never freeze or crash the audit.
// Messages in:  { id, samples: Float32Array (16 kHz mono) }
// Messages out: { type: 'ready' } once, then { id, ok: true, text, words: [{ text, start, end }] } or { id, ok: false, error }
import { parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const { modelsDir, model } = workerData;
try {
  const { pipeline, env } = await import('@huggingface/transformers');
  // Offline by design: the model is read from disk and never fetched from the internet.
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = modelsDir;
  env.useBrowserCache = false;
  const threads = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));   // leave room for the rest of the computer
  const asr = await pipeline('automatic-speech-recognition', `Xenova/${model}`, { dtype: 'q8', session_options: { intraOpNumThreads: threads } });
  parentPort.postMessage({ type: 'ready' });
  parentPort.on('message', async ({ id, samples }) => {
    try {
      const out = await asr(samples, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
      const words = (out.chunks || []).map((c) => ({ text: String(c.text).trim(), start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] })).filter((w) => w.text);
      parentPort.postMessage({ id, ok: true, text: String(out.text || '').trim(), words });
    } catch (e) { parentPort.postMessage({ id, ok: false, error: String(e && e.message || e) }); }
  });
} catch (e) {
  parentPort.postMessage({ type: 'failed', error: String(e && e.message || e) });
}
