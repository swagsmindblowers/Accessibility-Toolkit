#!/usr/bin/env node
// Command-line front end for developers. The engine itself lives in engine/index.mjs.
// Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500]
//          [--sitemap] [--keep-query] [--debug] [--concurrency 1] [--screenshots] [--sight 0] [--hearing 0] [--media 3] [--checks 0]
//        node scanners/audit.mjs --urls urls.txt [--out out]
//        Optional AI judging (off unless --ai is given; needs --sight, and --ai-consent to agree to what is sent):
//          --ai anthropic|openai-compatible|custom --ai-model NAME [--ai-url URL] [--ai-cap 1] [--ai-max-calls 20]
//          [--ai-price-in 0] [--ai-price-out 0] [--ai-consent]     the key is read from the environment variable A11Y_AI_KEY only, never from an argument
// Env:   A11Y_NO_SANDBOX=1 (needed when running as root in a container)
//        A11Y_CHROME_PATH=/path/to/chrome (optional)
import fs from 'node:fs/promises';
import { runAudit } from '../engine/index.mjs';
import { writeResults } from '../engine/output.mjs';
import { parseUrlList } from './crawl.mjs';
import { describeConsent } from '../engine/ai/consent.mjs';
import { estimateCost, estimateTokens } from '../engine/ai/cost.mjs';
import { KINDS } from '../engine/ai/provider.mjs';

const USAGE = 'Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500] [--sitemap] [--keep-query] [--debug]\n'
  + '       node scanners/audit.mjs --urls urls.txt [--out out]';
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const outDir = opt('out', 'out');

let urls = null;
const urlsFile = opt('urls', null);
if (urlsFile) {
  try { urls = parseUrlList(await fs.readFile(urlsFile, 'utf8')); } catch (e) { console.error(e.message); process.exit(1); }
  if (!urls.length) { console.error(`No URLs found in ${urlsFile}`); process.exit(1); }
}
const target = args.find((a) => /^https?:\/\//.test(a));
if (!urls && !target) { console.error(USAGE); process.exit(1); }

const config = {
  target, urls, debug: flag('debug'), keepQuery: flag('keep-query'), sitemap: flag('sitemap'),
  delay: +opt('delay', 500), concurrency: +opt('concurrency', 1), screenshots: flag('screenshots'),
  senses: { reading: true, sight: +opt('sight', 0), hearing: +opt('hearing', 0), media: +opt('media', 3), checks: +opt('checks', 0) },
};
if (args.includes('--max-pages')) config.maxPages = +opt('max-pages', 12);

// Same console messages as before, so scripts and habits keep working.
const onEvent = (e) => {
  if (e.type === 'log') console.error(e.message);
  else if (e.type === 'debug') console.error(`  [debug] ${e.message}`);
  else if (e.type === 'page-start') console.error(`[${e.index}${e.max ? '/' + e.max : ''}] ${e.url}`);
  else if (e.type === 'page-failed') console.error(`  failed: ${e.url} (${e.error})`);
};

const aiKind = opt('ai', null);
if (aiKind) {
  const model = opt('ai-model', '');
  if (!KINDS.includes(aiKind) || !model) { console.error('--ai needs one of ' + KINDS.join(', ') + ' and --ai-model NAME'); process.exit(1); }
  const key = process.env.A11Y_AI_KEY || '';
  if (!key && !flag('ai-keyless')) { console.error('Set the key in the environment variable A11Y_AI_KEY (it is never read from an argument). For a local server that needs no key, add --ai-keyless.'); process.exit(1); }
  const settings = { kind: aiKind, baseUrl: opt('ai-url', ''), model, apiKey: key, keyOptional: flag('ai-keyless'), prices: { inputPerM: +opt('ai-price-in', 0), outputPerM: +opt('ai-price-out', 0) }, timeoutMs: 45000 };
  const maxCalls = +opt('ai-max-calls', 20), cap = +opt('ai-cap', 1);
  if (!config.senses.sight) { console.error('AI judging looks at the pages chosen for the visual pass, so add --sight N (for example --sight 3).'); process.exit(1); }
  const plan = { maxCalls, cap, estimatedCost: Math.round(maxCalls * estimateCost(estimateTokens({ system: 'x'.repeat(900), user: 'x'.repeat(200), images: [1, 2] }, 300), settings.prices) * 10000) / 10000 };
  if (!flag('ai-consent')) {
    const c = describeConsent(settings, plan);
    console.error(`AI judging would send, to ${c.host} (model ${c.model}), up to ${c.maxCalls} requests containing:\n  - ${c.sends.join('\n  - ')}\nIt would not send:\n  - ${c.doesNotSend.join('\n  - ')}\nEstimated cost about ${c.estimatedCost} (from your prices), hard cap ${c.cap}.\nTo agree and run, add --ai-consent.`);
    process.exit(1);
  }
  config.ai = { enabled: true, settings, consent: { accepted: true, provider: aiKind, model }, cap, maxCalls };
}

let results;
try { results = await runAudit(config, onEvent); } catch (e) {
  console.error(e.message);
  process.exit(e.code === 'NO_BROWSER' ? 2 : 1);
}
await writeResults(outDir, results);
console.error(`Done. ${results.pages.length} pages, ${results.issues.length} distinct issues (${results.thirdPartyIssues.length} more in third-party widgets). See ${outDir}/report.md`);
