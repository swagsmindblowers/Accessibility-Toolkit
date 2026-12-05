// Reads the words inside pictures, so a picture of text can be compared with its alt text.
// Offline: the OCR engine (tesseract.js-core) and the English model ship as npm packages and are loaded from disk.
// English only, and it will miss stylised, tiny, curved or handwritten text. It is an estimate, not a guarantee.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Inside the packaged app these packages are unpacked next to the archive, because worker threads cannot read the archive.
const unpacked = (p) => {
  const u = p.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  return u !== p && fs.existsSync(u) ? u : p;
};
export const dataDir = () => unpacked(path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int'));

// Every core file the worker may ask for. tesseract.js picks one at run time from the machine's CPU features, so all
// of them must be present. If one is missing the worker throws an error nobody can catch and the program dies, so the
// files are checked first and a missing one becomes an ordinary "picture reading is not available".
const CORE_FILES = ['tesseract-core', 'tesseract-core-lstm', 'tesseract-core-simd', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd', 'tesseract-core-relaxedsimd-lstm'];
export function preflight({ coreDir } = {}) {
  const dir = coreDir ?? unpacked(path.dirname(require.resolve('tesseract.js-core/package.json')));
  const missing = CORE_FILES.filter((f) => !fs.existsSync(path.join(dir, f + '.js')) || !fs.existsSync(path.join(dir, f + '.wasm')));
  if (missing.length) throw new Error(`these files are missing: ${missing.join(', ')}`);
  const lang = path.join(dataDir(), 'eng.traineddata.gz');
  if (!fs.existsSync(lang)) throw new Error('the English language file is missing');
}

const withTimeout = (promise, ms, what) => {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`${what} took longer than ${ms / 1000} seconds`)), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
};

export async function createOcr({ coreDir, startTimeout = 30000, readTimeout = 20000 } = {}) {
  preflight({ coreDir });
  const { createWorker } = require('tesseract.js');
  const workerPath = unpacked(path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'src', 'worker-script', 'node', 'index.js'));
  // cacheMethod 'none': never write a copy of the language file into whatever folder the app was started from
  const worker = await withTimeout(createWorker('eng', 1, { langPath: dataDir(), gzip: true, cacheMethod: 'none', workerPath, logger: () => {} }), startTimeout, 'starting picture reading');
  let chain = Promise.resolve();          // the worker does one picture at a time
  const recognise = (buffer) => {
    const run = chain.then(async () => {
      const r = await withTimeout(worker.recognize(buffer, {}, { blocks: true, text: true }), readTimeout, 'reading one picture');
      const words = (r.data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
        .map((w) => ({ text: w.text, confidence: w.confidence }));
      return { text: (r.data.text || '').trim(), words };
    });
    chain = run.catch(() => {});
    return run;
  };
  return { recognise, terminate: () => worker.terminate(), budget: { left: 40 }, cache: new Map() };
}

// ---- pure helpers (tested directly) ----
const toks = (t) => String(t).toLowerCase().match(/[a-z0-9]+/g) || [];

// The words the recogniser is fairly sure of, as lower-case tokens.
export function readableTokens(words, minConfidence = 70) {
  return words.filter((w) => w.confidence >= minConfidence && /[a-z]/i.test(w.text)).flatMap((w) => toks(w.text));
}

// What share of the picture's longer words (3 or more letters) also appear in the alt text. 1 when there are none.
export function altCoverage(tokens, alt) {
  const have = new Set(toks(alt));
  const sig = tokens.filter((t) => t.length >= 3);
  if (!sig.length) return 1;
  return sig.filter((t) => have.has(t)).length / sig.length;
}

export const significant = (tokens) => tokens.filter((t) => t.length >= 3).length;
export const wordish = (tokens) => tokens.filter((t) => t.length >= 2).length;
