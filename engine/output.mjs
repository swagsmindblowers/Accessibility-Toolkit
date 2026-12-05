// Writes the files an owner or developer opens: results.json and report.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import { renderReport } from '../scanners/report.mjs';
import { renderHtmlReport } from '../report/html.mjs';

const serial = (x) => x.map((i) => ({ ...i, pages: [...i.pages] }));

// opts: { comparison, session, consent } are optional. comparison and consent are also saved in results.json so the
// report can be rebuilt later (for example after a human-testing session) without running the audit again.
export async function writeResults(outDir, r, opts = {}) {
  await fs.mkdir(outDir, { recursive: true });
  // screenshots are written as files; the record keeps only the file name
  const shots = r.pages.filter((p) => p._shot);
  if (shots.length) await fs.mkdir(path.join(outDir, 'screenshots'), { recursive: true });
  for (const [i, p] of r.pages.entries()) {
    if (!p._shot) continue;
    p.screenshot = `screenshots/${String(i + 1).padStart(3, '0')}.jpg`;
    await fs.writeFile(path.join(outDir, p.screenshot), p._shot);
  }
  const shotUris = new Map(r.pages.filter((p) => p._shot).map((p) => [p.url, 'data:image/jpeg;base64,' + p._shot.toString('base64')]));
  await fs.writeFile(path.join(outDir, 'results.json'), JSON.stringify({
    schema: r.schema, cms: r.cms, target: r.target, started: r.started, cancelled: !!r.cancelled,
    consent: opts.consent || null, comparison: opts.comparison || null, crawl: r.crawl,
    pages: r.pages.map(({ _shot, ...rest }) => rest),
    issues: serial(r.issues), thirdPartyIssues: serial(r.thirdPartyIssues),
  }, null, 2));
  await fs.writeFile(path.join(outDir, 'report.md'), renderReport({
    target: r.target, started: r.started, pages: r.pages, issues: r.issues,
    thirdPartyIssues: r.thirdPartyIssues, crawl: r.crawl,
  }));
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({
    results: { ...r, pages: r.pages.map(({ _shot, ...rest }) => rest) },
    comparison: opts.comparison || null, session: opts.session || null, shots: shotUris,
  }));
}

// Rebuilds report.html from what is already on disk (results.json, screenshots, and an optional session).
export async function rebuildReport(outDir, { session = null } = {}) {
  const r = JSON.parse(await fs.readFile(path.join(outDir, 'results.json'), 'utf8'));
  const shots = new Map();
  for (const p of r.pages) {
    if (!p.screenshot) continue;
    try { shots.set(p.url, 'data:image/jpeg;base64,' + (await fs.readFile(path.join(outDir, p.screenshot))).toString('base64')); } catch { /* picture missing, skip it */ }
  }
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({ results: r, comparison: r.comparison || null, session, shots }));
  return r;
}
