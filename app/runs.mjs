// Where results are kept, and how earlier runs are found. Folder names are safe on Windows, Mac and Linux.
import fs from 'node:fs/promises';
import path from 'node:path';

export const safeName = (s) => String(s)
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-. ]+$/g, '').slice(0, 80) || 'site';

export function runFolderName(host, date = new Date()) {
  const d = date.toISOString();
  return `${safeName(host)}-${d.slice(0, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}`;
}

// A folder is only ever used if it is inside the results folder. Stops a bad path escaping it.
export function inside(root, dir) {
  const r = path.resolve(root);
  const d = path.resolve(dir);
  return d === r || d.startsWith(r + path.sep);
}

const readJson = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };

export async function listRuns(root) {
  let names = [];
  try { names = await fs.readdir(root); } catch { return []; }
  const runs = [];
  for (const name of names) {
    const dir = path.join(root, name);
    const r = await readJson(path.join(dir, 'results.json'));
    if (!r) continue;
    let host = ''; try { host = new URL(r.target).host; } catch { /* keep blank */ }
    runs.push({ dir, name, host, started: r.started, pages: r.pages.length, issues: r.issues.length, cancelled: !!r.cancelled });
  }
  return runs.sort((a, b) => (a.started < b.started ? 1 : -1));
}

// The most recent earlier complete run for the same site, or null.
export async function previousRun(root, host, excludeDir) {
  for (const run of await listRuns(root)) {
    if (run.host !== host || run.cancelled) continue;
    if (excludeDir && path.resolve(run.dir) === path.resolve(excludeDir)) continue;
    return readJson(path.join(run.dir, 'results.json'));
  }
  return null;
}

// What the results screen needs, from a results.json (or fresh results).
export function summaryFor(results, topThree) {
  const top = topThree(results.issues).map((t) => ({
    key: t.key, title: t.plain.title, what: t.plain.what, fix: t.plain.fix, severity: t.severity, pages: t.pages,
  }));
  return {
    site: (() => { try { return new URL(results.target).host; } catch { return results.target; } })(),
    pages: results.pages.length, issues: results.issues.length, thirdParty: results.thirdPartyIssues.length,
    cancelled: !!results.cancelled, comparison: results.comparison || null, history: Array.isArray(results.history) ? results.history : [], cms: results.cms || null, top,
    checksAsked: (results.checks || []).length,
    hasReading: results.pages.some((p) => p.reading && p.reading.lines && p.reading.lines.length),
    sightPages: results.pages.filter((p) => p.sight).length,
    elapsedSeconds: (results.crawl && results.crawl.elapsedSeconds) ?? null,
    picturesRead: (results.crawl && results.crawl.senses && results.crawl.senses.picturesRead) || 0,
    asr: (results.crawl && results.crawl.senses && results.crawl.senses.asr) || 'off',
    mediaListenedTo: (results.crawl && results.crawl.senses && results.crawl.senses.mediaListenedTo) || 0,
    flashWatched: results.pages.filter((p) => p.hearing && p.hearing.flash && p.hearing.flash.reliable !== false).length,
    flashFound: results.pages.filter((p) => p.hearing && p.hearing.flash && p.hearing.flash.flagged).length,
  };
}

// A short record of past checks of one site: counts only, newest last, at most 8. Built from the previous results.json
// (which carries its own history) so there is no separate file to keep in step. Counts are not scores: a check of
// 10 pages and a check of 150 pages are not comparable, so each entry says how many pages it covered.
export function buildHistory(prev, results, comparison = null, max = 8) {
  const entry = (r, cmp) => ({ date: String(r.started || '').slice(0, 10), pages: (r.pages || []).length, kindsOfProblem: (r.issues || []).length,
    ...(cmp ? { fixed: cmp.fixed, new: cmp.new, remaining: cmp.remaining } : {}) });
  const before = prev ? (Array.isArray(prev.history) && prev.history.length ? prev.history : [entry(prev, null)]) : [];
  return [...before, entry(results, comparison)].slice(-max);
}
