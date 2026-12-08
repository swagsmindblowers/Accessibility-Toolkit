// Runs the audit against the deliberately broken site and checks the known issues are found.
// Also checks crawling (www links, query-string duplicates, sitemap, URL list), evidence,
// third-party separation and the reading-level rules.
import http from 'node:http';
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { captureFlash, flashFindings } from '../engine/senses/flashcapture.mjs';
import { analyseMedia, compareCaptions, chooseMedia, refineCaptionFindings } from '../engine/senses/hearing.mjs';
import { wordsToChunks } from '../engine/senses/captions.mjs';
import { createAsr, preflightAsr, transcribeLimit } from '../engine/senses/asr.mjs';
import { fetchMedia, decodeAudio } from '../engine/senses/audio.mjs';
import { looksLikeSpeech, normaliseWords, wordDifference, parseCaptions, captionWords, uncoveredSpeech, worstCues, toVtt, toText, DRAFT_NOTE } from '../engine/senses/captions.mjs';
import { analyseFlashes, relativeLuminance } from '../engine/senses/flash.mjs';
import { embedInfo, mediaLinkKind } from '../engine/senses/embeds.mjs';
import { ocrImages } from '../engine/senses/sight.mjs';
import { readableTokens, altCoverage, significant, wordish, createOcr, preflight } from '../engine/senses/ocr.mjs';
import { rebuildReport } from '../engine/output.mjs';
import { buildTranscript, joinText, MAX_LINES } from '../engine/senses/reading.mjs';
import { runAudit } from '../engine/index.mjs';
import { normaliseAddress } from '../app/address.mjs';
import { safeName, runFolderName, inside, listRuns, previousRun, summaryFor } from '../app/runs.mjs';
import { topThree as topThree2 } from '../engine/plain.mjs';
import { generateSession } from '../session/generate.mjs';
import { saveSession, loadSession, setStep, progress, attachPhoto } from '../session/store.mjs';
import { renderHtmlReport } from '../report/html.mjs';
import os from 'node:os';
import { PLAIN, plainFor, topThree, cmsFromSignals, compareRuns } from '../engine/plain.mjs';
import { scopeFor, methodFor, confidenceFor } from '../engine/enrich.mjs';
import { classifyLink, pageKey, parseRobots, parseSitemap, parseUrlList, roundRobinBySection, sectionOf, siteKey } from '../scanners/crawl.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'broken-site');
const TYPES = { '.xml': 'application/xml', '.html': 'text/html', '.png': 'image/png', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt' };
const BINARY = new Set(['image/png', 'audio/mpeg', 'video/mp4']);
let port = 0;
// "localhost" and "www.localhost" are the same machine but different origins: a stand-in for a site that uses both
const ORIGIN = () => `http://localhost:${port}`;
const WWW_ORIGIN = () => `http://www.localhost:${port}`;
const server = http.createServer(async (req, res) => {
  const p = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  try {
    const type = TYPES[path.extname(p)] || 'text/html';
    let body = await fs.readFile(path.join(root, p));
    // only text files are templated; pictures must go out as the exact bytes they are
    if (!BINARY.has(type)) body = body.toString().replaceAll('__WWW_ORIGIN__', WWW_ORIGIN()).replaceAll('__ORIGIN__', ORIGIN());
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  } catch { res.writeHead(404); res.end('nope'); }
});
await new Promise((r) => server.listen(0, r)); // all interfaces, so both localhost names work
port = server.address().port;

const run = (extra, out) => new Promise((resolve) => {
  const child = spawn('node', [path.join(here, '..', 'scanners', 'audit.mjs'), ...extra, '--out', out, '--delay', '0'],
    { stdio: 'inherit', env: process.env });
  child.on('exit', resolve);
});
const outCrawl = path.join(here, '..', 'out-eval');
const outKeep = path.join(here, '..', 'out-eval-keepquery');
const outOrder = path.join(here, '..', 'out-eval-order');
const outList = path.join(here, '..', 'out-eval-urls');
const outSight = path.join(here, '..', 'out-eval-sight');
const sightList = path.join(here, '..', 'out-eval-sight.txt');
const listFile = path.join(here, '..', 'out-eval-urls.txt');
await fs.writeFile(sightList, ['colours', 'contrast-image', 'target', 'ocr', 'reading-golden', 'short', 'captions-good', 'captions-wrong', 'captions-partial', 'captions-none', 'captions-silent', 'captions-french', 'captions-link', 'flash-bad', 'flash-slow', 'flash-small', 'flash-fade', 'flash-carousel', 'flash-bright', 'flash-calm'].map((n) => `${ORIGIN()}/${n}.html`).join('\n') + '\n');
await fs.writeFile(listFile, `# explicit list\n${ORIGIN()}/short.html\n\n${ORIGIN()}/search.html?q=a\n${ORIGIN()}/search.html?q=b\n`);

let code = await run([ORIGIN() + '/', '--sitemap', '--max-pages', '45', '--screenshots'], outCrawl);
if (code === 0) code = await run([ORIGIN() + '/', '--keep-query', '--max-pages', '45', '--concurrency', '3'], outKeep);
if (code === 0) code = await run(['--urls', listFile], outList);
if (code === 0) code = await run(['--urls', sightList, '--screenshots', '--sight', '5', '--hearing', '20', '--media', '6'], outSight);
if (code === 0) code = await run([ORIGIN() + '/', '--max-pages', '2'], outOrder);
server.close();
if (code !== 0) process.exit(code);

const readJson = async (d) => JSON.parse(await fs.readFile(path.join(d, 'results.json'), 'utf8'));
const results = await readJson(outCrawl);
const expected = JSON.parse(await fs.readFile(path.join(here, 'expected.json'), 'utf8'));

// ---- 1. The original planted-issue recall (kept as the headline number) ----
const found = new Set(results.issues.map((i) => i.key));
let missed = 0;
const planted = [
  ...expected.mustFindAxe.map((id) => 'axe:' + id),
  ...expected.mustFindCustom.slice(0, 6).map((id) => 'custom:' + id),
];
for (const k of planted) if (!found.has(k)) { console.log('MISSED ' + k); missed++; }
console.log(`\nEval: found ${planted.length - missed} of ${planted.length} known issues.`);

// ---- 2. New behaviour ----
let fails = 0, total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else if (process.env.EVAL_VERBOSE === '1') console.log(`ok   ${name}`); };
const pathOf = (u) => new URL(u).pathname;
const pagePaths = results.pages.map((p) => pathOf(p.url));

// unit checks on the crawl helpers
check('www and non-www are one site', siteKey('https://www.a.org/x') === siteKey('https://a.org/y'));
check('different port is a different site', siteKey('http://a.org:1') !== siteKey('http://a.org:2'));
check('trailing slash and fragment ignored', pageKey('https://a.org/x/#top') === pageKey('https://www.a.org/x'));
check('query ignored by default, kept with keepQuery', pageKey('https://a.org/x?q=1') === pageKey('https://a.org/x?q=2')
  && pageKey('https://a.org/x?q=1', { keepQuery: true }) !== pageKey('https://a.org/x?q=2', { keepQuery: true }));
{
  const ctx = { siteUrl: 'https://www.a.org', seen: new Map(), keepQuery: false };
  const c1 = classifyLink('https://a.org/p?x=1', 'https://www.a.org/', ctx);
  ctx.seen.set(c1.key, c1.href);
  check('link to non-www is queued, not "other site"', c1.reason === 'queue');
  check('second query variant is collapsed', classifyLink('/p?x=2', 'https://a.org/', ctx).reason === 'query-variant');
  check('other site rejected', classifyLink('https://b.org/', 'https://a.org/', ctx).reason === 'other-site');
  check('mailto rejected', classifyLink('mailto:x@y.z', 'https://a.org/', ctx).reason === 'not-http');
}
check('html page is not read as a sitemap', parseSitemap('<!DOCTYPE html><html><title>Page not found</title></html>').kind === null);
check('sitemap index recognised', parseSitemap('<sitemapindex><sitemap><loc>https://a.org/s1.xml</loc></sitemap></sitemapindex>').kind === 'index');
check('a loose one-page URL is not its own section, but a parent of other pages is',
  sectionOf('https://a.org/faq/', new Set(['about-us'])) === '' && sectionOf('https://a.org/about-us/', new Set(['about-us'])) === 'about-us');
check('sitemap urls spread across sections', roundRobinBySection(['https://a.org/n/1', 'https://a.org/n/2', 'https://a.org/p/1']).indexOf('https://a.org/p/1') === 1);
check('robots disallow honoured', parseRobots('User-agent: *\nDisallow: /admin/').isDisallowed(new URL('https://a.org/admin/x')));
check('url list skips comments and blanks', parseUrlList('# c\n\nhttps://a.org/1\nhttps://a.org/1\n').length === 1);

// crawl
for (const p of expected.crawl.mustScan) check(`crawl reached ${p}`, pagePaths.includes(p));
for (const p of expected.crawl.mustScanOnce) check(`${p} scanned once (query variants collapsed)`, pagePaths.filter((x) => x === p).length === 1, `scanned ${pagePaths.filter((x) => x === p).length} times`);
check('no page from another site', results.pages.every((p) => new URL(p.url).hostname.endsWith('localhost')));
check('sitemap was used', results.crawl.sitemap.found >= 2);
const wwwPage = results.pages.find((p) => pathOf(p.url) === '/www-page.html');
check('www link was followed (page recorded under a real URL)', !!wwwPage);
const searchPage = results.pages.find((p) => pathOf(p.url) === '/search.html');
check('collapsed query variant is recorded on the page', !!searchPage && searchPage.queryVariantsCollapsed.length >= 1);

const keep = await readJson(outKeep);
check('--keep-query scans each query variant', keep.pages.filter((p) => pathOf(p.url) === '/search.html').length === 2);
const order = await readJson(outOrder);
check('small budget spreads across sections (2nd page is in /docs/, not the first link in the page)',
  order.pages.length === 2 && pathOf(order.pages[1].url).startsWith('/docs/'), order.pages.map((p) => pathOf(p.url)).join(', '));
{
  // serial crawl used --sitemap (adds /sitemap-only.html); parallel crawl used --keep-query (adds the second search variant)
  const serialPaths = new Set(results.pages.map((p) => pathOf(p.url)));
  const parallelPaths = new Set(keep.pages.map((p) => pathOf(p.url)));
  const missing = [...serialPaths].filter((x) => x !== '/sitemap-only.html' && !parallelPaths.has(x));
  check('3 workers reach every page 1 worker reaches, with no page scanned twice', missing.length === 0
    && new Set(keep.pages.map((p) => p.url)).size === keep.pages.length, `missing: ${missing.join(', ')}`);
}
const list = await readJson(outList);
check('--urls scans exactly the listed pages and follows no links', list.pages.length === 3 && list.crawl.mode === 'url-list',
  `got ${list.pages.length} pages`);

// evidence on every custom finding
for (const id of expected.evidence.customIdsNeedingElements) {
  const fs_ = results.pages.flatMap((p) => p.custom.filter((f) => f.id === id));
  check(`${id}: has findings to inspect`, fs_.length > 0);
  for (const f of fs_) {
    const ok = f.url && f.elements.length > 0 && f.elements.length <= 5 && f.elements.every((e) => e.selector && e.html);
    check(`${id} on ${f.url}: names page, selector and HTML`, ok);
  }
}

// focus indicator: screenshot comparison should flag only the link with no visible change
const fp = results.pages.find((p) => pathOf(p.url) === expected.focus.page);
const fi = fp ? fp.custom.find((f) => f.id === 'no-focus-indicator') : null;
const flagged = fi ? fi.elements.map((e) => e.selector) : [];
for (const s of expected.focus.mustFlag) check(`focus test flags ${s}`, flagged.includes(s), `flagged: ${flagged.join(', ')}`);
for (const s of expected.focus.mustNotFlag) check(`focus test does not flag ${s} (it has a visible change)`, !flagged.includes(s), `flagged: ${flagged.join(', ')}`);

// keyboard trap: a real trap is flagged; focus moving through an embedded frame is not
const trapOn = (u) => { const p = results.pages.find((x) => pathOf(x.url) === u); return !!p && p.custom.some((f) => f.id === 'keyboard-trap'); };
check(`keyboard trap is found on ${expected.keyboard.trapPage}`, trapOn(expected.keyboard.trapPage));
for (const u of expected.keyboard.noTrapPages) check(`no false keyboard trap on ${u} (focus passes through an embedded frame)`, !trapOn(u));
check('no keyboard trap reported anywhere else', results.pages.every((p) => pathOf(p.url) === expected.keyboard.trapPage || !p.custom.some((f) => f.id === 'keyboard-trap')));

// text spacing
const ts = results.pages.filter((p) => pathOf(p.url) === expected.textSpacing.page).flatMap((p) => p.custom.filter((f) => f.id === 'text-spacing-clipping'));
const tsSel = ts.flatMap((f) => f.elements.map((e) => e.selector + ' ' + e.html)).join('\n');
check('text-spacing finding names the clipped container', tsSel.includes(expected.textSpacing.mustContainSelectorPart), tsSel);
check('container that was already clipped is not blamed on spacing', !tsSel.includes(expected.textSpacing.mustNotContainSelectorPart), tsSel);
check('text-spacing selector is more than a bare tag name', ts.every((f) => f.elements.every((e) => /[.#:\[]/.test(e.selector))));

// third party
const mainKeys = new Set(results.issues.map((i) => i.key));
const thirdKeys = new Set(results.thirdPartyIssues.map((i) => i.key));
for (const k of expected.thirdParty.mustBeInThirdParty) check(`${k} is in the third-party list`, thirdKeys.has(k));
for (const k of expected.thirdParty.mustNotBeInMain) check(`${k} is not in the main list`, !mainKeys.has(k));

// reading level
const rl = expected.readingLevel;
const scored = results.pages.find((p) => pathOf(p.url) === rl.scoredPage);
check('long page gets a reading score', !!scored && scored.meta.readability.scored && scored.meta.readability.words >= rl.minWords);
const rf = scored && scored.custom.find((f) => f.id === 'reading-level');
check('reading-level finding prints the word count', !!rf && /from \d+ words/.test(rf.detail));
for (const u of rl.unscoredPages) {
  const p = results.pages.find((x) => pathOf(x.url) === u);
  check(`${u} (under ${rl.minWords} words) is not scored`, !!p && !p.meta.readability.scored && !p.custom.some((f) => f.id === 'reading-level'));
}
const report = await fs.readFile(path.join(outCrawl, 'report.md'), 'utf8');
check('report has a Third-party widgets section', /## Third-party widgets/.test(report));
check('report keeps the "cannot tell you" section', /## What this cannot tell you/.test(report));
const claims = report.split('\n')
  .filter((l) => !l.startsWith('> This is an automated') && !l.startsWith('- Whether PDFs')).join('\n');
check('report never says the site is accessible or compliant', !/\b(is|are) (fully |now )?(accessible|compliant|conformant|wcag)/i.test(claims));
check('report has no em dashes', !report.includes('\u2014'));

// recaptcha is a third-party widget: its width is not blamed on the site
const rc = results.pages.find((p) => pathOf(p.url) === '/recaptcha.html');
check('reCAPTCHA overflow is filed as third-party, not as the site\'s own reflow problem',
  !!rc && !rc.custom.some((f) => f.id === 'reflow-320') && rc.thirdParty.some((f) => f.id === 'reflow-320'));
const lst = results.pages.find((p) => pathOf(p.url) === '/list.html');
check('list-style text is reported as not scored for a stated reason', !!lst && lst.meta.readability.reason === 'list-like');

// app helpers: address, folders, earlier runs
{
  const ok = (t) => normaliseAddress(t);
  check('address: a bare domain gets https', ok('www.example.org').ok && ok('www.example.org').url === 'https://www.example.org/');
  check('address: pasted text with spaces around it is trimmed, a fragment is dropped', ok('  https://example.org/about#top  ').url === 'https://example.org/about');
  check('address: keeps an http address and a port', ok('http://localhost:8080/').url === 'http://localhost:8080/');
  check('address: empty, spaces inside, ftp and a bare word are refused with a plain reason',
    [ok(''), ok('my site.org'), ok('ftp://example.org'), ok('example')].every((x) => !x.ok && typeof x.error === 'string' && x.error.length > 20));
  check('address errors contain no em dashes', ![ok(''), ok('my site.org'), ok('ftp://example.org'), ok('example')].some((x) => x.error.includes('—')));
  check('folder names are safe on Windows', ![...'<>:"/\\|?*'].some((c) => safeName(`a${c}b`).includes(c)) && safeName('example.org:8080') === 'example.org-8080' && safeName('...') === 'site' && safeName('x. ') === 'x');
  check('run folder name has host and a UTC date and time', runFolderName('www.example.org', new Date('2026-12-05T10:45:00Z')) === 'www.example.org-2026-12-05-1045');
  check('a folder outside the results folder is refused', inside('/r', '/r/a') && !inside('/r', '/r/../etc') && !inside('/r', '/rr/a') && !inside('/r', '/etc'));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-runs-'));
  const mk = async (name, started, host, cancelled = false) => {
    await fs.mkdir(path.join(root, name));
    await fs.writeFile(path.join(root, name, 'results.json'), JSON.stringify({ target: `https://${host}/`, started, cancelled, pages: [{ url: `https://${host}/`, axe: { violations: [] }, custom: [] }], issues: [], thirdPartyIssues: [] }));
  };
  await mk('a-old', '2026-01-01 10:00 UTC', 'a.org'); await mk('a-new', '2026-02-01 10:00 UTC', 'a.org'); await mk('b-x', '2026-03-01 10:00 UTC', 'b.org');
  await mk('a-stopped', '2026-04-01 10:00 UTC', 'a.org', true);
  await fs.mkdir(path.join(root, 'junk'));
  const runs = await listRuns(root);
  check('runs are listed newest first and folders without results are ignored', runs.length === 4 && runs[0].name === 'a-stopped' && !runs.some((x) => x.name === 'junk'));
  const prev = await previousRun(root, 'a.org', path.join(root, 'a-new'));
  check('previous run is the latest complete run of the same site, skipping the current and stopped ones', prev && prev.started === '2026-01-01 10:00 UTC');
  check('no previous run for a new site', (await previousRun(root, 'c.org', null)) === null);
  const sum = summaryFor({ target: 'https://a.org/', pages: [1, 2], issues: results.issues, thirdPartyIssues: [], cancelled: false }, topThree2);
  check('summary has site, counts and plain top items', sum.site === 'a.org' && sum.pages === 2 && sum.top.every((t) => t.title && t.fix));
  await fs.rm(root, { recursive: true, force: true });
}

// hearing: pure functions (captions, flashing, embeds)
{
  check('words: punctuation, sound descriptions, speaker labels and tags are removed', JSON.stringify(normaliseWords("[MUSIC]\nNARRATOR: Don't stop—now! (laughs) >> <i>Hello</i> there &amp; welcome")) === JSON.stringify(['dont', 'stop', 'now', 'hello', 'there', 'welcome']), JSON.stringify(normaliseWords("[MUSIC]\nNARRATOR: Don't stop—now! (laughs) >> <i>Hello</i> there &amp; welcome")));
  check('words: music notes and curly apostrophes are handled', JSON.stringify(normaliseWords('♪ la la ♪ It’s fine')) === JSON.stringify(['its', 'fine']));
  const w = (s) => normaliseWords(s);
  check('difference: same text is 0, nothing in common is 1, empty against empty is 0, empty against text is 1',
    wordDifference(w('a b c'), w('a b c')) === 0 && wordDifference(w('one two three'), w('four five six')) === 1 && wordDifference([], []) === 0 && wordDifference([], w('a b')) === 1);
  check('difference: one wrong word in ten is 0.1, and it does not matter which list is first',
    Math.abs(wordDifference(w('a b c d e f g h i j'), w('a b c d e f g h i z')) - 0.1) < 1e-9 && wordDifference(w('a b c'), w('a b')) === wordDifference(w('a b'), w('a b c')));
  check('difference: capitalisation, punctuation and [sound] notes do not count', wordDifference(w('Ask not what your country can do for you.'), w('[applause] ASK NOT, what your country can do for you')) === 0);

  const vtt = '﻿WEBVTT\r\n\r\nNOTE a comment\r\nmore\r\n\r\nintro\r\n00:00:01.000 --> 00:00:03.500 align:start position:0%\r\n<v Ann>Hello <c.yellow>there</c></v>\r\n\r\n00:04.000 --> 00:06.250\r\nSecond line\r\nover two lines\r\n\r\n01:02:03.004 --> 01:02:04.000\r\nAn hour in\r\n';
  const cues = parseCaptions(vtt);
  check('captions: WebVTT with a BOM, CRLF, NOTE, ids, settings, tags and mm:ss times parses', cues.length === 3 && cues[0].start === 1 && cues[0].end === 3.5 && cues[0].text === 'Hello there' && cues[1].start === 4 && cues[1].text === 'Second line\nover two lines' && Math.abs(cues[2].start - 3723.004) < 1e-6, JSON.stringify(cues));
  const srt = '1\n00:00:01,500 --> 00:00:03,000\nFirst\n\n2\n00:00:03,500 --> 00:00:05,000\n<i>Second</i>\n';
  const sc = parseCaptions(srt);
  check('captions: SRT with comma times and tags parses', sc.length === 2 && sc[0].start === 1.5 && sc[1].text === 'Second');
  check('captions: junk and empty input give no cues and no error', parseCaptions('').length === 0 && parseCaptions('not a caption file').length === 0);
  check('captions: out-of-order cues are put in order', parseCaptions('WEBVTT\n\n00:05.000 --> 00:06.000\nB\n\n00:01.000 --> 00:02.000\nA\n').map((c) => c.text).join('') === 'AB');
  check('captions: the words of a caption file', JSON.stringify(captionWords(cues).slice(0, 3)) === JSON.stringify(['hello', 'there', 'second']));

  const spoken = [...Array(20)].map((_, i) => ({ text: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));       // speech from 0 to 10 seconds
  const half = uncoveredSpeech(spoken, [{ start: 0, end: 5, text: 'x' }], 0.5);
  check('coverage: captions for the first half leave the second half uncovered, as one stretch', half.total === 20 && half.uncovered >= 8 && half.uncovered <= 10 && half.stretches.length === 1 && half.stretches[0].start >= 5, JSON.stringify(half));
  check('coverage: full captions leave nothing uncovered', uncoveredSpeech(spoken, [{ start: 0, end: 10.5, text: 'x' }], 0.5).uncovered === 0);
  check('coverage: no captions at all leaves everything uncovered', uncoveredSpeech(spoken, [], 0.5).share === 1);
  const worst = worstCues([{ start: 0, end: 3, text: 'ask not what your country can do for you' }, { start: 4, end: 7, text: 'banana smoothie recipe with oats' }],
    [...'ask not what your country can do for you'.split(' ').map((t, i) => ({ text: t, start: i * 0.3, end: i * 0.3 + 0.2 })), ...'ask what you can do for your country'.split(' ').map((t, i) => ({ text: t, start: 4 + i * 0.4, end: 4.3 + i * 0.4 }))]);
  check('worst cues: names the caption that disagrees with what was said, and not the one that matches', worst.length === 1 && /banana/.test(worst[0].caption) && /ask what you can do/.test(worst[0].heard), JSON.stringify(worst));

  const draft = toVtt([{ text: 'Ask not what your country can do for you. Ask what you can do for your country, and then do it every single day without fail.', start: 0, end: 10 }, { text: '', start: 10, end: 11 }]);
  const back = parseCaptions(draft);
  check('draft: the WebVTT starts with WEBVTT, says it was made by a computer, and parses back', draft.startsWith('WEBVTT') && draft.includes(DRAFT_NOTE) && back.length >= 2);
  check('draft: long text is split into cues of about 80 characters, in time order, covering the whole span', back.every((c) => c.text.length <= 100) && back.every((c, i) => i === 0 || c.start >= back[i - 1].end - 1e-6) && back[0].start === 0 && Math.abs(back[back.length - 1].end - 10) < 0.01, JSON.stringify(back));
  check('draft: the text version also carries the warning and has no em dashes', toText([{ text: 'Hello' }]).startsWith(DRAFT_NOTE) && !draft.includes('—') && !DRAFT_NOTE.includes('—'));

  // flashing: a square wave of brightness over part of a 64 cell screen
  const frames = ({ hz, fps = 60, secs = 3, area = 1, low = 0.05, high = 0.95 }) => {
    const n = Math.round(fps * secs); const out = [];
    for (let k = 0; k < n; k++) {
      const t = k / fps; const on = hz ? Math.floor(t * hz * 2) % 2 : 0;
      out.push({ t, cells: Array.from({ length: 64 }, (_, c) => (c < area * 64 ? (on ? high : low) : 0.5)) });
    }
    return out;
  };
  const f8 = analyseFlashes(frames({ hz: 8 }));
  check('flashing: the whole screen flashing 8 times a second is flagged', f8.flagged && f8.flashesPerSecond >= 6 && f8.reliable, JSON.stringify(f8));
  check('flashing: 4 flashes a second (more than three) is flagged', analyseFlashes(frames({ hz: 4 })).flagged);
  check('flashing: 3 flashes a second is not flagged', !analyseFlashes(frames({ hz: 3 })).flagged);
  check('flashing: 2 flashes a second is not flagged', !analyseFlashes(frames({ hz: 2 })).flagged);
  const small = analyseFlashes(frames({ hz: 8, area: 0.05 }));
  check('flashing: a small area (5 per cent of the screen) flashing fast is not flagged', !small.flagged && small.areaMax < 0.1, JSON.stringify(small));
  check('flashing: a quarter of the screen flashing fast is flagged', analyseFlashes(frames({ hz: 8, area: 0.25 })).flagged);
  const fade = Array.from({ length: 180 }, (_, k) => ({ t: k / 60, cells: Array(64).fill((k % 60) / 60) }));
  check('flashing: a slow fade up and down is not flagged', !analyseFlashes(fade).flagged);
  const slides = Array.from({ length: 180 }, (_, k) => ({ t: k / 60, cells: Array(64).fill(Math.floor(k / 120) % 2 ? 0.9 : 0.1) }));
  check('flashing: a single change (a slide changing) is not flagged', !analyseFlashes(slides).flagged);
  check('flashing: two bright shades (0.85 and 1.0) are not flagged, because the darker is not below 0.80', !analyseFlashes(frames({ hz: 8, low: 0.85, high: 1 })).flagged);
  check('flashing: a small brightness step (under 10 per cent) is not flagged', !analyseFlashes(frames({ hz: 8, low: 0.3, high: 0.38 })).flagged);
  const burst = frames({ hz: 8, secs: 0.4 });                                   // 6 changes in under half a second
  const calm = Array.from({ length: 120 }, (_, k) => ({ t: 0.4 + k / 60, cells: Array(64).fill(burst[burst.length - 1].cells[0]) }));
  check('flashing: a burst of changes inside one second counts even if the rest is calm', analyseFlashes([...burst, ...calm]).changesPerSecond >= 5);
  const slow = analyseFlashes(frames({ hz: 8, fps: 4 }));
  check('flashing: a capture taken too slowly says it cannot judge, instead of saying all is well', !slow.reliable && /too slowly/.test(slow.note) && !slow.flagged, JSON.stringify(slow));
  check('flashing: too few frames says it cannot judge', !analyseFlashes(frames({ hz: 8, secs: 0.03 })).reliable);
  const ev = analyseFlashes(frames({ hz: 2, fps: 4 }), { eventDriven: true });
  check('flashing: from a screen capture (frames only on repaint) sparse frames mean a calm page, not an unreliable capture', ev.reliable && !ev.flagged && !ev.suspect, JSON.stringify(ev));
  const three = analyseFlashes(frames({ hz: 3 }));
  check('flashing: 3 flashes a second is not flagged but is "suspect", because it sits on the line and a person should look', !three.flagged && three.suspect && /person should look/.test(three.note), JSON.stringify(three));
  check('flashing: 2 flashes a second is not suspect either', !analyseFlashes(frames({ hz: 2 })).suspect && !analyseFlashes(frames({ hz: 2 })).flagged);
  check('flashing: the report numbers are given (when, how many)', f8.at !== null && f8.changesPerSecond >= 12 && f8.durationSec > 2.9);
  check('brightness: black is 0, white is 1, mid grey is about 0.22', relativeLuminance(0, 0, 0) === 0 && Math.abs(relativeLuminance(255, 255, 255) - 1) < 1e-9 && Math.abs(relativeLuminance(128, 128, 128) - 0.2159) < 0.002);

  // embeds and media links
  const yt = embedInfo('https://www.youtube.com/embed/abc?rel=0&autoplay=1');
  check('embeds: YouTube with autoplay=1 is a video that plays by itself', yt && yt.provider === 'YouTube' && yt.kind === 'video' && yt.autoplay === true);
  check('embeds: YouTube without autoplay, and with autoplay=0, do not', embedInfo('https://www.youtube-nocookie.com/embed/abc').autoplay === false && embedInfo('https://www.youtube.com/embed/abc?autoplay=0').autoplay === false);
  check('embeds: Vimeo, Wistia (autoPlay=true), SoundCloud and Spotify are recognised, audio ones as audio',
    embedInfo('https://player.vimeo.com/video/1?autoplay=true').autoplay === true && embedInfo('https://fast.wistia.net/embed/iframe/x?autoPlay=true').provider === 'Wistia'
    && embedInfo('https://w.soundcloud.com/player/?url=x').kind === 'audio' && embedInfo('https://open.spotify.com/embed/episode/1').kind === 'audio');
  check('embeds: an unknown site, a look-alike host and rubbish are not players', embedInfo('https://example.org/embed/1') === null && embedInfo('https://notyoutube.com/embed/1') === null && embedInfo('https://youtube.com.evil.example/x') === null && embedInfo('') === null);
  check('media links: audio and video files are told apart by their extension, ignoring the query and case', mediaLinkKind('/a/talk.mp3?x=1') === 'audio' && mediaLinkKind('/v/clip.MP4') === 'video' && mediaLinkKind('/page.html') === null && mediaLinkKind('https://x.org/a.m4a#t=5') === 'audio');
}

// hearing: comparing captions with speech
{
  const T = (t, s, e) => ({ text: t, start: s, end: e });
  const words = [T('And', 0.8, 1.1), T('so', 1.1, 1.5), T('my', 1.5, 1.8), T('fellow', 1.8, 2.2), T('Americans', 2.2, 3.9), T('ask', 3.9, 4.6), T('not', 4.6, 5.7), T('what', 5.7, 6), T('your', 6, 6.4), T('country', 6.4, 6.8), T('can', 6.8, 7), T('do', 7, 7.2), T('for', 7.2, 7.7), T('you', 8.2, 8.3), T('ask', 8.7, 8.9), T('what', 8.9, 9.3), T('you', 9.3, 9.5), T('can', 9.5, 9.7), T('do', 9.7, 9.9), T('for', 9.9, 10.2), T('your', 10.2, 10.6), T('country.', 10.6, 10.7)];
  const cue = (s, e, text) => ({ start: s, end: e, text });
  const good = [cue(0.7, 4.2, 'And so, my fellow Americans,'), cue(4.2, 8.4, 'ask not what your country can do for you,'), cue(8.4, 11, 'ask what you can do for your country.')];
  const g = compareCaptions(good, words, 11);
  check('captions vs speech: accurate captions are within the noise (difference under 0.15, nothing missing, nothing flagged)', g.difference < 0.15 && g.uncoveredShare < 0.1 && !g.mismatch && !g.missing, JSON.stringify(g));
  const wrong = [cue(0.7, 4.2, 'Welcome to our spring newsletter and thank you for reading'), cue(4.2, 8.4, 'this month we are baking banana bread with oats and honey'), cue(8.4, 11, 'see you all next month for many more simple recipes')];
  const w = compareCaptions(wrong, words, 11);
  check('captions vs speech: captions about something else are a mismatch, with an example', w.mismatch && !w.missing && w.difference > 0.8 && w.worst.length >= 1 && /banana|newsletter|recipes/.test(w.worst[0].caption), JSON.stringify(w));
  const part = compareCaptions([good[0]], words, 11);
  check('captions vs speech: captions that stop early are "missing parts" (a real stretch), not a mismatch', part.missing && !part.mismatch && part.uncoveredShare > 0.5 && part.stretches[0].words >= 8, JSON.stringify(part));
  const stray = compareCaptions(good.slice(0, 3), [...words, T('hello', 30, 30.5)], 31);
  check('captions vs speech: one stray uncaptioned word is not "missing parts"', !stray.missing, JSON.stringify({ share: stray.uncoveredShare, stretches: stray.stretches }));
  const edge = compareCaptions([cue(0.7, 11, 'And so my fellow Americans ask not what your country can do for you ask what you can do for your nation')], words, 11);
  check('captions vs speech: one different word in twenty-two is not a mismatch', !edge.mismatch && edge.difference < 0.15, JSON.stringify(edge));
  check('captions vs speech: only the part of the file that was listened to is compared (cues beyond 3 minutes are ignored)', compareCaptions([...good, cue(500, 510, 'a long way into the file where nobody listened')], words, 11).cues === 3);
  const med = [
    { source: 'element', kind: 'audio', src: 'https://x.org/a.mp3', captions: null, selector: 'a' }, { source: 'element', kind: 'video', src: 'https://x.org/v1.mp4', captions: false, selector: 'v1' },
    { source: 'element', kind: 'video', src: 'https://x.org/v2.mp4', captions: true, selector: 'v2' }, { source: 'embed', kind: 'video', src: 'https://www.youtube.com/embed/x', selector: 'yt' },
    { source: 'script', kind: 'audio', src: 'https://x.org/click.mp3', selector: 's' }, { source: 'element', kind: 'video', src: 'https://x.org/v2.mp4', captions: true, selector: 'dup' },
    { source: 'link', kind: 'audio', src: 'file:///etc/passwd', selector: 'bad' }, { source: 'link', kind: 'audio', src: 'https://x.org/l.mp3', selector: 'l' }];
  check('which media get listened to: only the page\'s own files, never embedded players or script sounds, each address once', chooseMedia(med, { max: 10 }).map((m) => m.selector).join() === 'v2,v1,a,l', chooseMedia(med, { max: 10 }).map((m) => m.selector).join());
  check('which media get listened to: videos with captions first, and the page limit is respected', chooseMedia(med, { max: 2 }).map((m) => m.selector).join() === 'v2,v1');
  const finds = () => [{ id: 'video-no-captions-track', count: 3, elements: [{ selector: 'v1', html: '' }, { selector: 'v2', html: '' }, { selector: 'v3', html: '' }], detail: '' }, { id: 'other', count: 1, elements: [] }];
  let fl = finds();
  const rf = refineCaptionFindings(fl, [{ selector: 'v1', speech: true, wordCount: 22, excerpt: 'And so my fellow' }, { selector: 'v2', speech: false }, { selector: 'v3', skipped: 'could not be fetched' }]);
  check('refining "no captions": a video with speech gets a note, a silent one is dropped, one not checked is left as it was', rf.silent === 1 && fl[0].count === 2 && fl[0].elements.length === 2 && /speech found \(22 words\).*And so my fellow/.test(fl[0].elements[0].note) && !fl[0].elements[1].note);
  fl = finds();
  refineCaptionFindings(fl, [{ selector: 'v1', speech: false }, { selector: 'v2', speech: false }, { selector: 'v3', speech: false }]);
  check('refining "no captions": if every video is silent the finding goes away, and other findings are untouched', fl.length === 1 && fl[0].id === 'other');
  const ch = wordsToChunks([...words, T('Later', 20, 20.4), T('words', 20.4, 20.8)]);
  check('draft cues: words are grouped at sentence ends, long pauses and about 14 words, keeping their times', ch.length === 3 && ch[0].start === 0.8 && ch[ch.length - 1].text === 'Later words' && ch.every((c) => c.text.split(' ').length <= 14), JSON.stringify(ch.map((c) => c.text)));
}

// hearing: listening to media on sampled pages (real model)
{
  const sr = await readJson(outSight);
  const pg = (u) => sr.pages.find((p) => pathOf(p.url) === u);
  const on = (u, id) => pg(u).custom.filter((f) => f.id === id);
  const rec = (u) => (pg(u).hearing.analysed || [])[0] || {};
  const txt = (fs_) => fs_.flatMap((f) => f.elements.map((e) => `${e.selector} ${e.note || ''}`)).join('\n');
  check('listening: the run records that the speech checker was on, which model, and how much it listened to', sr.crawl.senses.asr === 'on' && sr.crawl.senses.asrModel === 'whisper-tiny.en' && sr.crawl.senses.mediaListenedTo === 3 && sr.crawl.senses.hearing === 20, JSON.stringify(sr.crawl.senses));
  check('listening: it is off by default (the main crawl listened to nothing)', results.crawl.senses.asr === 'off' && results.pages.every((p) => !(p.hearing && p.hearing.analysed)));

  const g = rec('/captions-good.html');
  check('good captions: nothing is reported, and the figures show they match', ['captions-mismatch', 'captions-missing-parts', 'video-no-captions-track'].every((id) => on('/captions-good.html', id).length === 0) && g.captions && g.captions.read && g.captions.difference < 0.2 && g.captions.uncoveredShare < 0.15, JSON.stringify(g.captions));
  const w = on('/captions-wrong.html', 'captions-mismatch');
  check('wrong captions: reported as a mismatch, with what the caption says and what was heard, and labelled an estimate', w.length === 1 && /differ from the speech by about \d+%/.test(txt(w)) && /sounds like/.test(txt(w)) && /estimate/.test(w[0].detail), txt(w));
  check('wrong captions: not also reported as missing parts', on('/captions-wrong.html', 'captions-missing-parts').length === 0);
  const pt = on('/captions-partial.html', 'captions-missing-parts');
  check('partial captions: reported as missing parts with how many words and where, and not as a mismatch', pt.length === 1 && /of 22 spoken words/.test(txt(pt)) && /seconds/.test(txt(pt)) && on('/captions-partial.html', 'captions-mismatch').length === 0, txt(pt));
  const nc = on('/captions-none.html', 'video-no-captions-track');
  check('no captions: the finding stays and now says what is spoken', nc.length === 1 && /speech found \(\d+ words\).*fellow Americans/.test(txt(nc)) && /transcripts folder/.test(txt(nc)), txt(nc));
  check('silent video: the "no captions" finding is dropped, because there is nothing to caption', on('/captions-silent.html', 'video-no-captions-track').length === 0 && rec('/captions-silent.html').speech === false, JSON.stringify(rec('/captions-silent.html')));
  const fr = rec('/captions-french.html');
  check('a page in another language is not listened to, and says why, and the cheap finding is left alone', /in fr/.test(fr.skipped || '') && on('/captions-french.html', 'video-no-captions-track').length === 1 && !/speech found/.test(txt(on('/captions-french.html', 'video-no-captions-track'))), JSON.stringify(fr));
  const lk = rec('/captions-link.html');
  check('a link to a recording is listened to as well, and has speech', lk.source === 'link' && lk.speech === true && lk.wordCount >= 18, JSON.stringify(lk));
  check('the same file on several pages is listened to once, then reused', rec('/captions-wrong.html').cached === true && rec('/captions-none.html').cached === true && !rec('/captions-good.html').cached, JSON.stringify([rec('/captions-good.html').cached, rec('/captions-wrong.html').cached]));
  check('timings are recorded: seconds heard, time taken, and how many times faster than real time', typeof g.tookMs === 'number' && g.seconds > 10 && g.seconds < 12 && g.speedFactor > 0.5 && typeof pg('/captions-good.html').timing.hearingDeep === 'number', JSON.stringify({ took: g.tookMs, speed: g.speedFactor }));

  // draft transcripts on disk
  const dir = await fs.readdir(path.join(outSight, 'transcripts'));
  const vtts = dir.filter((f) => f.endsWith('.vtt'));
  check('drafts: a .vtt and a .txt are saved for each page where speech was found, with the page number in the name', vtts.length === 5 && dir.filter((f) => f.endsWith('.txt')).length === 5 && vtts.every((f) => /^\d{3}-/.test(f)), dir.join(','));
  const draftFile = pg('/captions-none.html').hearing.analysed[0].draft;
  const vttText = await fs.readFile(path.join(outSight, draftFile.vtt), 'utf8');
  const cuesBack = parseCaptions(vttText);
  check('drafts: the WebVTT says a computer made it, parses back, and carries the words', vttText.startsWith('WEBVTT') && vttText.includes(DRAFT_NOTE) && cuesBack.length >= 2 && /fellow Americans/.test(cuesBack.map((c) => c.text).join(' ')));
  check('drafts: the text version starts with the same warning', (await fs.readFile(path.join(outSight, draftFile.txt), 'utf8')).startsWith(DRAFT_NOTE));
  check('drafts: a silent video or a skipped one gets no draft, and results.json holds no draft text', !pg('/captions-silent.html').hearing.analysed[0].draft && !pg('/captions-french.html').hearing.analysed[0].draft && !JSON.stringify(sr).includes('_drafts') && !JSON.stringify(sr).includes('WEBVTT'));

  // when it cannot start, and when the limit is reached
  const server4 = http.createServer(server.listeners('request')[0]);
  await new Promise((res) => server4.listen(0, res));
  const b4 = `http://localhost:${server4.address().port}`;
  const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-noasr-'));
  const un = await runAudit({ urls: [`${b4}/captions-none.html`], delay: 0, senses: { reading: true, hearing: 1 }, _asrRoot: emptyRoot }, () => {});
  const unp = un.pages[0];
  check('speech checker cannot start: the audit finishes, says so, and the other senses and the cheap finding are intact',
    un.pages.length === 1 && un.crawl.senses.asr === 'unavailable' && /not available/.test(unp.hearing.analysed[0].skipped) && unp.custom.some((f) => f.id === 'video-no-captions-track') && unp.reading.lines.length > 0 && !!unp.hearing.media.length, JSON.stringify(un.crawl.senses));
  await fs.rm(emptyRoot, { recursive: true, force: true });
  const stuck = await runAudit({ urls: [`${b4}/captions-none.html`], delay: 0, senses: { reading: true, hearing: 1 }, _asrWorker: path.join(here, 'tools', 'asr-stub-silent.mjs'), _asrStartTimeout: 800 }, () => {});
  check('speech checker hangs on start: it is given up on after the limit and the audit still finishes', stuck.pages.length === 1 && stuck.crawl.senses.asr === 'unavailable', JSON.stringify(stuck.crawl.senses));
  const lim = await runAudit({ urls: [`${b4}/captions-none.html`, `${b4}/captions-link.html`], delay: 0, senses: { reading: true, hearing: 2, media: 1 } }, () => {});
  const skipped = lim.pages.map((p) => (p.hearing.analysed || [])[0]).filter((a) => a && a.skipped);
  check('limit on how many files are listened to: the second is skipped, with the reason', lim.crawl.senses.mediaListenedTo === 1 && skipped.length === 1 && /limit/.test(skipped[0].skipped), JSON.stringify(skipped));
  server4.close();
}

// hearing: flashing, watched on real pages
{
  const sr = await readJson(outSight);
  const pg = (u) => sr.pages.find((p) => pathOf(p.url) === u);
  const fl = (u) => (pg(u).hearing && pg(u).hearing.flash) || {};
  const found = (u) => pg(u).custom.filter((f) => f.id === 'flashing-content');
  const bad = fl('/flash-bad.html');
  check('flashing: a page that flashes 8 times a second is a Critical finding with the numbers', found('/flash-bad.html').length === 1 && found('/flash-bad.html')[0].severity === 'Critical' && bad.flagged && bad.changesPerSecond >= 10 && bad.reliable, JSON.stringify(bad));
  check('flashing: the finding says how many changes, when, and how much of the screen, and is honest that it is an approximation', /brightness changes in one second/.test(JSON.stringify(found('/flash-bad.html'))) && /approximation/.test(found('/flash-bad.html')[0].detail));
  const calmPages = ['/flash-slow.html', '/flash-small.html', '/flash-fade.html', '/flash-carousel.html', '/flash-bright.html', '/flash-calm.html'];
  check('flashing: two flashes a second, a small box flashing fast, a smooth fade, a slideshow and two very bright shades are NOT flagged, and none is even suspect', calmPages.every((u) => found(u).length === 0 && fl(u).flagged === false && fl(u).suspect === false && fl(u).reliable === true), calmPages.map((u) => u.slice(1, 12) + ':' + JSON.stringify([fl(u).flagged, fl(u).reliable, fl(u).changesPerSecond])).join(' '));
  check('flashing: the small box still counts as flashing for the numbers but is under the area line', fl('/flash-small.html').areaMax < 0.1 && fl('/flash-small.html').areaMax > 0, String(fl('/flash-small.html').areaMax));
  check('flashing: a page that does not move is recognised as still, not as a failed capture', fl('/flash-calm.html').static === true && fl('/flash-calm.html').reliable === true);
  check('flashing: the capture rate is recorded, and it is what the method can do (about 15 a second)', bad.fps >= 10 && bad.fps <= 40, `${bad.fps} fps, ${bad.frames} frames`);
  check('flashing: no page in this run came back "could not be checked"', sr.pages.every((p) => !p.custom.some((f) => f.id === 'flash-check-unclear')), sr.pages.filter((p) => p.custom.some((f) => f.id === 'flash-check-unclear')).map((p) => pathOf(p.url)).join());
  check('flashing: pages that were resized and photographed (the sight pass) are not mistaken for flashing, because the watching happens first', ['/colours.html', '/contrast-image.html', '/target.html', '/ocr.html', '/reading-golden.html'].every((u) => found(u).length === 0 && fl(u).flagged === false), ['/colours.html', '/contrast-image.html', '/target.html', '/ocr.html', '/reading-golden.html'].map((u) => u.slice(1, 8) + ':' + JSON.stringify(fl(u).flagged)).join(' '));
  check('flashing: it is off by default, and takes about 3 seconds when on', results.pages.every((p) => !(p.hearing && p.hearing.flash)) && sr.pages.filter((p) => p.timing.flash).every((p) => p.timing.flash > 2500 && p.timing.flash < 9000), sr.pages.map((p) => p.timing.flash).filter(Boolean).join(','));
  check('flashing: results.json carries the figures but no picture data', !JSON.stringify(sr).includes('b64') && !JSON.stringify(sr).includes('/9j/'));
  // never throws
  let bz5; for (const a of [{ channel: 'chrome' }, {}]) { try { bz5 = await chromium.launch({ args: ['--no-sandbox'], ...a }); break; } catch { /* try next */ } }
  const p5 = await (await bz5.newContext()).newPage(); await p5.close();
  const dead = await captureFlash(p5, { seconds: 1 });
  check('flashing: watching a page that has gone away answers "could not be watched" and does not throw', dead.reliable === false && /could not be watched/.test(dead.note), JSON.stringify(dead));
  await bz5.close();
  // the findings from a result
  const ff = flashFindings({ flagged: true, reliable: true, changesPerSecond: 14, flashesPerSecond: 7, at: 0.4, areaMax: 1, durationSec: 3 }, 'https://x.org/');
  check('flashing findings: a flagged result is one Critical finding naming the page', ff.length === 1 && ff[0].id === 'flashing-content' && ff[0].severity === 'Critical' && ff[0].url === 'https://x.org/' && ff[0].elements[0].selector === 'html');
  const fu = flashFindings({ flagged: false, reliable: false, note: 'Frames were captured too slowly to rule out fast flashing.' }, 'https://x.org/');
  check('flashing findings: an unreliable result is an advisory (a person decides), never "all clear"', fu.length === 1 && fu[0].id === 'flash-check-unclear' && fu[0].advisory === true);
  const sus = flashFindings({ flagged: false, suspect: true, reliable: true, note: 'The page changes brightness quickly (6 times in one second). That is close enough to the limit that a person should look at it.' }, 'https://x.org/');
  check('flashing findings: a suspect result is an advisory that says why, never silence', sus.length === 1 && sus[0].id === 'flash-check-unclear' && sus[0].advisory === true && /quickly/.test(sus[0].elements[0].note));
  check('flashing findings: a clear result gives nothing', flashFindings({ flagged: false, reliable: true }, 'https://x.org/').length === 0);
  check('flashing and captions have plain wording, and flashing outranks everything in the top three', ['flashing-content', 'flash-check-unclear', 'captions-mismatch', 'captions-missing-parts'].every((k) => PLAIN['custom:' + k] && PLAIN['custom:' + k].fix) && topThree([{ key: 'custom:flashing-content', severity: 'Critical', pageShare: 0.1, method: 'heuristic', scope: 'page', pages: new Set(['a']), title: 'x' }, { key: 'axe:color-contrast', severity: 'High', pageShare: 1, method: 'rule', scope: 'site-wide', pages: new Set(['a']), title: 'y' }])[0].key === 'custom:flashing-content');
}

// hearing: the report section and the session steps
{
  const sr = await readJson(outSight);
  const rep = await fs.readFile(path.join(outSight, 'report.html'), 'utf8');
  const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  check('report: has the "How your site sounds and moves" section with the media table, drafts and flashing', /How your site sounds and moves/.test(rep) && /Audio and video found/.test(rep) && /Draft transcripts you can start from/.test(rep) && /<h3 id="flashing">Flashing/.test(rep));
  check('report: says plainly that listening is a guess by a computer, and that embeds are never listened to', /made a guess at the words/.test(rep) && /estimate/.test(rep) && /never downloaded or listened to/.test(rep));
  const rowOf = (title) => (rep.split('<tr>').find((row) => row.includes(title)) || '');
  check('report: the media table shows what listening found for each video (agree, differ, missing, no speech, other language)',
    /captions agree with the speech/.test(strip(rowOf('Captions that match'))) && /captions differ from the speech by about \d+%/.test(strip(rowOf('Captions that are wrong'))) && /of the speech has no caption/.test(strip(rowOf('Captions that stop early')))
    && /no speech found/.test(strip(rowOf('A video with no speech'))) && /Not listened to: the page is in fr/.test(strip(rowOf('Une page'))));
  const links = [...rep.matchAll(/href="(transcripts\/[^"]+)"/g)].map((m) => m[1]);
  check('report: the draft transcript links point at files that exist in the results folder', links.length >= 10 && (await Promise.all(links.map((l) => fs.access(path.join(outSight, l)).then(() => true, () => false)))).every(Boolean), `${links.length} links`);
  check('report: names the page that flashed and says what the flashing check cannot see', /flashed too much/.test(rep) && /Whole screen flashing 8 times a second/.test(rep) && /about 15 times a second/.test(rep));
  check('report: "What this cannot tell you" now covers embeds, audio description and the fastest flashing', /Anything inside embedded players/.test(rep) && /Whether a video needs audio description/.test(rep) && /fastest flashing was missed/.test(rep) && /estimate by a speech recogniser/.test(rep));
  const plain = await fs.readFile(path.join(outCrawl, 'report.html'), 'utf8');
  check('report: a run that listened to nothing still lists the media it found, and has no drafts or flashing parts', /Audio and video found/.test(plain) && !/Draft transcripts you can start/.test(plain) && !/<h3 id="flashing">/.test(plain));

  const ses = generateSession(sr, { now: new Date('2026-12-06T10:00:00Z') });
  const step = (re) => ses.steps.find((s) => re.test(s.title));
  const cap = step(/captions on Captions that are wrong/);
  check('session: the captions step for a listened-to video names the draft transcript and what the computer thinks', !!cap && cap.instructions.some((t) => /transcripts" folder.*\.txt/.test(t)) && cap.instructions.some((t) => /differ from the speech by about \d+ percent/.test(t)), JSON.stringify(cap && cap.instructions.slice(4)));
  const cap2 = step(/captions on Captions that stop early/);
  check('session: a partly captioned video says how much has no caption', !!cap2 && cap2.instructions.some((t) => /no caption/.test(t)));
  const fstep = step(/Whole screen flashing 8 times a second for flashing/);
  check('session: a flashing step exists for the flashing page and opens with a safety line', !!fstep && /do not do this step if you, or anyone near you/.test(fstep.instructions[0]) && fstep.relatesTo.includes('custom:flashing-content'), fstep && fstep.instructions[0]);
  check('session: flashing steps are limited to 3, and only for pages that flashed or were suspect', ses.steps.filter((s) => /for flashing$/.test(s.title)).length >= 1 && ses.steps.filter((s) => /for flashing$/.test(s.title)).length <= 3 && !ses.steps.some((s) => /Slow|small box|smooth fade|slideshow/.test(s.title) && /flashing/.test(s.title)));
  check('session: an audio description step exists when videos may need it, and says only a person can decide', !!step(/eyes closed/) && step(/eyes closed/).instructions.some((t) => /Only a person can decide/.test(t)));
  const none = generateSession(results);
  check('session: with no listening or flashing data there are no flashing or draft lines (nothing invented)', !none.steps.some((s) => /for flashing$/.test(s.title)) && !none.steps.some((s) => s.instructions.some((t) => /draft transcript/.test(t))));
  const sesText = JSON.stringify(ses);
  check('session: all the new steps are in plain words, with no em dashes and no accessibility claims', !sesText.includes('—') && !/\b(is|are) (now )?(accessible|compliant|conformant)\b/i.test(sesText));
  check('session: every step still points at a page that was scanned', ses.steps.every((s) => !s.page || sr.pages.some((p) => p.url === s.page)));
}

// hearing: speech recognition (real model), and what happens when it fails
{
  const fixtures = http.createServer(async (req, res) => {
    let body; try { body = await fs.readFile(path.join(root, req.url.split('?')[0])); } catch { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(req.url)] || 'application/octet-stream', 'content-length': body.length }); res.end(body);
  });
  await new Promise((res) => fixtures.listen(0, res));
  const base = `http://localhost:${fixtures.address().port}`;
  let bz3;
  for (const a of [{ channel: 'chrome' }, {}]) { try { bz3 = await chromium.launch({ args: ['--no-sandbox'], ...a }); break; } catch { /* try next */ } }
  const ctx3 = await bz3.newContext();
  const TRUTH = normaliseWords('And so my fellow Americans, ask not what your country can do for you, ask what you can do for your country.');

  check('speech: stock phrases and lone words from a silent or musical file are not speech, but real speech is',
    !looksLikeSpeech([{ text: 'You' }]) && !looksLikeSpeech([{ text: 'The end.' }]) && !looksLikeSpeech(Array(30).fill({ text: 'Thank you' })) && !looksLikeSpeech('thank you for watching bye bye thank you'.split(' '))
    && looksLikeSpeech(TRUTH) && looksLikeSpeech([...'we are open on monday to friday from nine until five and on saturdays by appointment'.split(' ')]));

  let modelThere = true;
  try { preflightAsr(); } catch (e) { modelThere = false; console.log('FAIL the speech model is not downloaded: run  npm run fetch-models  (' + e.message + ')'); fails++; total++; }
  if (modelThere) {
    let asr;
    const t0 = Date.now();
    try { asr = await createAsr(); } catch (e) { check('speech: the model starts', false, e.message); }
    if (asr) {
      check('speech: the model starts from files on disk in a reasonable time', Date.now() - t0 < 30000, `${Date.now() - t0} ms`);
      const get = async (name) => { const m = await fetchMedia(ctx3, `${base}/${name}`); return m.error ? m : decodeAudio(ctx3, m.bytes); };
      const mp3 = await get('speech.mp3'); const mp4 = await get('speech.mp4');
      check('speech: mp3 and mp4 are fetched and decoded by the browser into 11 seconds of audio', !mp3.error && !mp4.error && Math.abs(mp3.seconds - 11) < 0.5 && Math.abs(mp4.seconds - 11) < 0.5, JSON.stringify([mp3.error, mp4.error]));
      const r3 = await asr.transcribe(mp3.samples);
      check('speech: the known speech is transcribed almost word for word (difference under 0.15)', wordDifference(TRUTH, normaliseWords(r3.text)) < 0.15, r3.text);
      check('speech: every word has a time, in order, inside the clip', r3.words.length >= 18 && r3.words.every((w, i) => w.start >= 0 && w.end <= 11.6 && w.end >= w.start && (i === 0 || w.start >= r3.words[i - 1].start - 0.01)), JSON.stringify(r3.words.slice(0, 3)));
      check('speech: it counts as speech', looksLikeSpeech(r3.words));
      const r4 = await asr.transcribe(mp4.samples);
      check('speech: the mp4 gives the same words as the mp3', wordDifference(normaliseWords(r3.text), normaliseWords(r4.text)) < 0.1);
      const tone = await get('tone.mp3');
      const rt = await asr.transcribe(tone.samples);
      check('speech: a plain tone is not mistaken for speech, even if the model invents a word', !looksLikeSpeech(rt.words), rt.text);
      check('speech: the time taken is recorded, and is not wildly slower than real time on this machine', typeof r3.took === 'number' && r3.took < 11000 * 2, `${r3.took} ms for ${r3.seconds} s`);
      console.log(`(speech timing: ${r3.seconds} s of audio transcribed in ${r3.took} ms, ${(r3.seconds / (r3.took / 1000)).toFixed(1)}x real time, model ${asr.model})`);
      await asr.terminate();
      check('speech: after it is stopped it answers at once with a reason, not a hang', await asr.transcribe(new Float32Array(16000)).then(() => false, (e) => /stopped/.test(e.message)));
    }
  }

  // the media pipeline's own failures
  const gone = await fetchMedia(ctx3, `${base}/nope.mp3`);
  check('media: a missing file is reported plainly, not thrown', /404/.test(gone.error || ''), JSON.stringify(gone));
  const big = await fetchMedia(ctx3, `${base}/speech.mp4`, { maxBytes: 1000 });
  check('media: a file over the size limit is refused before it is downloaded, and the reason says so', /over the/.test(big.error || ''), JSON.stringify(big.error));
  const notWeb = await fetchMedia(ctx3, 'file:///etc/passwd');
  check('media: only web addresses are fetched', notWeb.error === 'not a web address');
  const garbage = await decodeAudio(ctx3, Buffer.from('this is not audio at all'));
  check('media: bytes that are not audio give a plain reason, not an exception', /not audio/.test(garbage.error || ''), JSON.stringify(garbage));
  const html = await decodeAudio(ctx3, await fs.readFile(path.join(root, 'index.html')));
  check('media: a web page given as audio is refused the same way', !!html.error);
  const capped = await decodeAudio(ctx3, await fs.readFile(path.join(root, 'speech.mp3')), { maxSeconds: 5 });
  check('media: only the first part is decoded when the limit is shorter than the file', Math.abs(capped.seconds - 5) < 0.1 && Math.abs(capped.fullSeconds - 11) < 0.5, `${capped.seconds}/${capped.fullSeconds}`);

  // the safe-failure paths (the lesson from OCR): never a crash, never a hang
  const empty3 = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-nomodel-'));
  let ms = Date.now(); let why = '';
  try { await createAsr({ root: empty3 }); } catch (e) { why = e.message; }
  check('safe failure: a missing model list is an ordinary "not available", at once', /speech model files is missing/.test(why) && Date.now() - ms < 2000, why);
  await fs.mkdir(path.join(empty3, 'files'), { recursive: true });
  await fs.copyFile(path.join(here, '..', 'models', 'manifest.json'), path.join(empty3, 'manifest.json'));
  ms = Date.now(); why = '';
  try { await createAsr({ root: empty3 }); } catch (e) { why = e.message; }
  check('safe failure: a manifest with no model files names what is missing, and does not go to the internet for it', /missing or damaged: config\.json/.test(why) && Date.now() - ms < 2000, why);
  let threw = ''; try { preflightAsr({ model: 'whisper-nonsense' }); } catch (e) { threw = e.message; }
  check('safe failure: an unknown model name is refused clearly', /no speech model called whisper-nonsense/.test(threw));
  await fs.rm(empty3, { recursive: true, force: true });

  const stub = (n) => path.join(here, 'tools', n);
  ms = Date.now(); why = '';
  try { await createAsr({ workerFile: stub('asr-stub-silent.mjs'), startTimeout: 700 }); } catch (e) { why = e.message; }
  check('safe failure: a worker that never says it is ready is given up on after the time limit', /starting speech checking took longer/.test(why) && Date.now() - ms < 5000, `${why} (${Date.now() - ms} ms)`);
  ms = Date.now(); why = '';
  try { await createAsr({ workerFile: stub('asr-stub-failed.mjs') }); } catch (e) { why = e.message; }
  check('safe failure: a worker that reports it could not load the model gives that reason', /could not be loaded/.test(why) && Date.now() - ms < 5000, why);
  const hung = await createAsr({ workerFile: stub('asr-stub-ready-silent.mjs') });
  ms = Date.now(); why = '';
  try { await hung.transcribe(new Float32Array(16000), { timeoutMs: 600 }); } catch (e) { why = e.message; }
  check('safe failure: a transcription that never finishes is stopped after its time limit', /transcribing took longer/.test(why) && Date.now() - ms < 5000 && hung.isDead(), `${why} (${Date.now() - ms} ms)`);
  ms = Date.now(); why = '';
  try { await hung.transcribe(new Float32Array(16000)); } catch (e) { why = e.message; }
  check('safe failure: after that the worker is not used again, and the answer is immediate', /took longer/.test(why) && Date.now() - ms < 200, `${why} (${Date.now() - ms} ms)`);
  const crashy = await createAsr({ workerFile: stub('asr-stub-crash.mjs') });
  why = '';
  try { await crashy.transcribe(new Float32Array(16000)); } catch (e) { why = e.message; }
  check('safe failure: a worker that crashes gives a plain error and does not take the program down', /speech worker stopped|boom/.test(why) && crashy.isDead(), why);
  check('safe failure: the time allowed grows with the length of the audio, from 30 seconds to about 12 minutes for the longest clip we take', transcribeLimit(0) === 30000 && transcribeLimit(180) === 750000 && transcribeLimit(60) > transcribeLimit(30));

  await bz3.close();
  fixtures.close();
}

// hearing: the media inventory and what plays by itself
{
  const pg = (u) => results.pages.find((p) => pathOf(p.url) === u);
  const on = (u, id) => { const p = pg(u); return p ? p.custom.filter((f) => f.id === id) : []; };
  const sels = (fs_) => fs_.flatMap((f) => f.elements.map((e) => e.selector));
  const txt = (fs_) => fs_.flatMap((f) => f.elements.map((e) => `${e.selector} ${e.html} ${e.note || ''}`)).join('\n');
  const bad = '/media-bad.html', good = '/media-good.html';

  const sound = on(bad, 'audio-autoplay');
  check('autoplay sound: flags the attribute, the script-made Audio and the embed with autoplay=1 (and no more)', sound.length === 1 && sound[0].count === 3 && sels(sound).includes('#auto-attr') && sels(sound).includes('(made by a script, not in the page)') && sels(sound).includes('#yt-auto'), `${sels(sound)} count ${sound[0] && sound[0].count}`);
  check('autoplay sound: leaves alone autoplay WITH a pause control, muted autoplay and a player that does not autoplay', !['#auto-controls', '#auto-muted', '#yt-calm', '#motion-bad'].some((x) => sels(sound).includes(x)), sels(sound).join(','));
  check('autoplay sound: says how it was found (attribute, script, embed address)', /\(attribute\)/.test(txt(sound)) && /\(script\)/.test(txt(sound)) && /autoplay in its address/.test(txt(sound)));
  const motion = on(bad, 'autoplay-motion');
  check('autoplay motion: flags a silent looping video with no controls, not the one with controls', motion.length === 1 && sels(motion).join() === '#motion-bad', sels(motion).join());
  const nt = on(bad, 'audio-no-transcript');
  check('no transcript: flags the recording and the audio link with nothing beside them, not the one with a transcript link', ['#pod-bad', '#link-bad'].every((x) => sels(nt).includes(x)) && !sels(nt).includes('#pod-good'), sels(nt).join(','));
  check('no transcript: audio made by a script is not blamed for missing a transcript', !sels(nt).includes('(made by a script, not in the page)'));
  const ad = on(bad, 'audio-description-check');
  check('audio description: an advisory listing videos with no description track, leaving out the one that has it', ad.length === 1 && ad[0].advisory === true && sels(ad).includes('#vid-plain') && !sels(ad).includes('#vid-described'), sels(ad).join(','));
  check('media done well: nothing about sound, motion, transcripts or description is reported', ['audio-autoplay', 'autoplay-motion', 'audio-no-transcript', 'audio-description-check'].every((id) => on(good, id).length === 0), JSON.stringify(pg(good).custom.map((f) => f.id)));
  check('the old attribute-only autoplay check is gone, replaced by the two new ones', !results.issues.some((i) => i.id === 'autoplay-media') && results.issues.some((i) => i.id === 'audio-autoplay'));
  const other = results.pages.filter((p) => ![bad, good].includes(pathOf(p.url)) && p.custom.some((f) => ['audio-autoplay', 'autoplay-motion'].includes(f.id))).map((p) => pathOf(p.url));
  check('autoplay checks raise no alarm on any other fixture page', other.length === 0, other.join(','));

  const inv = pg(bad).hearing.media;
  const by = (s) => inv.filter((m) => m.source === s);
  check('inventory: counts elements, script-made media, embeds and links on the bad page', by('element').length === 9 && by('script').length === 1 && by('embed').length === 2 && by('link').length === 1, `${by('element').length}/${by('script').length}/${by('embed').length}/${by('link').length}`);
  const rec = (sel) => inv.find((m) => m.selector === sel);
  check('inventory: captions and description tracks are read from the page', rec('#vid-plain').captions === true && rec('#motion-bad').captions === false && rec('#vid-described').descriptions === true && rec('#vid-plain').descriptions === false);
  check('inventory: a transcript beside a recording is found, and a missing one is not invented', rec('#pod-good').transcript === true && rec('#pod-bad').transcript === false && rec('#link-bad').transcript === false);
  check('inventory: players are recognised by provider, with autoplay read from the address', rec('#yt-auto').provider === 'YouTube' && rec('#yt-auto').autoplay === 'embed' && rec('#yt-calm').autoplay === false);
  check('inventory: controls, muted and loop are recorded', rec('#auto-controls').controls === true && rec('#auto-attr').controls === false && rec('#auto-muted').muted === true && rec('#auto-attr').loop === true);
  check('inventory: the whole inventory is small enough to keep in the results file', JSON.stringify(inv).length < 20000, `${JSON.stringify(inv).length} bytes`);
  check('inventory: every page has a hearing record and a timing, and the typical page costs under 100 ms', results.pages.every((p) => p.hearing && Array.isArray(p.hearing.media) && typeof p.timing.hearing === 'number') && (() => { const m = results.pages.map((p) => p.timing.hearing).sort((a, b) => a - b); return m[Math.floor(m.length / 2)] < 100; })());
  check('inventory: the new checks have plain wording and honest labels', ['audio-autoplay', 'autoplay-motion', 'audio-no-transcript', 'audio-description-check'].every((k) => PLAIN['custom:' + k] && PLAIN['custom:' + k].fix) && methodFor('custom', 'audio-no-transcript', false) === 'heuristic' && methodFor('custom', 'audio-description-check', true) === 'needs-person');
}

// reading sense (screen reader transcript)
{
  const g = results.pages.find((p) => pathOf(p.url) === expected.readingGolden.page);
  check('reading: the transcript for a known page matches the golden lines exactly', !!g && g.reading && JSON.stringify(g.reading.lines) === JSON.stringify(expected.readingGolden.lines),
    g && g.reading ? g.reading.lines.join(' | ') : 'no reading record');
  check('reading: stats count headings, landmarks, links, buttons, fields and unnamed things', !!g && JSON.stringify(g.reading.stats) === JSON.stringify(expected.readingGolden.stats));
  check('reading: the screen reader lists are filled in', !!g && g.reading.headings[0].text === 'Contact us' && g.reading.landmarks.length === 4 && g.reading.links.length === 2 && g.reading.fields.length === 3);
  check('reading: every scanned page has a transcript and a timing', results.pages.every((p) => p.reading && p.reading.lines.length > 0 && typeof p.timing.reading === 'number'));
  {
    // the first page pays a one-off start-up cost (over a second on a cold Windows machine), so judge the typical page
    const ms = results.pages.map((p) => p.timing.reading).sort((a, b) => a - b);
    check('reading: capturing the tree is cheap (median under 100 ms, no page over 3 seconds)', ms[Math.floor(ms.length / 2)] < 100 && ms[ms.length - 1] < 3000, ms.join(','));
  }
  check('reading: transcripts never contain DOM ids or other internals', !JSON.stringify(results.pages.map((p) => p.reading)).includes('backend'));
  // pure function, synthetic trees
  const N = (nodeId, role, name, extra = {}) => ({ nodeId: String(nodeId), role: { value: role }, name: { value: name }, ignored: false, childIds: [], ...extra });
  const tree = (nodes, links = {}) => { for (const [p, kids] of Object.entries(links)) nodes.find((n) => n.nodeId === String(p)).childIds = kids.map(String); nodes.forEach((n) => { for (const k of n.childIds) nodes.find((m) => m.nodeId === k).parentId = n.nodeId; }); return nodes; };
  const t1 = buildTranscript(tree([N(1, 'RootWebArea', 'T'), N(2, 'none', undefined, { ignored: true }), N(3, 'link', ''), N(4, 'StaticText', 'Hi '), N(5, 'StaticText', 'there'), N(6, 'paragraph', '')], { 1: [2], 2: [6, 3], 6: [4, 5] }), { title: 'T' });
  check('reading: ignored wrappers are walked through, unnamed links are called out', JSON.stringify(t1.record.lines) === JSON.stringify(['page, T', 'Hi there', 'link, (no name)']) && t1.record.stats.unnamedLinks === 1);
  const many = [N(1, 'RootWebArea', 'T')]; const ids = [];
  for (let i = 0; i < 500; i++) { many.push(N(i + 2, 'heading', `H${i}`, { properties: [{ name: 'level', value: { value: 2 } }] })); ids.push(i + 2); }
  const t2 = buildTranscript(tree(many, { 1: ids }), { title: 'T' });
  check('reading: long pages are cut at the line cap and say so', t2.record.lines.length === MAX_LINES && t2.record.truncated === true && t2.record.totalLines === 501);
  check('reading: text pieces join like speech', joinText(['Call us ', 'today', '.']) === 'Call us today.' && joinText(['one', 'two']) === 'one two' && joinText(['(', 'x', ')']) === '(x)');
  check('reading: a form or region without a name is not announced as a landmark',
    JSON.stringify(buildTranscript(tree([N(1, 'RootWebArea', 'T'), N(2, 'form', ''), N(3, 'region', 'Offers')], { 1: [2, 3] }), { title: 'T' }).record.lines) === JSON.stringify(['page, T', 'region landmark, Offers']));
  // an older (schema 2) results file must still open, compare and report
  try {
    const old = JSON.parse(await fs.readFile(path.join(here, '..', 'dlc-audit-3', 'results.json'), 'utf8'));
    const asSets = (l) => l.map((i) => ({ ...i, pages: new Set(i.pages) }));
    const html = renderHtmlReport({ results: { ...old, issues: asSets(old.issues), thirdPartyIssues: asSets(old.thirdPartyIssues) } });
    check('compatibility: a schema 2 audit still renders a report and compares with itself', html.length > 5000 && compareRuns(old, old).fixed === 0);
  } catch (e) { if (e.code !== 'ENOENT') check('compatibility: a schema 2 audit still renders a report', false, e.message); }
}

// reading checks: each has a bad case that must be found and a good case that must not be
{
  const on = (u, id) => { const p = results.pages.find((x) => pathOf(x.url) === u); return p ? p.custom.filter((f) => f.id === id) : []; };
  const text = (fs_) => fs_.flatMap((f) => f.elements.map((e) => `${e.selector} ${e.html} ${e.note || ''}`)).join('\n');
  const lin = on('/reading.html', 'label-in-name');
  check('label-in-name: flags the button named "Go" that shows "Search"', lin.length === 1 && /aria-label="Go"/.test(text(lin)), text(lin));
  check('label-in-name: leaves alone a matching name and an icon-only button', !/Search the site|Close/.test(text(lin)));
  const dup = on('/reading.html', 'link-purpose-duplicate');
  check('link-purpose-duplicate: flags "Housing" going to two places', dup.length === 1 && /Housing/.test(dup[0].detail) && /different places/.test(dup[0].detail), dup[0] && dup[0].detail);
  check('link-purpose-duplicate: leaves alone different names and the same name going to the same place', !/Annual report|Contact/.test(dup[0] ? dup[0].detail : '') && !/Annual report|>Contact</.test(text(dup)));
  const ord = on('/reading.html', 'reading-order-mismatch');
  const ordT = text(ord);
  check('reading-order-mismatch: flags row-reverse and CSS order', /reversed/.test(ordT) && /ordered/.test(ordT), ordT);
  check('reading-order-mismatch: leaves alone a normal row, a normal two-column grid and a row of very different heights centred', !/#normal|two-column|#centred/.test(ordT), ordT);
  check('reading-order-mismatch: says what is read and what is shown', /read as: .*Shown as:/.test(ordT));
  check('tab-order-jump: flags the page whose tabindex numbers send focus up the page', on('/taborder.html', 'tab-order-jump').length === 1);
  const jumpElsewhere = results.pages.filter((p) => pathOf(p.url) !== '/taborder.html' && p.custom.some((f) => f.id === 'tab-order-jump')).map((p) => pathOf(p.url));
  check('tab-order-jump: not reported on any other fixture page', jumpElsewhere.length === 0, jumpElsewhere.join(', '));
  const elsewhere = results.pages.filter((p) => pathOf(p.url) !== '/reading.html' && p.custom.some((f) => ['label-in-name', 'link-purpose-duplicate', 'reading-order-mismatch'].includes(f.id))).map((p) => pathOf(p.url) + ':' + p.custom.filter((f) => ['label-in-name', 'link-purpose-duplicate', 'reading-order-mismatch'].includes(f.id)).map((f) => f.id));
  check('reading checks: no false alarms on the other fixture pages', elsewhere.length === 0, elsewhere.join(', '));
  check('reading checks are labelled heuristics where context can excuse them', methodFor('custom', 'link-purpose-duplicate', false) === 'heuristic' && methodFor('custom', 'reading-order-mismatch', false) === 'heuristic' && methodFor('custom', 'label-in-name', false) === 'rule');
  check('reading checks have plain wording', ['label-in-name', 'link-purpose-duplicate', 'reading-order-mismatch', 'tab-order-jump'].every((k) => PLAIN['custom:' + k] && PLAIN['custom:' + k].fix));
}

// sight renders
{
  const sr = await readJson(outSight);
  const sampled = sr.pages.filter((p) => p.sight);
  check('sight: exactly the first 5 of 20 pages were photographed', sr.pages.length === 20 && sampled.length === 5 && !sr.pages[5].sight, sr.pages.map((p) => !!p.sight).join(','));
  check('sight: each photographed page has all 8 modes', sampled.every((p) => p.sight.modes.length === 8 && ['normal', 'zoom200', 'reflow320', 'forced-colors', 'dark', 'greyscale', 'red-green', 'blue-yellow'].every((m) => p.sight.modes.some((x) => x.mode === m))));
  const files = sampled.flatMap((p) => p.sight.modes.map((m) => path.join(outSight, m.file)));
  const sizes = await Promise.all(files.map((f) => fs.stat(f).then((s) => s.size, () => -1)));
  check('sight: every picture exists and is small (under 150 KB)', sizes.every((n) => n > 1000 && n < 150 * 1024), sizes.join(','));
  check('sight: no picture bytes leak into results.json', !JSON.stringify(sr).includes('"bytes"') && !JSON.stringify(sr).includes('_renders'));
  check('sight: the heavy pass is timed and stays under 6 seconds a page', sampled.every((p) => typeof p.timing.sight === 'number' && p.timing.sight < 6000), sampled.map((p) => p.timing.sight).join(','));
  check('sight: pages that were not photographed carry no sight timing', !sr.pages[5].timing.sight);
  check('sight: off by default (the main crawl photographed nothing)', results.pages.every((p) => !p.sight));

  // decode the pictures and look at the pixels
  let bz;
  for (const a of [{ channel: 'chrome' }, {}]) { try { bz = await chromium.launch({ args: ['--no-sandbox'], ...a }); break; } catch { /* try next */ } }
  const dp = await (await bz.newContext()).newPage();
  const look = async (mode) => {
    const b64 = (await fs.readFile(path.join(outSight, sampled[0].sight.modes.find((m) => m.mode === mode).file))).toString('base64');
    return dp.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let chroma = 0; let coloured = 0;
      for (let i = 0; i < d.length; i += 4) { const k = Math.max(Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2]), Math.abs(d[i] - d[i + 2])); chroma = Math.max(chroma, k); if (k > 60) coloured++; }
      const at = (px, py) => { const o = (py * c.width + px) * 4; return [d[o], d[o + 1], d[o + 2]]; };
      return { w: bmp.width, h: bmp.height, chroma, coloured: coloured / (d.length / 4), red: at(120, 70), green: at(340, 70), blue: at(560, 70), bg: at(Math.min(900, c.width - 5), Math.min(400, c.height - 5)) };
    }, b64);
  };
  const L = {};
  for (const m of ['normal', 'zoom200', 'reflow320', 'forced-colors', 'dark', 'greyscale', 'red-green', 'blue-yellow']) L[m] = await look(m);
  check('sight: the pictures are the sizes they claim (1280, 640 and 320 wide)', L.normal.w === 1280 && L.zoom200.w === 640 && L.reflow320.w === 320, `${L.normal.w},${L.zoom200.w},${L.reflow320.w}`);
  check('sight: the normal view really has colour', L.normal.chroma > 150 && L.normal.red[0] > 150 && L.normal.green[1] > 120 && L.normal.blue[2] > 150, JSON.stringify(L.normal));
  check('sight: greyscale really is grey', L.greyscale.chroma < 12, `chroma ${L.greyscale.chroma}`);
  check('sight: forced colours replaces the colours (the coloured blocks are gone; text edge fringing does not count)', L['forced-colors'].coloured < 0.005 && L.normal.coloured > 0.03 && L['forced-colors'].red.every((v) => v > 240), JSON.stringify(L['forced-colors']));
  check('sight: dark mode really is dark', L.dark.bg.every((v) => v < 60) && L.normal.bg.every((v) => v > 240), `${L.dark.bg} vs ${L.normal.bg}`);
  const rg = (c) => c[0] - c[1];
  check('sight: red-green simulation pulls red and green together', Math.abs(rg(L['red-green'].red) - rg(L['red-green'].green)) < 0.25 * Math.abs(rg(L.normal.red) - rg(L.normal.green)), `${Math.abs(rg(L['red-green'].red) - rg(L['red-green'].green))} vs ${Math.abs(rg(L.normal.red) - rg(L.normal.green))}`);
  const bg_ = (c) => c[2] - c[1];
  check('sight: blue-yellow simulation pulls blue and green together', Math.abs(bg_(L['blue-yellow'].blue) - bg_(L['blue-yellow'].green)) < 0.35 * Math.abs(bg_(L.normal.blue) - bg_(L.normal.green)), `${Math.abs(bg_(L['blue-yellow'].blue) - bg_(L['blue-yellow'].green))} vs ${Math.abs(bg_(L.normal.blue) - bg_(L.normal.green))}`);
  check('sight: the simulations leave the blue block alone in red-green and the red block recognisably red-ish in blue-yellow', L['red-green'].blue[2] > 150 && L['blue-yellow'].red[0] > 150);
  // the sight pass must not disturb the other checks on the same page
  const mainRG = results.pages.find((p) => pathOf(p.url) === '/reading-golden.html');
  const sightRG = sr.pages.find((p) => pathOf(p.url) === '/reading-golden.html');
  // target size and contrast over pictures only run on photographed pages, so they are left out of this comparison
  const SIGHT_ONLY = new Set(['target-size-small', 'contrast-over-image']);
  const idsOf = (p) => [...p.custom.filter((f) => !SIGHT_ONLY.has(f.id)).map((f) => 'c:' + f.id), ...p.axe.violations.map((v) => 'a:' + v.id)].sort().join();
  check('sight: photographing a page does not change what the other checks find on it', idsOf(mainRG) === idsOf(sightRG), `${idsOf(mainRG)} vs ${idsOf(sightRG)}`);
  check('sight: the transcript is still captured on photographed pages', JSON.stringify(sightRG.reading.lines) === JSON.stringify(expected.readingGolden.lines));

  // the report
  const rep = await fs.readFile(path.join(outSight, 'report.html'), 'utf8');
  check('report: has the "looks and sounds" section, the screen reader part and the pictures part',
    /How your site looks and sounds to different people/.test(rep) && /What a screen reader would announce/.test(rep) && /How the page looks to different people/.test(rep));
  check('report: says the transcript and pictures are approximations, not real assistive technology', /approximations/.test(rep) && /simulations/.test(rep) && /Real screen readers/.test(rep));
  check('report: shows the (no name) button from the known page in the transcript', /button, \(no name\)/.test(rep));
  check('report: every picture has alt text that names the mode', (rep.match(/<figure><figcaption><strong>(?!The order the Tab)/g) || []).length === 40 && /alt="The top of the page titled Colours, in shades of grey/.test(rep) && !/<img(?![^>]*alt=)/.test(rep));
  check('report: no em dashes and no accessibility claims', !rep.includes('\u2014') && !/\b(is|are) (fully |now )?(accessible|compliant|conformant)\b/i.test(rep.replace(/does not show that the site is accessible or that it meets any standard/g, '').replace(/Whether PDFs and other documents are accessible/g, '')));
  await dp.goto(pathToFileURL(path.join(outSight, 'report.html')).href);
  const axs = await new AxeBuilder({ page: dp }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  check('report with pictures and transcripts: no axe violations', axs.violations.length === 0, axs.violations.map((v) => v.id + ' x' + v.nodes.length).join(', '));
  await dp.setViewportSize({ width: 320, height: 640 });
  check('report with pictures and transcripts: no sideways scrolling at 320px', await dp.evaluate(() => document.documentElement.scrollWidth <= 322));
  await bz.close();
  // the report can be rebuilt from disk (as the app does after a human-testing session) and keeps the pictures
  await rebuildReport(outSight);
  const rep2 = await fs.readFile(path.join(outSight, 'report.html'), 'utf8');
  check('report: rebuilding it from the saved files keeps the pictures of the first three pages', (rep2.match(/<figure><figcaption><strong>(?!The order the Tab)/g) || []).length === 24);
  // an audit without sight still renders the reading section and not the pictures part
  const plain = await fs.readFile(path.join(outCrawl, 'report.html'), 'utf8');
  check('report: without sight there is a screen reader part and no pictures part', /What a screen reader would announce/.test(plain) && !/How the page looks to different people/.test(plain));
}

// sight checks: every bad case is found and every good case is left alone
{
  const sr = await readJson(outSight);
  const mainOn = (u, id) => { const p = results.pages.find((x) => pathOf(x.url) === u); return p ? p.custom.filter((f) => f.id === id) : []; };
  const sightOn = (u, id) => { const p = sr.pages.find((x) => pathOf(x.url) === u); return p ? p.custom.filter((f) => f.id === id) : []; };
  const sels = (fs_) => fs_.flatMap((f) => f.elements.map((e) => e.selector));
  const noteOf = (fs_, sel) => (fs_.flatMap((f) => f.elements).find((e) => e.selector === sel) || {}).note || '';

  // contrast over pictures and gradients
  const cp = sr.pages.find((p) => pathOf(p.url) === '/contrast-image.html');
  const ci = sightOn('/contrast-image.html', 'contrast-over-image');
  check('contrast-over-image: flags pale text on a pale gradient and white text that crosses into white', ci.length === 1 && sels(ci).includes('#bad') && sels(ci).includes('#bad2'), sels(ci).join(','));
  check('contrast-over-image: leaves alone white on a dark gradient and white on a black picture', !sels(ci).includes('#good') && !sels(ci).includes('#goodimg'));
  const ratioOf = (sel) => parseFloat((/: ([\d.]+) to 1 in the hardest/.exec(noteOf(ci, sel)) || [])[1]);
  check('contrast-over-image: the measured ratios land on the right side of 4.5 to 1', ratioOf('#bad') < 2 && ratioOf('#bad2') < 4.5, `${ratioOf('#bad')}, ${ratioOf('#bad2')}`);
  check('contrast-over-image: counts what was decided', cp.meta.contrast && cp.meta.contrast.checked === 4 && cp.meta.contrast.passed === 2 && cp.meta.contrast.failed === 2, JSON.stringify(cp.meta.contrast));
  check('contrast-over-image: the decided boxes come off the "needs a person" list', !cp.axe.needsReview.some((n) => n.id === 'color-contrast'), JSON.stringify(cp.axe.needsReview));
  check('contrast-over-image: only runs on photographed pages', !results.pages.some((p) => p.custom.some((f) => f.id === 'contrast-over-image')));

  // alt text
  const alt = mainOn('/alt.html', 'poor-alt-text');
  const altSel = sels(alt);
  check('poor-alt-text: flags a file name, a generic word, "photo of", too long and a repeat of the link (5 examples listed, count says 5)', ['#file', '#generic', '#prefix', '#long', '#linkdup'].every((s) => altSel.includes(s)) && alt[0].count === 5, `${altSel.join(',')} count ${alt[0] && alt[0].count}`);
  check('poor-alt-text: leaves alone a real description, a decorative empty alt and a logo with its name', !['#good', '#decor', '#logo'].some((s) => altSel.includes(s)), altSel.join(','));
  const altF = mainOn('/alt-file.html', 'poor-alt-text');
  check('poor-alt-text: flags alt text that is just the picture file name, and not a real description of the same picture', sels(altF).includes('#samefile') && !sels(altF).includes('#different') && altF[0].count === 1, sels(altF).join(','));
  check('poor-alt-text: says why', /file name/.test(noteOf(alt, '#file')) && /generic word/.test(noteOf(alt, '#generic')) && /read twice/.test(noteOf(alt, '#linkdup')));
  check('poor-alt-text: not reported on other fixture pages', results.pages.filter((p) => !['/alt.html', '/alt-file.html'].includes(pathOf(p.url)) && p.custom.some((f) => f.id === 'poor-alt-text')).length === 0);

  // form box edges
  const inp = mainOn('/inputs.html', 'input-boundary-contrast');
  const inSel = sels(inp);
  check('input-boundary-contrast: flags no edge, a faint edge and a faint fill', ['#a', '#b', '#c'].every((s) => inSel.includes(s)), inSel.join(','));
  check('input-boundary-contrast: leaves alone native, strong border, dark fill, shadow edge and underline-only boxes', !['#d', '#e', '#f', '#g', '#h'].some((s) => inSel.includes(s)), inSel.join(','));
  check('input-boundary-contrast: not reported on other fixture pages', results.pages.filter((p) => pathOf(p.url) !== '/inputs.html' && p.custom.some((f) => f.id === 'input-boundary-contrast')).length === 0);

  // tap targets
  const tg = sightOn('/target.html', 'target-size-small');
  const tgSel = sels(tg);
  check('target-size-small: flags two tiny buttons that touch', tgSel.includes('#tiny1') && tgSel.includes('#tiny2'), tgSel.join(','));
  check('target-size-small: leaves alone a small button with space around it, an inline link and a big button', !['#lonely', '#inline', '#big'].some((s) => tgSel.includes(s)), tgSel.join(','));
  check('target-size-small: only runs on photographed pages', !results.pages.some((p) => p.custom.some((f) => f.id === 'target-size-small')));

  // labels and wording
  check('new sight checks are heuristics with plain wording',
    ['contrast-over-image', 'poor-alt-text', 'input-boundary-contrast', 'target-size-small'].every((k) => methodFor('custom', k, false) === 'heuristic' && PLAIN['custom:' + k] && PLAIN['custom:' + k].fix));
  check('sight checks add no more than 0.5 seconds to an ordinary page', results.pages.every((p) => p.timing.sightChecks < 500), results.pages.map((p) => p.timing.sightChecks).join(','));
}

// text inside pictures (OCR)
{
  const sr = await readJson(outSight);
  const on = (id) => { const p = sr.pages.find((x) => pathOf(x.url) === '/ocr.html'); return p ? p.custom.filter((f) => f.id === id) : []; };
  const sels = (fs_) => fs_.flatMap((f) => f.elements.map((e) => e.selector));
  const miss = on('text-in-image-not-in-alt');
  check('ocr: flags words in a picture that the alt text leaves out (alt "banner", alt empty, alt "logo" on a name logo)', ['#bad', '#decor', '#logo-bad'].every((s) => sels(miss).includes(s)) && miss[0].count === 3, `${sels(miss)} count ${miss[0] && miss[0].count}`);
  check('ocr: leaves alone a picture whose alt text carries the words, a picture with no text, and a logo named by its alt', !['#good', '#photo', '#logo'].some((s) => sels(miss).includes(s)), sels(miss).join(','));
  const notes = miss.flatMap((f) => f.elements.map((e) => e.note)).join(' | ');
  check('ocr: says what the picture seems to say and what the alt text is', /Opening hours 9 to 5 Monday to Friday/.test(notes) && /alt text is "banner"/.test(notes) && /empty/.test(notes), notes);
  const ofText = on('images-of-text');
  check('ocr: pictures with several words are an advisory (a person decides), and a short logo is not', ofText.length === 1 && ofText[0].advisory === true && ofText[0].count === 3 && !sels(ofText).includes('#logo'), `${sels(ofText)} ${ofText[0] && ofText[0].count}`);
  check('ocr: only runs on photographed pages', !results.pages.some((p) => p.custom.some((f) => ['text-in-image-not-in-alt', 'images-of-text'].includes(f.id))));
  check('ocr: the same picture is read once (6 pictures on the page, 3 different ones read)', sr.crawl.senses.ocr === 'on' && sr.crawl.senses.picturesRead === 3, JSON.stringify(sr.crawl.senses));
  check('ocr: the run records that picture reading was off when sight was off', results.crawl.senses.ocr === 'off' && results.crawl.senses.sight === 0);
  const op = sr.pages.find((x) => pathOf(x.url) === '/ocr.html');
  check('ocr: the page record says what was read, and it was timed', op.meta.ocr.read === 3 && op.meta.ocr.cached === 3 && typeof op.timing.ocr === 'number' && op.timing.ocr < 20000, JSON.stringify(op.meta.ocr) + ' ' + op.timing.ocr);
  let stray = false; try { await fs.access(path.join(process.cwd(), 'eng.traineddata')); stray = true; } catch { /* good: nothing was written */ }
  check('ocr: no language file is left in the folder the program was started from', !stray);
  // pure helpers
  const W = (t, c = 96) => ({ text: t, confidence: c });
  check('ocr: low-confidence junk, symbols and tokens with no letters are dropped', JSON.stringify(readableTokens([W('Opening'), W('®', 23), W('xq', 40), W('9'), W('hours')])) === JSON.stringify(['opening', 'hours']));
  check('ocr: alt text coverage is the share of longer picture words the alt text contains',
    altCoverage(['opening', 'hours', 'monday', 'friday'], 'banner') === 0 && altCoverage(['opening', 'hours', 'monday', 'friday'], 'Opening hours: 9 to 5, Monday to Friday') === 1
    && altCoverage(['opening', 'hours', 'monday', 'friday'], 'Opening hours') === 0.5 && altCoverage(['to', '5'], '') === 1);
  check('ocr: the thresholds count words of 3 or more letters (significant) and 2 or more (wordish)', significant(['to', 'law', 'centre']) === 2 && wordish(['9', 'to', 'law']) === 2);
  // a broken or incomplete install must become a plain "not available", never a crash or a hang
  const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-nocore-'));
  let failedFast = ''; const tf = Date.now();
  try { await createOcr({ coreDir: empty }); } catch (e) { failedFast = e.message; }
  check('ocr: with core files missing, start-up fails at once with a clear reason (no crash, no hang)', /files are missing: tesseract-core/.test(failedFast) && Date.now() - tf < 2000, failedFast);
  check('ocr: with every file present the check passes', (() => { try { preflight(); return true; } catch { return false; } })());
  await fs.rm(empty, { recursive: true, force: true });
  // the engine carries on, and says so, when picture reading cannot start
  {
    const server2 = http.createServer(server.listeners('request')[0]);       // the eval server above is closed by now: same handler, new port
    await new Promise((res) => server2.listen(0, res));
    const base2 = `http://localhost:${server2.address().port}`;
    const res = await runAudit({ urls: [`${base2}/ocr.html`], delay: 0, senses: { reading: true, sight: 1 }, _ocrCoreDir: path.join(os.tmpdir(), 'a11y-no-such-dir') }, () => {});
    check('ocr: the engine finishes the audit and records that picture reading was unavailable', res.pages.length === 1 && res.crawl.senses.ocr === 'unavailable', JSON.stringify(res.crawl.senses));
    check('ocr: the other senses still ran on that page', res.pages[0].reading.lines.length > 0 && !!res.pages[0]._renders && res.pages[0]._renders.length === 8);
    server2.close();
  }
  // the budget: at most 2 pictures per page and 3 per run, and an already-read picture costs nothing
  let bz2;
  for (const a of [{ channel: 'chrome' }, {}]) { try { bz2 = await chromium.launch({ args: ['--no-sandbox'], ...a }); break; } catch { /* try next */ } }
  const bp = await (await bz2.newContext()).newPage();
  const svg = (n) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="#${n}${n}${n}"/></svg>`)}`;
  await bp.setContent(`<html lang="en"><body>${[1, 2, 3, 4].map((n) => `<p><img id="i${n}" src="${svg(String(n))}" width="300" height="80" alt="x"></p>`).join('')}<p><img id="again" src="${svg('1')}" width="300" height="80" alt="x"></p></body></html>`);
  let calls = 0;
  const fake = { recognise: async () => { calls++; return { text: 'Some words that appear here today', words: ['Some', 'words', 'that', 'appear', 'here', 'today'].map((t) => ({ text: t, confidence: 90 })) }; }, budget: { left: 3 }, cache: new Map() };
  const a = await ocrImages(bp, { site: 'x', ocr: fake, maxPerPage: 2 });
  check('ocr budget: no more than the per-page limit is read on one page', calls === 2 && a.meta.read === 2, `calls ${calls}`);
  const b = await ocrImages(bp, { site: 'x', ocr: fake, maxPerPage: 5 });
  check('ocr budget: the run limit and the cache are respected on the next page (1 left, repeats free)', fake.budget.left === 0 && calls === 3 && b.meta.cached >= 2, `calls ${calls} left ${fake.budget.left} cached ${b.meta.cached}`);
  check('ocr budget: when the budget is spent nothing more is read', (await ocrImages(bp, { site: 'x', ocr: { ...fake, cache: new Map() }, maxPerPage: 5 })).meta.read === 0 && calls === 3);
  await bz2.close();
}

// unreachable sites: an owner's first mistake is often a typo or a site that is down. The audit must finish, quickly, and say why.
{
  const dead = http.createServer(); await new Promise((res) => dead.listen(0, res)); const deadPort = dead.address().port; dead.close();
  for (const [label, target, reason] of [['connection refused', `http://localhost:${deadPort}/`, /ERR_CONNECTION_REFUSED/], ['an address that does not exist', 'http://no-such-site-a11y-check.invalid/', /ERR_NAME_NOT_RESOLVED/]]) {
    const t0 = Date.now();
    const res = await runAudit({ target, delay: 0, maxPages: 3 }, () => {});
    check(`unreachable: ${label} finishes in under 45 seconds (it used to hang for ever)`, Date.now() - t0 < 45000, `${Date.now() - t0} ms`);
    check(`unreachable: ${label} gives no pages, one recorded failure and the reason`, res.pages.length === 0 && res.crawl.failures.length === 1 && reason.test(res.crawl.failures[0].error), JSON.stringify(res.crawl.failures));
  }
}

// notices and docs for the hearing features
{
  const notices = await fs.readFile(path.join(here, '..', 'THIRD-PARTY-NOTICES.txt'), 'utf8');
  check('third-party notices name Whisper, ONNX Runtime, Transformers.js and Tesseract with their licences, and have no em dashes', /Whisper/.test(notices) && /ONNX Runtime/.test(notices) && /Transformers\.js/.test(notices) && /Tesseract/.test(notices) && /MIT/.test(notices) && /Apache/.test(notices) && !notices.includes('\u2014'));
  const guide2 = await fs.readFile(path.join(here, '..', 'docs', 'for-website-owners.md'), 'utf8');
  check('owner guide covers listening and flashing honestly (embeds, English, estimates, 15 a second, do not look if sensitive)', /Listening to your recordings/.test(guide2) && /never downloaded or listened to/.test(guide2) && /English only/.test(guide2) && /estimate/.test(guide2) && /15 times a second/.test(guide2) && /sensitive to flashing/.test(guide2) && !guide2.includes('\u2014'));
  const pkg = JSON.parse(await fs.readFile(path.join(here, '..', 'package.json'), 'utf8'));
  check('the installer bundles only the default speech model, the notices, and leaves out other platforms and the web runtime', pkg.build.files.includes('models/files/Xenova/whisper-tiny.en/**') && pkg.build.files.includes('!models/files/Xenova/whisper-base.en/**') && pkg.build.files.includes('THIRD-PARTY-NOTICES.txt') && pkg.build.files.includes('!node_modules/onnxruntime-web/**') && pkg.build.files.includes('!node_modules/onnxruntime-node/bin/napi-v6/darwin/**'));
}

// owner guide
{
  const guide = await fs.readFile(path.join(here, '..', 'docs', 'for-website-owners.md'), 'utf8');
  check('owner guide has no em dashes and keeps its "cannot tell you" section', !guide.includes('\u2014') && /## What this cannot tell you/.test(guide));
  check('owner guide tells people about the Windows warning and does not promise a legal result', /More info/.test(guide) && /Run anyway/.test(guide) && !/\b(guarantee|certif(y|ied)|legally compliant)\b/i.test(guide));
}

// human-testing session
{
  const ses = generateSession(results, { now: new Date('2026-12-05T10:00:00Z') });
  const groups = new Set(ses.steps.map((s) => s.group));
  check('session has the core groups', ['keyboard', 'screen-reader', 'low-vision', 'lived-experience'].every((g) => groups.has(g)), [...groups].join(','));
  check('session is built from this site: a donate journey, a PDF step, a captions step and a form step',
    ses.steps.some((s) => s.group === 'journey' && /donate/i.test(s.title)) && ses.steps.some((s) => s.group === 'documents')
    && ses.steps.some((s) => s.group === 'media') && ses.steps.some((s) => s.group === 'forms'), [...groups].join(','));
  check('session step ids are unique and every step has a title and instructions',
    new Set(ses.steps.map((s) => s.id)).size === ses.steps.length && ses.steps.every((s) => s.title && s.instructions.length > 0 && s.instructions.every((t) => typeof t === 'string' && t.length > 10)));
  const sesText = JSON.stringify(ses);
  check('session wording has no em dashes and makes no accessibility claims',
    !sesText.includes('—') && !/\b(is|are) (now )?(accessible|compliant|conformant)\b/i.test(sesText));
  check('every step that involves a form warns against sending real data to the live site',
    ses.steps.filter((s) => s.group === 'forms' || s.group === 'journey').every((s) => s.instructions.some((t) => /Do not send a real enquiry/.test(t))));
  const withSenses = generateSession({ ...results, pages: results.pages.map((p, i) => (i === 0 ? { ...p, sight: { modes: [] } } : p)) }, { now: new Date('2026-12-05T10:00:00Z') });
  check('session: a "compare what this app reads aloud" step exists when transcripts were captured', ses.steps.some((s) => /reads aloud with a real screen reader/.test(s.title)) && ses.steps.find((s) => /reads aloud with a real screen reader/.test(s.title)).instructions.some((t) => /Hear a page read aloud/.test(t)));
  check('session: a "grey and colour blind pictures" step exists only when the visual pass ran', !ses.steps.some((s) => /colour blind pictures/.test(s.title)) && withSenses.steps.some((s) => /colour blind pictures/.test(s.title)));
  const noReading = generateSession({ ...results, pages: results.pages.map((p) => ({ ...p, reading: undefined })) });
  check('session: no "hear it" step when there are no transcripts', !noReading.steps.some((s) => /reads aloud with a real screen reader/.test(s.title)));
  check('session: the new steps are in plain words with no em dashes or accessibility claims', !JSON.stringify(withSenses).includes('\u2014') && !/\b(is|are) (now )?(accessible|compliant|conformant)\b/i.test(JSON.stringify(withSenses)));
  check('session names Narrator and NVDA first (Windows first)', ses.steps.some((s) => /Narrator/.test(s.instructions.join(' '))) && ses.steps.some((s) => /NVDA/.test(s.instructions.join(' '))));
  check('every page a step points at was actually scanned', ses.steps.every((s) => !s.page || results.pages.some((p) => p.url === s.page)));
  // recorder
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-session-'));
  const file = path.join(dir, 'session.json');
  check('no saved session yet gives null', (await loadSession(file)) === null);
  let s2 = setStep(ses, ses.steps[0].id, { result: 'worked', notes: 'All fine' });
  s2 = setStep(s2, ses.steps[1].id, { result: 'did-not-work', notes: 'Pictures had no description' });
  await saveSession(file, s2);
  const back = await loadSession(file);
  check('session round-trips through the file with no temporary file left', JSON.stringify(back) === JSON.stringify(s2) && !(await fs.readdir(dir)).some((f) => f.endsWith('.tmp')));
  check('progress counts done and failed', JSON.stringify(progress(back)) === JSON.stringify({ total: ses.steps.length, done: 2, failed: 1, complete: false }));
  let bad = 0;
  try { setStep(ses, 'nope', { result: 'worked' }); } catch { bad++; }
  try { setStep(ses, ses.steps[0].id, { result: 'maybe' }); } catch { bad++; }
  check('recorder rejects an unknown step and an unknown result', bad === 2);
  check('setStep does not change the original', ses.steps[0].result === null);
  await fs.writeFile(path.join(dir, 'x.exe'), 'MZ');
  await fs.writeFile(path.join(dir, 'ok.png'), Buffer.from([137, 80, 78, 71]));
  let rejected = false;
  try { await attachPhoto(dir, ses.steps[0].id, path.join(dir, 'x.exe')); } catch { rejected = true; }
  const rel = await attachPhoto(dir, ses.steps[0].id, path.join(dir, 'ok.png'));
  check('photo attach refuses non-pictures and copies pictures into the session folder', rejected && /^photos\/.+\.png$/.test(rel) && !!(await fs.stat(path.join(dir, rel))));
  // merged into the report
  const plainHtml = await fs.readFile(path.join(outCrawl, 'report.html'), 'utf8');
  check('report without a session never mentions human testing results', !/Confirmed by a person/.test(plainHtml));
  const mergedHtml = renderHtmlReport({ results: { ...results, issues: results.issues.map((i) => ({ ...i, pages: new Set(i.pages) })), thirdPartyIssues: results.thirdPartyIssues.map((i) => ({ ...i, pages: new Set(i.pages) })) }, session: s2 });
  check('report with a session has a "Confirmed by a person" section with the counts and the notes',
    /Confirmed by a person/.test(mergedHtml) && new RegExp(`2 of ${ses.steps.length} were completed`).test(mergedHtml) && /Pictures had no description/.test(mergedHtml));
  await fs.writeFile(path.join(outCrawl, 'report-with-session.html'), mergedHtml);
  await fs.rm(dir, { recursive: true, force: true });
}

// plain-English layer
{
  const wp = results.pages.find((p) => pathOf(p.url) === '/wp.html');
  check('platform detection recognises WordPress on the fixture page', !!wp && wp.meta.cms === 'wordpress');
  check('results record the most common platform', results.cms === 'wordpress');
  check('platform detection: wix, squarespace, shopify, none',
    cmsFromSignals({ urls: ['https://static.wixstatic.com/a.png'] }) === 'wix'
    && cmsFromSignals({ generator: 'Squarespace 7.1' }) === 'squarespace'
    && cmsFromSignals({ urls: ['https://cdn.shopify.com/s/x.js'] }) === 'shopify'
    && cmsFromSignals({ urls: ['/a.js'] }) === null);
  const tt = topThree(results.issues);
  check('top three returns at most 3, none advisory', tt.length > 0 && tt.length <= 3 && tt.every((t) => t.severity !== 'Advisory'));
  const urgent = (k) => ['custom:flashing-content', 'custom:keyboard-trap'].includes(k);
  check('top three: flashing and keyboard traps lead, then everything else by score', tt.every((t, i) => i === 0 || urgent(tt[i - 1].key) > urgent(t.key) || (urgent(tt[i - 1].key) === urgent(t.key) && tt[i - 1].score >= t.score)));
  // one shared cause on every page must not beat a Critical problem just because it has more elements
  const fake = (key, severity, share, method = 'rule') => ({ key, severity, pageShare: share, method, scope: 'page', pages: new Set(['a']), title: key });
  const order = topThree([fake('custom:x', 'High', 1, 'heuristic'), fake('axe:image-alt', 'Critical', 0.5), fake('axe:region', 'Medium', 1)]);
  check('a Critical problem on half the pages outranks a heuristic High and a minor site-wide one', order[0].key === 'axe:image-alt', order.map((o) => o.key + ':' + o.score).join(', '));
  check('unknown rules still get a title and a safe fix', plainFor('axe:made-up', 'Made up').title === 'Made up' && plainFor('axe:made-up').known === false);
  const words = Object.values(PLAIN).flatMap((p) => [p.title, p.what, p.fix, ...Object.values(p.cms || {})]).join(' ');
  check('plain-English text has no em dashes and never claims accessibility', !words.includes('—') && !/\b(is|are) (now )?(accessible|compliant|conformant)\b/i.test(words));
  // every rule id seen in the real audits has plain wording (skipped if that folder is absent)
  try {
    const real = JSON.parse(await fs.readFile(path.join(here, '..', 'dlc-audit-3', 'results.json'), 'utf8'));
    const keys = [...real.issues, ...real.thirdPartyIssues].map((i) => i.key);
    const missing = keys.filter((k) => !PLAIN[k]);
    check('every rule id in the real-site audit has plain wording', missing.length === 0, missing.join(', '));
  } catch { /* audit folder not present */ }
  // compare runs
  const same = compareRuns(results, results);
  check('comparing a run with itself finds nothing fixed or new', same.fixed === 0 && same.new === 0 && same.remaining > 0);
  const edited = JSON.parse(JSON.stringify(results));
  const target0 = edited.pages.find((p) => p.custom.some((f) => f.id === 'generic-link-text'));
  target0.custom = target0.custom.filter((f) => f.id !== 'generic-link-text');
  edited.pages[0].custom.push({ id: 'brand-new', count: 1, elements: [] });
  edited.pages.pop();
  const cmp = compareRuns(results, edited);
  check('compare: a removed finding is "fixed", an added one is "new", a dropped page is not counted as fixed',
    cmp.fixed === 1 && cmp.new === 1 && cmp.pagesOnlyBefore === 1 && cmp.pagesCompared === results.pages.length - 1, JSON.stringify(cmp));
}

// HTML report
{
  const html = await fs.readFile(path.join(outCrawl, 'report.html'), 'utf8');
  check('report.html exists and is one self-contained file', html.startsWith('<!doctype html>') && !/<link[^>]+stylesheet/i.test(html) && !/<script/i.test(html));
  check('report.html has the top-three section, the developer part and "What this cannot tell you"',
    /The \d things? that matter most|The 3 things that matter most/.test(html) && /Technical details for your developer/.test(html) && /What this cannot tell you/.test(html));
  check('report.html never says the site is accessible or compliant',
    !/\b(is|are) (fully |now )?(accessible|compliant|conformant)\b/i.test(html.replace(/does not show that the site is accessible or that it meets any standard/g, '').replace(/Whether PDFs and other documents are accessible/g, '')));
  check('report.html has no em dashes', !html.includes('—'));
  check('report.html embeds screenshots', /data:image\/jpeg;base64,/.test(html));
  check('screenshot files were written and results.json holds only their names',
    results.pages.every((p) => p.screenshot && /^screenshots\/\d{3}\.jpg$/.test(p.screenshot)) && !JSON.stringify(results).includes('"_shot"'));
  await fs.access(path.join(outCrawl, results.pages[0].screenshot));
  // the report must meet the standard it checks
  let b;
  for (const a of [{ channel: 'chrome' }, {}]) { try { b = await chromium.launch({ args: ['--no-sandbox'], ...a }); break; } catch { /* try next */ } }
  const pg = await (await b.newContext()).newPage();
  await pg.goto(pathToFileURL(path.join(outCrawl, 'report.html')).href);
  const ax = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  check('report.html has no axe violations', ax.violations.length === 0, ax.violations.map((v) => v.id + ' x' + v.nodes.length).join(', '));
  await pg.setViewportSize({ width: 320, height: 640 });
  check('report.html does not scroll sideways at 320px', await pg.evaluate(() => document.documentElement.scrollWidth <= 322));
  await pg.setViewportSize({ width: 1280, height: 800 });
  await pg.goto(pathToFileURL(path.join(outCrawl, 'report-with-session.html')).href);
  const ax2 = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  check('report with a session has no axe violations', ax2.violations.length === 0, ax2.violations.map((v) => v.id + ' x' + v.nodes.length).join(', '));
  await b.close();
}

// results v2
check('results declare schema 5 and record that AI was off', results.schema === 5 && results.crawl.ai.state === 'off');
check('results record the tool version, so feedback can be matched to a build', results.toolVersion === JSON.parse(await fs.readFile(path.join(here, '..', 'package.json'), 'utf8')).version);
const allFindings = results.pages.flatMap((p) => [...p.custom, ...p.thirdParty, ...p.axe.violations]);
check('every finding has method and confidence', allFindings.every((f) => f.method && f.confidence));
check('every element has a fingerprint', allFindings.every((f) => (f.elements || []).every((e) => /^[0-9a-f]{12}$/.test(e.fingerprint))));
check('every issue has a scope', results.issues.every((i) => ['site-wide', 'repeated', 'page'].includes(i.scope)));
check('scope rules: most pages is site-wide, a few is repeated, one is page',
  scopeFor(30, 30) === 'site-wide' && scopeFor(4, 30) === 'repeated' && scopeFor(1, 30) === 'page' && scopeFor(3, 3) === 'repeated');
check('focus check is labelled a heuristic, axe a rule, advisory needs a person',
  methodFor('custom', 'no-focus-indicator', false) === 'heuristic' && methodFor('axe', 'image-alt', false) === 'rule'
  && methodFor('custom', 'pdf-links', true) === 'needs-person' && confidenceFor('needs-person') === 'low');
check('report explains how each issue was found', /How it was found:/.test(report));

// engine contract: the app and a hosted service rely on these
{
  let threw = false;
  try { await runAudit({ target: 'not a web address' }); } catch { threw = true; }
  check('engine rejects an invalid address instead of exiting the process', threw);
  const ac = new AbortController(); ac.abort();
  const res = await runAudit({ target: 'http://127.0.0.1:9/', delay: 0, signal: ac.signal });
  check('engine honours a cancel signal and returns what it has', res.cancelled === true && res.pages.length === 0);
}

console.log(`Eval (crawl, evidence, third-party, reading level): ${total - fails} of ${total} checks passed.`);
process.exit(missed || fails ? 1 : 0);
