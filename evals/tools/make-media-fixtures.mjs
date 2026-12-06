// Regenerates the small media files used by the hearing checks: node evals/tools/make-media-fixtures.mjs
// Needs ffmpeg on this machine. The results are committed, so CI does not need ffmpeg.
//   tone.mp3       4 seconds of a plain tone (no speech)
//   clip.mp4       4 seconds of moving picture with the tone (H.264 and AAC)
//   speech.mp3     an 11 second public-domain speech clip (John F. Kennedy, 1961 inaugural address) with a known transcript
//   speech.mp4     the same speech with a picture
// speech.wav comes from the transformers.js documentation samples and is converted to a small mono mp3.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'broken-site');
const run = (args) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' }); if (r.status !== 0) throw new Error('ffmpeg failed: ' + args.join(' ')); };
const f = (n) => path.join(out, n);

run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ac', '1', '-ar', '22050', '-q:a', '8', f('tone.mp3')]);
run(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '35', '-c:a', 'aac', '-b:a', '24k', '-shortest', f('clip.mp4')]);

const wav = path.join(out, '..', 'tools', 'jfk.wav');
if (!fs.existsSync(wav)) {
  const res = await fetch('https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav');
  if (!res.ok) throw new Error('could not download the speech sample: ' + res.status);
  fs.writeFileSync(wav, Buffer.from(await res.arrayBuffer()));
}
run(['-i', wav, '-ac', '1', '-ar', '16000', '-q:a', '6', f('speech.mp3')]);
run(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15:duration=11', '-i', wav, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '35',
  '-c:a', 'aac', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-shortest', f('speech.mp4')]);
fs.rmSync(wav, { force: true });
for (const n of ['tone.mp3', 'clip.mp4', 'speech.mp3', 'speech.mp4']) console.log(n.padEnd(12), fs.statSync(f(n)).size, 'bytes');
