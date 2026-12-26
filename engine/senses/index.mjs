// Runs the senses for one page and returns what to add to that page's record.
// Each sense is timed, so the app's time estimates come from measurements and not guesses.
import { captureReading, readingChecks } from './reading.mjs';
import { mediaInventory, analyseMedia } from './hearing.mjs';
import { aiJudges } from './ai.mjs';
import { renderModes, cheapSightChecks, targetSizeCheck, contrastOverImages, contrastTargetsFrom, ocrImages } from './sight.mjs';

// config.senses = { reading: true, sight: N }  (sight is how many pages get the heavier visual pass; added next)
export async function runSenses(page, { config = {}, site, sight = false, axeIncomplete = [], ocr = null, deepHearing = false, asr = null, gate, aiRunner = null } = {}) {
  const senses = config.senses || {};
  const out = { reading: null, renders: null, findings: [], thirdParty: [], timing: {}, contrast: null, ocr: null, hearing: null, drafts: [] };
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
      // Sampled pages: listen to the media the page itself plays and compare it with its captions.
      if (deepHearing && h.media.length) {
        const t2 = Date.now();
        try {
          const lang = await page.evaluate(() => document.documentElement.getAttribute('lang') || '');
          const d = await analyseMedia({ context: page.context(), media: h.media, asr, lang, gate, pageUrl: page.url() });
          out.findings.push(...d.findings); out.thirdParty.push(...d.thirdParty);
          out.hearing.analysed = d.analysed; out.drafts = d.drafts;
        } catch (e) { out.hearing.analysed = []; out.hearing.deepError = e.message; }
        out.timing.hearingDeep = Date.now() - t2;
      }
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
    // AI judges first: they need the page exactly as the owner sees it, and send only small masked pictures
    if (aiRunner && aiRunner.enabled) {
      const t = Date.now();
      try { const a = await aiJudges(page, { site, runner: aiRunner, limits: config.ai && config.ai.limits }); out.findings.push(...a.findings); out.thirdParty.push(...a.thirdParty); out.ai = a.meta; } catch { /* the audit carries on without it */ }
      out.timing.ai = Date.now() - t;
    }
    // measurements first (they hide text and resize the window, and put everything back), then the pictures
    try {
      const targets = contrastTargetsFrom(axeIncomplete);
      if (targets.length) {
        const c = await contrastOverImages(page, { site, targets });
        out.findings.push(...c.findings); out.thirdParty.push(...c.thirdParty); out.contrast = c.meta; out.decidedContrast = c.decided || [];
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
