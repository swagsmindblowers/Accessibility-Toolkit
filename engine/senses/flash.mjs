// Flashing content: an approximation of WCAG 2.3.1 (no more than three flashes in any one second).
//
// A flash is a pair of opposite changes in brightness of 10 per cent or more (the darker image below 0.80 relative
// luminance), over enough of the screen to matter. This works on brightness grids taken from a screen capture. It is NOT the
// Harding test used for broadcast, it does not treat red flashes specially, and it only sees the moments it captured.

export const FLASH_DEFAULTS = {
  delta: 0.1,            // minimum brightness change between two frames
  darkLimit: 0.8,        // the darker of the two frames must be below this
  area: 0.1,             // share of the screen that must change together (WCAG's area is about 11 per cent of a 1024x768 screen)
  windowSec: 1,
  flagAt: 7,             // brightness changes in one second: a little more than three full flashes
  maxGap: 0.12,          // for fixed-rate sampling: if frames are further apart than this on average, the capture is too slow to judge
  suspectAt: 5,          // this many changes in a second is not proof, but too close to the line to call safe
  eventDriven: false,    // true when frames arrive only when the page repaints (a screen capture): then sparse frames mean a calm page, not a slow capture
};

// sRGB 0..255 to relative luminance 0..1
export function relativeLuminance(r, g, b) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

// frames: [{ t: seconds, cells: number[] (relative luminance of each grid cell) }]
export function analyseFlashes(frames, options = {}) {
  const o = { ...FLASH_DEFAULTS, ...options };
  const out = { flagged: false, suspect: false, reliable: true, frames: frames.length, durationSec: 0, changesPerSecond: 0, flashesPerSecond: 0, at: null, areaMax: 0, note: '' };
  if (frames.length < 3) { out.reliable = false; out.note = 'Too few frames were captured to judge.'; return out; }
  out.durationSec = +(frames[frames.length - 1].t - frames[0].t).toFixed(2);
  const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a, b) => a - b);
  const medianGap = gaps[Math.floor(gaps.length / 2)];
  const events = [];   // brightness changes big enough and wide enough to count: { t, dir }
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].cells, b = frames[i].cells;
    const n = Math.min(a.length, b.length);
    let up = 0, down = 0;
    for (let k = 0; k < n; k++) {
      const d = b[k] - a[k];
      if (Math.abs(d) >= o.delta && Math.min(a[k], b[k]) < o.darkLimit) { if (d > 0) up++; else down++; }
    }
    const share = Math.max(up, down) / n;
    out.areaMax = Math.max(out.areaMax, +share.toFixed(3));
    if (share >= o.area) events.push({ t: frames[i].t, dir: up >= down ? 1 : -1 });
  }
  // a slow change spread over several frames is one change: only opposite directions count
  const flips = [];
  for (const e of events) if (!flips.length || flips[flips.length - 1].dir !== e.dir) flips.push(e);
  let best = 0, bestAt = null;
  for (let i = 0; i < flips.length; i++) {
    let n = 0;
    // The window is one second less one frame (20 ms): changes exactly one second apart are not inside the same second,
    // and rounding in the frame times must not tip content that obeys the rule (3 flashes a second) over the line.
    for (let j = i; j < flips.length && flips[j].t - flips[i].t < o.windowSec - 0.02; j++) n++;
    if (n > best) { best = n; bestAt = flips[i].t; }
  }
  out.changesPerSecond = best;
  out.flashesPerSecond = +(best / 2).toFixed(1);
  out.at = best >= 2 ? +(bestAt - frames[0].t).toFixed(2) : null;
  out.flagged = best >= o.flagAt;
  out.suspect = !out.flagged && best >= o.suspectAt;
  if (out.suspect) out.note = `The page changes brightness quickly (${best} times in one second). That is close enough to the limit that a person should look at it.`;
  if (!out.flagged && !o.eventDriven && medianGap > o.maxGap) {
    out.reliable = false;
    out.note = 'Frames were captured too slowly to rule out fast flashing.';
  }
  return out;
}
