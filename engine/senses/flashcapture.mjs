// Watching a page for flashing: a short screen capture through Chrome's DevTools, reduced to a coarse brightness grid per frame,
// then judged by the pure analyser in flash.mjs. It sees only what happened while it watched, so it is an approximation.
import { analyseFlashes, relativeLuminance } from './flash.mjs';
import { makeEmitter } from './emit.mjs';

export const GRID = { cols: 16, rows: 12 };

// Runs in a spare page: JPEG frames in, one brightness grid per frame out.
function inPageGrids({ frames, cols, rows }) {
  return (async () => {
    const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const cv = document.createElement('canvas'); cv.width = cols; cv.height = rows;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const out = [];
    for (const b64 of frames) {
      const bin = atob(b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      ctx.drawImage(bmp, 0, 0, cols, rows);                  // shrinking averages each cell
      const d = ctx.getImageData(0, 0, cols, rows).data;
      const cells = [];
      for (let i = 0; i < d.length; i += 4) cells.push(lum(d[i], d[i + 1], d[i + 2]));
      out.push(cells);
      bmp.close();
    }
    return out;
  })();
}

// Watches the page for `seconds`. Never throws: any trouble comes back as { reliable: false, note }.
export async function captureFlash(page, { seconds = 3 } = {}) {
  const t0 = Date.now();
  let cdp = null;
  const frames = [];
  try {
    cdp = await page.context().newCDPSession(page);
    cdp.on('Page.screencastFrame', (f) => {
      frames.push({ t: f.metadata.timestamp, b64: f.data });
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 40, maxWidth: 320, maxHeight: 240, everyNthFrame: 1 });
    await page.waitForTimeout(seconds * 1000);
    await cdp.send('Page.stopScreencast').catch(() => {});
  } catch (e) {
    return { flagged: false, suspect: false, reliable: false, frames: frames.length, note: `the page could not be watched: ${String(e.message || e).split('\n')[0]}`, tookMs: Date.now() - t0 };
  } finally { if (cdp) await cdp.detach().catch(() => {}); }

  if (frames.length === 0) return { flagged: false, suspect: false, reliable: false, frames: 0, note: 'no picture of the page could be captured', tookMs: Date.now() - t0 };
  // Chrome sends at most about 15 pictures a second, so the quickest flashing can be undercounted. That is why a page that changes
// quickly but under the line is passed to a person (suspect), and never reported as safe.
// A page that does not change sends only its first picture. That is a finding in its own right (nothing moved), not a failure.
  if (frames.length <= 2) return { flagged: false, suspect: false, reliable: true, frames: frames.length, static: true, durationSec: seconds, changesPerSecond: 0, flashesPerSecond: 0, note: 'nothing on the page changed while it was watched', tookMs: Date.now() - t0 };

  const scratch = await page.context().newPage();
  try {
    const grids = await scratch.evaluate(inPageGrids, { frames: frames.map((f) => f.b64), cols: GRID.cols, rows: GRID.rows });
    const timed = frames.map((f, i) => ({ t: f.t, cells: grids[i] })).sort((a, b) => a.t - b.t);
    // frames arrive only when the page repaints, and Chrome sends at most about 15 a second, so sparse frames mean a calm page
    const result = analyseFlashes(timed, { eventDriven: true });
    return { ...result, fps: result.durationSec ? +(frames.length / result.durationSec).toFixed(1) : null, tookMs: Date.now() - t0 };
  } catch (e) {
    return { flagged: false, suspect: false, reliable: false, frames: frames.length, note: `the pictures could not be measured: ${String(e.message || e).split('\n')[0]}`, tookMs: Date.now() - t0 };
  } finally { await Promise.race([scratch.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); }
}

// Pure: findings from one capture.
export function flashFindings(flash, url) {
  const { findings, pageLevel } = makeEmitter(url);
  const where = [{ selector: 'html', html: '<html> (the whole page)' }];
  if (flash.flagged) {
    pageLevel({ id: 'flashing-content', title: 'Content that flashes more than three times a second', severity: 'Critical', personas: ['cognitive', 'low-vision'], wcag: ['2.3.1'] },
      [{ ...where[0], note: `about ${flash.changesPerSecond} brightness changes in one second (${flash.flashesPerSecond} flashes), around ${flash.at} seconds in, over about ${Math.round(flash.areaMax * 100)}% of the screen` }],
      `Something on this page flashes quickly over a large part of the screen. Flashing like this can trigger seizures in some people. This is an approximation of the WCAG rule from a ${flash.durationSec} second capture, so please look at the page yourself, away from anyone who is sensitive to flashing.`);
  } else if (flash.suspect || (!flash.reliable && flash.note)) {
    pageLevel({ id: 'flash-check-unclear', title: 'Flashing could not be checked on this page', severity: 'Advisory', personas: ['cognitive'], wcag: ['2.3.1'], advisory: true },
      [{ ...where[0], note: flash.note }], `The check for flashing could not give an answer for this page: ${flash.note}.`);
  }
  return findings;
}
