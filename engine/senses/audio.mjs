// Getting audio out of a media file: fetch it politely, then let Chrome decode it (Chrome already knows mp3, AAC, Ogg, WebM...).
// No audio library is shipped. Chrome's own decoder does the work in a spare page.
export const MAX_BYTES = 40 * 1024 * 1024;
export const MAX_SECONDS = 180;

// Fetches a media file with the same browser identity as the audit. Returns { bytes } or { error } (never throws).
export async function fetchMedia(context, url, { maxBytes = MAX_BYTES, timeout = 30000 } = {}) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { error: 'not a web address' };
    // ask for the size first, so a huge file is never downloaded
    const head = await context.request.fetch(u.href, { method: 'HEAD', timeout: 10000 }).catch(() => null);
    const len = head && head.ok() ? +head.headers()['content-length'] : NaN;
    if (Number.isFinite(len) && len > maxBytes) return { error: `the file is ${(len / 1048576).toFixed(0)} MB, over the ${(maxBytes / 1048576).toFixed(0)} MB limit` };
    const res = await context.request.get(u.href, { timeout });
    if (!res.ok()) return { error: `the server answered ${res.status()}` };
    const bytes = await res.body();
    if (bytes.length > maxBytes) return { error: 'the file is too large' };
    if (!bytes.length) return { error: 'the file is empty' };
    return { bytes, type: res.headers()['content-type'] || '' };
  } catch (e) { return { error: String(e.message || e).split('\n')[0] }; }
}

// Runs in a spare page: decode to 16 kHz mono and hand back 16-bit samples as base64 (small enough to move around).
function inPageDecode({ b64, maxSeconds }) {
  return (async () => {
    const bin = atob(b64);
    const ab = new ArrayBuffer(bin.length);
    const view = new Uint8Array(ab);
    for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
    const ctx = new AudioContext({ sampleRate: 16000 });
    let buf;
    try { buf = await ctx.decodeAudioData(ab); } finally { ctx.close().catch(() => {}); }
    const n = Math.min(buf.length, Math.floor(maxSeconds * 16000));
    const mono = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
    const pcm = new Int16Array(n);
    let peak = 0;
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, mono[i])); pcm[i] = v * 32767; peak = Math.max(peak, Math.abs(v)); }
    const out = new Uint8Array(pcm.buffer);
    let s = '';
    for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
    return { b64: btoa(s), seconds: n / 16000, fullSeconds: buf.length / 16000, peak };
  })();
}

// bytes: Buffer. Returns { samples: Float32Array, seconds, fullSeconds, peak } or { error }. Never throws.
export async function decodeAudio(context, bytes, { maxSeconds = MAX_SECONDS } = {}) {
  const page = await context.newPage();
  try {
    const r = await page.evaluate(inPageDecode, { b64: bytes.toString('base64'), maxSeconds });
    const pcm = new Int16Array(Buffer.from(r.b64, 'base64').buffer.slice(0));
    const samples = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    return { samples, seconds: r.seconds, fullSeconds: r.fullSeconds, peak: r.peak };
  } catch (e) {
    const m = String(e.message || e);
    return { error: /decode|EncodingError|unable/i.test(m) ? 'this is not audio the browser can read, or it has no sound track' : m.split('\n')[0] };
  } finally { await Promise.race([page.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); }
}

// Fetches a small text file such as a caption file. Returns { text } or { error }. Never throws.
export async function fetchText(context, url, { maxBytes = 2 * 1024 * 1024, timeout = 15000 } = {}) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { error: 'not a web address' };
    const res = await context.request.get(u.href, { timeout });
    if (!res.ok()) return { error: `the server answered ${res.status()}` };
    const body = await res.body();
    if (body.length > maxBytes) return { error: 'the file is too large' };
    return { text: body.toString('utf8') };
  } catch (e) { return { error: String(e.message || e).split('\n')[0] }; }
}
