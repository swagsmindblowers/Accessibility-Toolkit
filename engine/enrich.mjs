// Results v2: say HOW each finding was made, how far to trust it, and where it shows up.
import crypto from 'node:crypto';

export const SCHEMA_VERSION = 6;   // 3 added per-page `reading` and `timing`; 4 adds per-page `hearing` (media inventory, speech, flashing); 5 adds `crawl.ai` and findings judged by an AI; 6 adds `checks` (one-element questions for a person) and `crawl.checks`

// method: rule (a fixed test with a clear pass/fail) | heuristic (a measurement that can be wrong)
//         | ai (judged by an AI model; added in a later milestone) | needs-person (only a human can decide)
const HEURISTIC_IDS = new Set([
  'no-focus-indicator', 'text-spacing-clipping', 'keyboard-trap', 'reading-level', 'no-reduced-motion',
  'link-purpose-duplicate', 'reading-order-mismatch', 'tab-order-jump',
  'contrast-over-image', 'poor-alt-text', 'input-boundary-contrast', 'target-size-small', 'text-in-image-not-in-alt',
  'audio-autoplay', 'autoplay-motion', 'audio-no-transcript', 'captions-mismatch', 'captions-missing-parts', 'speech-without-captions', 'flashing-content', 'flash-check-unclear',
]);

export const AI_IDS = new Set(['ai-alt-text', 'ai-colour-only', 'ai-plain-language', 'ai-focus-not-visible']);

export function methodFor(source, id, advisory) {
  if (AI_IDS.has(id)) return 'ai';
  if (advisory) return 'needs-person';
  if (source === 'axe') return 'rule';
  return HEURISTIC_IDS.has(id) ? 'heuristic' : 'rule';
}

export function confidenceFor(method) {
  return { rule: 'high', heuristic: 'medium', ai: 'medium', 'needs-person': 'low' }[method];
}

export const fingerprint = (id, el) =>
  crypto.createHash('sha1').update(`${id}|${el.selector}|${String(el.html).slice(0, 80)}`).digest('hex').slice(0, 12);

// Add method, confidence and element fingerprints to every finding on every page. Mutates and returns pages.
export function enrichPages(pages) {
  const tag = (f, source) => {
    f.source = f.source || source;
    f.method = methodFor(f.source, f.id, !!f.advisory);
    f.confidence = confidenceFor(f.method);
    for (const el of f.elements || []) el.fingerprint = fingerprint(f.id, el);
  };
  for (const p of pages) {
    for (const v of p.axe.violations) tag(v, 'axe');
    for (const f of p.custom) tag(f, 'custom');
    for (const f of p.thirdParty || []) tag(f, f.source);
  }
  return pages;
}

// Where does an issue show up?
//   site-wide: on most pages, so it is almost certainly one shared cause (header, footer, stylesheet, template)
//   repeated:  on several pages, probably one template or component
//   page:      on one or two pages
export function scopeFor(pagesWith, totalPages) {
  const share = totalPages ? pagesWith / totalPages : 0;
  if (totalPages >= 5 && share >= 0.8) return 'site-wide';
  if (pagesWith >= 3) return 'repeated';
  return 'page';
}
