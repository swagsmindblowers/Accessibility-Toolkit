// Downloads the speech models into models/files/, checking every file against models/manifest.json (size and SHA-256).
//   node tools/fetch-models.mjs                 download the default model (whisper-tiny.en) if it is missing or wrong
//   node tools/fetch-models.mjs --all           also download whisper-base.en
//   node tools/fetch-models.mjs --pin           (maintainers only) work out the sizes and hashes of what is on the server
//                                               at the pinned revisions and write them into the manifest
// The models are Whisper (OpenAI, MIT) in the ONNX form published by Xenova on Hugging Face (Apache-2.0). They are not
// committed to git. The files are needed at build time so they can be bundled into the installer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const manifestPath = path.join(root, 'manifest.json');
const FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'];
export const DEFAULT_MODEL = 'whisper-tiny.en';

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});
const url = (name, rev, file) => `https://huggingface.co/Xenova/${name}/resolve/${rev}/${file}`;

async function download(name, rev, file, dest) {
  const res = await fetch(url(name, rev, file), { redirect: 'follow', headers: { 'user-agent': 'a11y-toolkit model fetch' } });
  if (!res.ok) throw new Error(`${file}: the server answered ${res.status}`);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  await fsp.rename(tmp, dest);
}

const args = process.argv.slice(2);
const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));

if (args.includes('--pin')) {
  const tmpDir = path.join(root, 'files');
  for (const [name, m] of Object.entries(manifest.models)) {
    for (const f of FILES) {
      const dest = path.join(tmpDir, 'Xenova', name, f);
      await download(name, m.revision, f, dest);
      m.files[f] = { size: fs.statSync(dest).size, sha256: await sha256(dest) };
      console.log('pinned', name, f, m.files[f].size);
    }
  }
  await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  process.exit(0);
}

const wanted = args.includes('--all') ? Object.keys(manifest.models) : [DEFAULT_MODEL];
let bad = 0;
for (const name of wanted) {
  const m = manifest.models[name];
  if (!m) throw new Error(`Unknown model: ${name}`);
  for (const f of FILES) {
    const want = m.files[f];
    const dest = path.join(root, 'files', 'Xenova', name, f);
    const ok = async () => fs.existsSync(dest) && fs.statSync(dest).size === want.size && (await sha256(dest)) === want.sha256;
    if (await ok()) continue;
    console.log(`downloading ${name}/${f} (${(want.size / 1048576).toFixed(1)} MB)`);
    await download(name, m.revision, f, dest);
    if (!(await ok())) { console.error(`CHECK FAILED for ${name}/${f}: the file does not match the pinned size and hash`); await fsp.rm(dest, { force: true }); bad++; }
  }
}
if (bad) process.exit(1);
console.log('models ready:', wanted.join(', '));
