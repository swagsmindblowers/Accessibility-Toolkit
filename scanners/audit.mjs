#!/usr/bin/env node
// Command-line front end for developers. The engine itself lives in engine/index.mjs.
// Usage: node scanners/audit.mjs <url> [--max-pages 12] [--out out] [--delay 500]
//          [--sitemap] [--keep-query] [--debug] [--concurrency 1] [--screenshots] [--sight 0] [--hearing 0] [--media 3]
//        node scanners/audit.mjs --urls urls.txt [--out out]
// Env:   A11Y_NO_SANDBOX=1 (needed when running as root in a container)
//        A11Y_CHROME_PATH=/path/to/chrome (optional)
import fs from 'node:fs/promises';
import { runAudit } from '../engine/index.mjs';
import { writeResults } from '../engine/output.mjs';
import { parseUrlList } from './crawl.mjs';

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
  senses: { reading: true, sight: +opt('sight', 0), hearing: +opt('hearing', 0), media: +opt('media', 3) },
};
if (args.includes('--max-pages')) config.maxPages = +opt('max-pages', 12);

// Same console messages as before, so scripts and habits keep working.
const onEvent = (e) => {
  if (e.type === 'log') console.error(e.message);
  else if (e.type === 'debug') console.error(`  [debug] ${e.message}`);
  else if (e.type === 'page-start') console.error(`[${e.index}${e.max ? '/' + e.max : ''}] ${e.url}`);
  else if (e.type === 'page-failed') console.error(`  failed: ${e.url} (${e.error})`);
};

let results;
try { results = await runAudit(config, onEvent); } catch (e) {
  console.error(e.message);
  process.exit(e.code === 'NO_BROWSER' ? 2 : 1);
}
await writeResults(outDir, results);
console.error(`Done. ${results.pages.length} pages, ${results.issues.length} distinct issues (${results.thirdPartyIssues.length} more in third-party widgets). See ${outDir}/report.md`);
