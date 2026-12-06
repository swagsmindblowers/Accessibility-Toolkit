// "Hearing": what a visitor who cannot hear, or who is bothered by sound that starts by itself, would meet.
// This file is the cheap part that runs on every page: an inventory of audio and video and the checks that need no
// speech recognition. The deeper part (transcribing and comparing captions) is added to this file in a later step.
import { makeEmitter } from './emit.mjs';
import { inPageArgs } from '../../scanners/evidence.mjs';
import { embedInfo, mediaLinkKind } from './embeds.mjs';
import { fetchMedia, decodeAudio, fetchText } from './audio.mjs';
import { looksLikeSpeech, normaliseWords, parseCaptions, captionWords, wordDifference, uncoveredSpeech, worstCues, wordsToChunks, toVtt, toText } from './captions.mjs';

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


// ---------------------------------------------------------------------------------------------------------------
// The deeper part: listen to the media and compare it with its captions (sampled pages only)
// ---------------------------------------------------------------------------------------------------------------
export const MISMATCH_AT = 0.35;      // difference between captions and speech that is reported (the recogniser itself is within about 0.15)
export const MISSING_AT = 0.3;        // share of spoken words with no caption that is reported
export const MIN_STRETCH_WORDS = 8;   // and the missing part must be a real stretch of speech, not a stray word

// Pure: compare caption cues with timed speech. Returns the figures, and the findings' evidence text when they are over the lines.
export function compareCaptions(cues, words, analysedSeconds) {
  const inWindow = cues.filter((c) => c.start < analysedSeconds + 1);
  const cov = uncoveredSpeech(words, inWindow, 1);
  const covered = words.filter((w) => inWindow.some((c) => w.start >= c.start - 1 && w.start <= c.end + 1));
  const diff = wordDifference(normaliseWords(covered.map((w) => w.text).join(' ')), captionWords(inWindow));
  const longestGap = cov.stretches.slice().sort((a, b) => b.words - a.words)[0];
  const missing = cov.share > MISSING_AT && longestGap && longestGap.words >= MIN_STRETCH_WORDS;
  const mismatch = !missing && inWindow.length > 0 && diff > MISMATCH_AT;
  return { cues: inWindow.length, difference: +diff.toFixed(2), uncoveredShare: +cov.share.toFixed(2), uncoveredWords: cov.uncovered, spokenWords: cov.total,
    stretches: cov.stretches.slice(0, 3).map((x) => ({ start: +x.start.toFixed(1), end: +x.end.toFixed(1), words: x.words })),
    worst: worstCues(inWindow, words, 2).map((w) => ({ at: +w.start.toFixed(1), caption: w.caption.slice(0, 120), heard: w.heard.slice(0, 120) })), missing: !!missing, mismatch };
}

const pct = (x) => `${Math.round(x * 100)}%`;
const excerpt = (words, n = 25) => words.slice(0, n).map((w) => w.text).join(' ');

// Chooses which media to listen to. Only files the page itself plays: never embedded players, never script-made sounds.
export function chooseMedia(media, { max = 2 } = {}) {
  const seen = new Set();
  return media.filter((m) => (m.source === 'element' || m.source === 'link') && /^https?:/i.test(m.src) && !seen.has(m.src) && seen.add(m.src))
    .sort((a, b) => (b.kind === 'video') - (a.kind === 'video') || (b.captions === true) - (a.captions === true)).slice(0, max);
}

// context: the browser context. asr: from createAsr(), with .cache (a Map) and .budget. Returns what to add to the page.
export async function analyseMedia({ context, media, asr, lang = '', gate = async () => {}, maxPerPage = 2, pageUrl }) {
  const analysed = []; const drafts = []; const items = { mismatch: [], missing: [] };
  const chosen = chooseMedia(media, { max: maxPerPage });
  const english = !lang || /^en([-_]|$)/i.test(lang);
  for (const m of chosen) {
    const rec = { src: m.src, kind: m.kind, source: m.source, selector: m.selector };
    analysed.push(rec);
    if (!english) { rec.skipped = `the page is in ${lang} and the speech checker only knows English`; continue; }
    if (!asr) { rec.skipped = 'speech checking is not available on this computer'; continue; }
    let got = asr.cache.get(m.src);
    if (got) rec.cached = true;
    else {
      if (asr.budget.left <= 0) { rec.skipped = 'the limit for this check was reached, so this one was not listened to'; continue; }
      await gate();
      const f = await fetchMedia(context, m.src);
      if (f.error) { rec.skipped = `could not be fetched: ${f.error}`; continue; }
      const d = await decodeAudio(context, f.bytes);
      if (d.error) { rec.skipped = d.error; continue; }
      let r;
      try { r = await asr.transcribe(d.samples); } catch (e) { rec.skipped = `could not be transcribed: ${e.message}`; continue; }
      asr.budget.left--;
      got = { seconds: d.seconds, fullSeconds: d.fullSeconds, text: r.text, words: r.words, took: r.took };
      asr.cache.set(m.src, got);
    }
    const speech = looksLikeSpeech(got.words);
    Object.assign(rec, { seconds: +got.seconds.toFixed(1), fullSeconds: +got.fullSeconds.toFixed(1), truncated: got.fullSeconds > got.seconds + 0.5, speech,
      wordCount: speech ? got.words.length : 0, tookMs: got.took, speedFactor: got.took ? +(got.seconds / (got.took / 1000)).toFixed(1) : null });
    if (!speech) continue;
    rec.excerpt = excerpt(got.words);
    const chunks = wordsToChunks(got.words);
    drafts.push({ src: m.src, vtt: toVtt(chunks), txt: toText(chunks), recIndex: analysed.length - 1 });

    if (m.captionTracks && m.captionTracks.length) {
      const track = m.captionTracks.find((t) => /^en/i.test(t.lang)) || m.captionTracks[0];
      const t = await fetchText(context, track.src);
      const cues = t.error ? [] : parseCaptions(t.text);
      if (!cues.length) { rec.captions = { tracks: m.captionTracks.length, read: false, note: t.error ? `the caption file could not be fetched: ${t.error}` : 'the caption file has no readable captions' }; continue; }
      const c = compareCaptions(cues, got.words, got.seconds);
      rec.captions = { tracks: m.captionTracks.length, read: true, ...c };
      const item = { selector: m.selector, html: m.html };
      if (c.mismatch) items.mismatch.push({ ...item, note: `the captions differ from the speech by about ${pct(c.difference)}${c.worst[0] ? `. At ${c.worst[0].at} seconds the caption says "${c.worst[0].caption}" but the speech sounds like "${c.worst[0].heard}"` : ''}` });
      if (c.missing) items.missing.push({ ...item, note: `${c.uncoveredWords} of ${c.spokenWords} spoken words (${pct(c.uncoveredShare)}) have no caption${c.stretches[0] ? `, for example from ${c.stretches[0].start} to ${c.stretches[0].end} seconds` : ''}` });
    }
  }
  const pageUrlNow = pageUrl;
  const { findings, thirdParty, emit } = makeEmitter(pageUrlNow);
  const pk = (list) => ({ first: { count: list.length, items: list.slice(0, 5) }, third: { count: 0, items: [] } });
  emit({ id: 'captions-mismatch', title: 'Captions that do not match what is said', severity: 'High', personas: ['deaf', 'cognitive'], wcag: ['1.2.2'] }, pk(items.mismatch),
    (s) => `${s.count} video${s.count === 1 ? '' : 's'} where the captions differ a lot from the speech. A computer listened, so this is an estimate. Please watch it with the captions on.`);
  emit({ id: 'captions-missing-parts', title: 'Stretches of speech with no captions', severity: 'High', personas: ['deaf', 'cognitive'], wcag: ['1.2.2'] }, pk(items.missing),
    (s) => `${s.count} video${s.count === 1 ? '' : 's'} where part of the speech has no caption. A computer listened, so this is an estimate. Please watch it with the captions on.`);
  return { analysed, drafts, findings, thirdParty };
}

// Pure: sharpen the cheap "video with no captions" finding using what the deeper listening learned.
// A video with speech gets a note saying what is said. A silent one is taken off the list, because there is nothing to caption.
export function refineCaptionFindings(findings, analysed) {
  const byEl = new Map(analysed.filter((a) => a.selector).map((a) => [a.selector, a]));
  let silent = 0;
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i];
    if (f.id !== 'video-no-captions-track') continue;
    f.elements = f.elements.filter((e) => {
      const a = byEl.get(e.selector);
      if (!a || a.skipped) return true;
      if (a.speech === false) { f.count = Math.max(0, (f.count || 1) - 1); silent++; return false; }
      if (a.speech && a.excerpt) e.note = `speech found (${a.wordCount} words), for example: "${a.excerpt}". A draft transcript is saved in the transcripts folder`;
      return true;
    });
    if (f.count <= 0 || !f.elements.length && f.count <= 0) findings.splice(i, 1);
  }
  return { silent };
}
