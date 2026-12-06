// Working out what an embedded player or a media link is, from its address alone. Never fetches anything.

const HOSTS = [
  { provider: 'YouTube', kind: 'video', test: /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/ },
  { provider: 'Vimeo', kind: 'video', test: /(^|\.)vimeo\.com$/ },
  { provider: 'Wistia', kind: 'video', test: /(^|\.)(wistia\.com|wistia\.net)$/ },
  { provider: 'Loom', kind: 'video', test: /(^|\.)loom\.com$/ },
  { provider: 'SoundCloud', kind: 'audio', test: /(^|\.)soundcloud\.com$/ },
  { provider: 'Spotify', kind: 'audio', test: /(^|\.)spotify\.com$/ },
];
const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|oga|aac|flac|opus)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;

// { provider, kind, autoplay } for an embed address, or null if it is not a known player.
export function embedInfo(src) {
  let u; try { u = new URL(src, 'https://x.invalid/'); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const h = HOSTS.find((x) => x.test.test(host));
  if (!h) return null;
  let autoplay = false;
  for (const [k, v] of u.searchParams) if (/^auto_?play$/i.test(k) && /^(1|true|yes)$/i.test(v)) autoplay = true;
  return { provider: h.provider, kind: h.kind, autoplay };
}

// 'audio' | 'video' | null for a link to a media file
export function mediaLinkKind(href) {
  let p; try { p = new URL(href, 'https://x.invalid/').pathname; } catch { return null; }
  return AUDIO_EXT.test(p) ? 'audio' : VIDEO_EXT.test(p) ? 'video' : null;
}
