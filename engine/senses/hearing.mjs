// "Hearing": what a visitor who cannot hear, or who is bothered by sound that starts by itself, would meet.
// This file is the cheap part that runs on every page: an inventory of audio and video and the checks that need no
// speech recognition. The deeper part (transcribing and comparing captions) is added to this file in a later step.
import { makeEmitter } from './emit.mjs';
import { inPageArgs } from '../../scanners/evidence.mjs';
import { embedInfo, mediaLinkKind } from './embeds.mjs';

// Added to every page before it loads. Chrome run by a tool refuses to autoplay with sound, which would hide the problem, so
// instead of watching whether sound came out we record that the page TRIED to play something with nobody asking.
export function playHook() {
  if (window.__a11yPlayHook) return;
  window.__a11yPlayHook = true;
  window.__a11yPlays = [];
  const original = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play(...args) {
    try { window.__a11yPlays.push(this); } catch { /* never get in the page's way */ }
    return original.apply(this, args);
  };
}

// Runs in the page. Returns plain data only.
function inPageMedia(a) {
  const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
  const MEDIA_LINK = /\.(mp3|m4a|wav|ogg|oga|aac|flac|opus|mp4|webm|mov|m4v|ogv)(\?|#|$)/i;   // defined here: this function runs in the page, where module variables do not exist
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return String(u || ''); } };
  const cut = (s, n = 300) => String(s || '').slice(0, n);
  const mediaEls = [...document.querySelectorAll('video, audio')];
  const played = new Set((window.__a11yPlays || []).filter(Boolean));
  const iframes = [...document.querySelectorAll('iframe[src]')].map((f) => ({ src: abs(f.getAttribute('src')), title: f.getAttribute('title') || '', selector: H.cssPath(f), html: H.snippet(f) }));
  const links = [...document.querySelectorAll('a[href]')].filter((l) => MEDIA_LINK.test(l.getAttribute('href') || '')).slice(0, 60);
  const mediaCount = mediaEls.length + iframes.length + links.length;

  // Is there a text version or a description beside this one? Look in the smallest container that holds only this item.
  const near = (el, re) => {
    let c = el.parentElement;
    for (let i = 0; i < 3 && c && c !== document.body; i++, c = c.parentElement) {
      if (c.querySelectorAll('video, audio, iframe').length > 1) break;
      if (re.test(c.textContent || '') || c.querySelector('a[href]') && [...c.querySelectorAll('a[href]')].some((x) => re.test(x.getAttribute('href') || '') || re.test(x.textContent || ''))) return true;
    }
    // when this is the only media item on the page, a link anywhere on the page will do
    if (mediaCount === 1) return [...document.querySelectorAll('a[href], h1, h2, h3, h4, summary, button')].some((x) => re.test(x.textContent || '') || re.test(x.getAttribute('href') || ''));
    return false;
  };
  const TRANSCRIPT = /transcript/i;
  const DESCRIPTION = /audio[- ]descri|described (version|video)|descriptive (audio|video)/i;

  const elements = mediaEls.map((el) => {
    const connected = el.isConnected;
    const tracks = [...el.querySelectorAll('track')].map((t) => ({ kind: (t.getAttribute('kind') || 'subtitles').toLowerCase(), lang: t.getAttribute('srclang') || '', src: abs(t.getAttribute('src') || '') }));
    const src = el.currentSrc || el.getAttribute('src') || (el.querySelector('source') && el.querySelector('source').getAttribute('src')) || '';
    const d = H.describe(el);
    return {
      tag: el.tagName.toLowerCase(), src: abs(src), tracks, controls: el.hasAttribute('controls'),
      autoplayAttr: !!el.autoplay, scriptPlayed: played.has(el), muted: !!(el.muted || el.defaultMuted), loop: !!el.loop,
      duration: Number.isFinite(el.duration) ? el.duration : null, detached: !connected,
      transcript: TRANSCRIPT.test(el.getAttribute('aria-describedby') || '') || near(el, TRANSCRIPT),
      described: tracks.some((t) => t.kind === 'descriptions') || near(el, DESCRIPTION),
      selector: d.selector, html: d.html, thirdParty: d.thirdParty, lang: (el.closest('[lang]') || document.documentElement).getAttribute('lang') || '',
    };
  });
  // media made by script that never joined the page, such as new Audio('x.mp3').play()
  const detachedPlays = [...played].filter((el) => !el.isConnected).slice(0, 10).map((el) => ({
    tag: el.tagName.toLowerCase(), src: abs(el.currentSrc || el.getAttribute('src') || ''), muted: !!(el.muted || el.defaultMuted), loop: !!el.loop,
    duration: Number.isFinite(el.duration) ? el.duration : null,
  }));
  const linkInfo = links.map((l) => ({
    href: abs(l.getAttribute('href')), text: cut(l.textContent, 80), selector: H.cssPath(l), html: H.snippet(l), thirdParty: H.isThirdParty(l),
    transcript: near(l, TRANSCRIPT), described: near(l, DESCRIPTION),
  }));
  const framed = iframes.slice(0, 40).map((f) => { const el = document.querySelector(f.selector); return { ...f, transcript: el ? near(el, TRANSCRIPT) : false, described: el ? near(el, DESCRIPTION) : false }; });
  return { elements: elements.slice(0, 60), detachedPlays, links: linkInfo, iframes: framed, mediaCount };
}

const trim = (s, n = 200) => String(s || '').slice(0, n);
const isLong = (m) => m.loop || m.duration === null || m.duration > 3;      // WCAG 1.4.2 starts at 3 seconds of sound
const isLongMotion = (m) => m.loop || m.duration === null || m.duration > 5; // WCAG 2.2.2 starts at 5 seconds of motion

// Pure: turns what the page reported into the inventory records saved in results.json.
export function buildInventory(raw) {
  const media = [];
  for (const m of raw.elements) {
    const caps = m.tracks.filter((t) => t.kind === 'captions' || t.kind === 'subtitles');
    media.push({
      kind: m.tag, source: 'element', src: trim(m.src), thirdParty: m.thirdParty,
      captions: m.tag === 'video' ? caps.length > 0 : null, captionTracks: caps.map((t) => ({ lang: t.lang, src: trim(t.src) })),
      descriptions: m.tag === 'video' ? m.described : null, transcript: m.transcript, controls: m.controls,
      autoplay: m.autoplayAttr ? 'attribute' : m.scriptPlayed ? 'script' : false, muted: m.muted, loop: m.loop, duration: m.duration,
      selector: m.selector, html: m.html, lang: m.lang,
    });
  }
  for (const m of raw.detachedPlays) {
    media.push({ kind: m.tag, source: 'script', src: trim(m.src), thirdParty: false, captions: null, captionTracks: [], descriptions: null, transcript: false,
      controls: false, autoplay: 'script', muted: m.muted, loop: m.loop, duration: m.duration, selector: '(made by a script, not in the page)', html: `<${m.tag} src="${trim(m.src, 120)}"> started by a script` });
  }
  for (const f of raw.iframes) {
    const e = embedInfo(f.src);
    if (!e) continue;
    media.push({ kind: e.kind, source: 'embed', provider: e.provider, src: trim(f.src), thirdParty: false, captions: null, captionTracks: [], descriptions: null,
      transcript: f.transcript, controls: null, autoplay: e.autoplay ? 'embed' : false, muted: null, loop: false, duration: null, selector: f.selector, html: f.html, described: f.described });
  }
  for (const l of raw.links) {
    const kind = mediaLinkKind(l.href);
    if (!kind) continue;
    media.push({ kind, source: 'link', src: trim(l.href), thirdParty: l.thirdParty, captions: null, captionTracks: [], descriptions: kind === 'video' ? l.described : null, transcript: l.transcript,
      controls: null, autoplay: false, muted: null, loop: false, duration: null, selector: l.selector, html: l.html });
  }
  return media.slice(0, 80);
}

// Pure: the findings. Each item is { selector, html, note } so the report can show the evidence.
export function mediaFindings(media) {
  const item = (m, note) => ({ selector: m.selector, html: m.html, note });
  const sound = [], motion = [], noTranscript = [], noDescription = [];
  for (const m of media) {
    const plays = m.autoplay !== false;
    if (plays && m.source === 'embed' && m.kind === 'audio') sound.push(item(m, `${m.provider} player with autoplay in its address. It starts by itself, though the player may have its own pause button`));
    else if (plays && m.source === 'embed') sound.push(item(m, `${m.provider} player with autoplay in its address. It starts by itself (browsers often block this until the visitor interacts), though the player may have its own pause button`));
    else if (plays && m.muted === false && !m.controls && isLong(m)) sound.push(item(m, `plays by itself (${m.autoplay}) with the sound on and no pause button${m.duration ? `, ${Math.round(m.duration)} seconds long` : ''}`));
    else if (plays && m.kind === 'video' && m.muted && !m.controls && isLongMotion(m)) motion.push(item(m, `moving picture that starts by itself (${m.autoplay}), silent, with no pause button${m.loop ? ' and repeats for ever' : ''}`));
    // sound made by a script (a click sound, say) is not a recording that needs a transcript
    if (m.kind === 'audio' && m.source !== 'script' && !m.transcript) noTranscript.push(item(m, `${m.source === 'link' ? 'a link to an audio file' : m.source === 'embed' ? `${m.provider} audio player` : 'audio player'} with no transcript nearby`));
    if (m.kind === 'video' && m.described === false || m.kind === 'video' && m.descriptions === false) noDescription.push(item(m, 'no audio description track and no link to a described version'));
  }
  return { sound, motion, noTranscript, noDescription };
}

export async function mediaInventory(page, { site }) {
  const { findings, thirdParty, emit, pageLevel } = makeEmitter(page.url());
  const raw = await page.evaluate(inPageMedia, inPageArgs(site));
  const media = buildInventory(raw);
  const f = mediaFindings(media);
  const pk = (list) => ({ first: { count: list.length, items: list.slice(0, 5) }, third: { count: 0, items: [] } });
  emit({ id: 'audio-autoplay', title: 'Sound that starts by itself', severity: 'High', personas: ['blind', 'cognitive', 'deaf'], wcag: ['1.4.2'] }, pk(f.sound),
    (s) => `${s.count} audio or video item${s.count === 1 ? '' : 's'} that start${s.count === 1 ? 's' : ''} by themselves with sound and no way to pause. A screen reader user cannot hear their screen reader over it.`);
  emit({ id: 'autoplay-motion', title: 'Moving pictures that start by themselves with no pause button', severity: 'Medium', personas: ['cognitive', 'low-vision'], wcag: ['2.2.2'] }, pk(f.motion),
    (s) => `${s.count} moving picture${s.count === 1 ? '' : 's'} that last more than 5 seconds with no way to pause, stop or hide.`);
  emit({ id: 'audio-no-transcript', title: 'Audio with no written version', severity: 'Medium', personas: ['deaf', 'cognitive'], wcag: ['1.2.1'] }, pk(f.noTranscript),
    (s) => `${s.count} audio item${s.count === 1 ? '' : 's'} with no transcript beside ${s.count === 1 ? 'it' : 'them'}. The transcript may be somewhere else on the site, so please check.`);
  if (f.noDescription.length) {
    pageLevel({ id: 'audio-description-check', title: 'Videos that may need audio description', severity: 'Advisory', personas: ['blind', 'low-vision'], wcag: ['1.2.3', '1.2.5'], advisory: true },
      f.noDescription.slice(0, 5), `${f.noDescription.length} video${f.noDescription.length === 1 ? '' : 's'} with no audio description. If the pictures show something the speech does not say (text on screen, actions, who is speaking), a person needs to decide whether a description is needed.`);
  }
  return { findings, thirdParty, media };
}
