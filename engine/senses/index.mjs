// Runs the senses for one page and returns what to add to that page's record.
// Each sense is timed, so the app's time estimates come from measurements and not guesses.
import { captureReading, readingChecks } from './reading.mjs';

// config.senses = { reading: true, sight: N }  (sight is how many pages get the heavier visual pass; added next)
export async function runSenses(page, { config = {}, site } = {}) {
  const senses = config.senses || {};
  const out = { reading: null, findings: [], thirdParty: [], timing: {} };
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
  return out;
}
