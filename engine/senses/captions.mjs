// Captions and transcripts: pure functions, no browser and no model, so they can be tested exactly.
//
// The comparison between a caption file and what a speech recogniser heard is an ESTIMATE. Recognisers make mistakes
// of their own (accents, noise, music), so only large differences are worth reporting.

// ---- words ----
const BRACKETS = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|[♪♫][^♪♫]*[♪♫]?/g;   // [music], (laughs), music notes
const TAGS = /<[^>]*>/g;                                                                     // <c.yellow>, <v Name>, <i>
const SPEAKER = /^\s*(?:>>+|[A-Z][A-Z0-9 .'-]{1,24}:)\s*/;                                    // ">> " and "NARRATOR: "

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

// Lower-case words with punctuation, sound descriptions and speaker labels removed.
export function normaliseWords(text) {
  const lines = String(text).replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m]).split(/\r?\n/).map((l) => l.replace(SPEAKER, ''));
  return lines.join(' ').replace(TAGS, ' ').replace(BRACKETS, ' ').toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || [];
}

// Edit distance between two word lists, with the counts of each kind of mistake.
export function wordEdits(a, b) {
  const n = a.length, m = b.length;
  if (!n || !m) return { distance: Math.max(n, m), subs: 0, dels: n, ins: m };
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return { distance: prev[m], subs: null, dels: null, ins: null };
}

// How different two word lists are, from 0 (the same) to 1 (nothing in common). Symmetric, so it does not matter
// which one is "the truth".
export function wordDifference(a, b) {
  const longest = Math.max(a.length, b.length);
  if (!longest) return 0;
  return Math.min(1, wordEdits(a, b).distance / longest);
}

// ---- caption files ----
const TS = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const toSec = (m) => (m[1] ? +m[1] * 3600 : 0) + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000;

// WebVTT or SRT text to [{ start, end, text }] in seconds. Tolerates BOMs, cue ids, settings, NOTE blocks and CRLF.
export function parseCaptions(text) {
  const cues = [];
  const blocks = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    const ma = TS.exec(a), mb = TS.exec(b);
    if (!ma || !mb) continue;
    const body = lines.slice(at + 1).join('\n').replace(TAGS, '').trim();
    cues.push({ start: toSec(ma), end: toSec(mb), text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

export const captionWords = (cues) => normaliseWords(cues.map((c) => c.text).join('\n'));

// Words with times ([{ text, start, end }]) that are not covered by any caption cue (allowing `slack` seconds either side).
export function uncoveredSpeech(words, cues, slack = 1) {
  const spoken = words.filter((w) => /[a-z0-9]/i.test(w.text));
  const outside = spoken.filter((w) => !cues.some((c) => w.start >= c.start - slack && w.start <= c.end + slack));
  // merge neighbouring uncovered words into stretches
  const stretches = [];
  for (const w of outside) {
    const last = stretches[stretches.length - 1];
    if (last && w.start - last.end <= 2) { last.end = Math.max(last.end, w.end); last.words++; } else stretches.push({ start: w.start, end: w.end, words: 1 });
  }
  return { total: spoken.length, uncovered: outside.length, share: spoken.length ? outside.length / spoken.length : 0, stretches };
}

// The captions that differ most from what was heard in the same moments. Needs word times.
export function worstCues(cues, words, n = 3) {
  const scored = [];
  for (const c of cues) {
    const heard = words.filter((w) => w.start >= c.start - 0.5 && w.start <= c.end + 0.5).map((w) => w.text).join(' ');
    const a = normaliseWords(c.text), b = normaliseWords(heard);
    if (a.length < 2 && b.length < 2) continue;
    scored.push({ start: c.start, caption: c.text.replace(/\s+/g, ' ').trim(), heard: heard.replace(/\s+/g, ' ').trim(), difference: wordDifference(a, b) });
  }
  return scored.sort((x, y) => y.difference - x.difference).slice(0, n).filter((s) => s.difference >= 0.5);
}

// ---- drafts to give the owner ----
const stamp = (s) => { const t = Math.max(0, s); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = (t % 60).toFixed(3).padStart(6, '0'); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec}`; };

export const DRAFT_NOTE = 'Made by a computer from the sound. It will contain mistakes. Check it against the video before using it.';

// chunks: [{ text, start, end }]. Long chunks are split into cues of about 80 characters.
export function toVtt(chunks) {
  const out = ['WEBVTT', '', `NOTE ${DRAFT_NOTE}`, ''];
  for (const ch of chunks) {
    const words = String(ch.text).trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const parts = []; let cur = [];
    for (const w of words) { cur.push(w); if (cur.join(' ').length >= 80) { parts.push(cur); cur = []; } }
    if (cur.length) parts.push(cur);
    const per = (ch.end - ch.start) / words.length;
    let at = 0;
    for (const p of parts) {
      const s = ch.start + at * per; at += p.length;
      out.push(`${stamp(s)} --> ${stamp(ch.start + at * per)}`, p.join(' '), '');
    }
  }
  return out.join('\n');
}

export const toText = (chunks) => `${DRAFT_NOTE}\n\n${chunks.map((c) => String(c.text).trim()).filter(Boolean).join('\n')}\n`;

// ---- is there really speech? ----
// Speech models invent words from silence, tones and music (a lone "You", "The end.", "Thank you for watching" over and over).
// Treating that as speech would make false alarms, so a transcript only counts as speech when it has enough different
// words, and is not just a stock phrase on repeat.
const STOCK = new Set(['thank', 'you', 'thanks', 'for', 'watching', 'bye', 'the', 'end', 'so', 'okay', 'oh', 'um', 'uh', 'hmm', 'yeah', 'music', 'subscribe', 'please', 'like', 'and', 'video']);
export function looksLikeSpeech(words, { minWords = 8 } = {}) {
  const toks = words.flatMap((w) => normaliseWords(typeof w === 'string' ? w : w.text));
  if (toks.length < minWords) return false;
  const distinct = new Set(toks).size;
  if (distinct / toks.length < 0.3) return false;                       // the same few words again and again
  const stock = toks.filter((t) => STOCK.has(t)).length;
  if (stock / toks.length > 0.7) return false;                          // almost nothing but filler and sign-off phrases
  return true;
}

// ---- word times to caption-sized pieces ----
// words: [{ text, start, end }] -> [{ text, start, end }], breaking at sentence ends, long pauses, or about 14 words.
export function wordsToChunks(words, { maxWords = 14, maxGap = 1.2 } = {}) {
  const chunks = []; let cur = [];
  const flush = () => { if (cur.length) { chunks.push({ text: cur.map((w) => w.text).join(' '), start: cur[0].start, end: cur[cur.length - 1].end }); cur = []; } };
  for (const w of words) {
    if (cur.length && w.start - cur[cur.length - 1].end > maxGap) flush();
    cur.push(w);
    if (/[.?!]["')\]]*$/.test(w.text) || cur.length >= maxWords) flush();
  }
  flush();
  return chunks;
}
