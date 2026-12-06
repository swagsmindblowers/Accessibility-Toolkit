// Runs the senses for one page and returns what to add to that page's record.
// Each sense is timed, so the app's time estimates come from measurements and not guesses.
import { captureReading, readingChecks } from './reading.mjs';
import { mediaInventory } from './hearing.mjs';
import { renderModes, cheapSightChecks, targetSizeCheck, contrastOverImages, contrastTargetsFrom, ocrImages } from './sight.mjs';

// config.senses = { reading: true, sight: N }  (sight is how many pages get the heavier visual pass; added next)
export async function runSenses(page, { config = {}, site, sight = false, axeIncomplete = [], ocr = null } = {}) {
  const senses = config.senses || {};
  const out = { reading: null, renders: null, findings: [], thirdParty: [], timing: {}, contrast: null, ocr: null, hearing: null };
  if (senses.reading !== false) {
    const t = Date.now();
    try {
      const r = await captureReading(page);
      out.reading = r.record;
      try {
        const c = await readingChecks(page, r, { site });
        out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty);
      } finally { await r.cdp.detach().catch(() => {}); }
    } catch (e) {
      out.reading = { error: e.message };
    }
    out.timing.reading = Date.now() - t;
  }
  // Audio and video on the page: what is there, and what plays by itself. Cheap, so every page.
  if (senses.hearing !== false) {
    const t = Date.now();
    try {
      const h = await mediaInventory(page, { site });
      out.findings.push(...h.findings); out.thirdParty.push(...h.thirdParty);
      out.hearing = { media: h.media };
    } catch (e) { out.hearing = { error: e.message }; }
    out.timing.hearing = Date.now() - t;
  }

  // Cheap checks on what is on screen, for every page.
  {
    const t = Date.now();
    try { const c = await cheapSightChecks(page, { site }); out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty); } catch { /* one check failing must not lose the page */ }
    out.timing.sightChecks = Date.now() - t;
  }

  // The heavier visual pass, only for the pages the engine chose to sample. Runs last so nothing it changes
  // (zoom, colour filters) can affect another check.
  if (sight) {
    const t = Date.now();
    // measurements first (they hide text and resize the window, and put everything back), then the pictures
    try {
      const targets = contrastTargetsFrom(axeIncomplete);
      if (targets.length) {
        const c = await contrastOverImages(page, { site, targets });
        out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty); out.contrast = c.meta;
      }
    } catch { /* ignore */ }
    try { const c = await targetSizeCheck(page, { site }); out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty); } catch { /* ignore */ }
    if (ocr) {
      const t = Date.now();
      try { const c = await ocrImages(page, { site, ocr }); out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty); out.ocr = c.meta; } catch { /* ignore */ }
      out.timing.ocr = Date.now() - t;
    }
    try { out.renders = await renderModes(page); } catch (e) { out.renders = []; }
    out.timing.sight = Date.now() - t;
  }
  return out;
}
