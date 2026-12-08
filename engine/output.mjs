// Writes the files an owner or developer opens: results.json and report.md.
import { issuesToCsv } from '../report/handoff.mjs';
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
  // draft transcripts made by listening to the media. They say, at the top, that a computer made them.
  for (const [i, p] of r.pages.entries()) {
    for (const d of p._drafts || []) {
      await fs.mkdir(path.join(outDir, 'transcripts'), { recursive: true });
      let name = 'media';
      try { name = decodeURIComponent(new URL(d.src).pathname.split('/').pop() || 'media').replace(/\.[a-z0-9]+$/i, ''); } catch { /* keep the default */ }
      const base = `transcripts/${String(i + 1).padStart(3, '0')}-${name.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 40) || 'media'}`;
      await fs.writeFile(path.join(outDir, base + '.vtt'), d.vtt);
      await fs.writeFile(path.join(outDir, base + '.txt'), d.txt);
      const rec = p.hearing && p.hearing.analysed && p.hearing.analysed[d.recIndex];
      if (rec) rec.draft = { vtt: base + '.vtt', txt: base + '.txt' };
    }
  }
  // the visual renders (zoom, forced colours, greyscale and so on) for the pages that were sampled
  const renderUris = new Map();
  for (const [i, p] of r.pages.entries()) {
    if (!p._renders || !p._renders.length) continue;
    await fs.mkdir(path.join(outDir, 'screenshots'), { recursive: true });
    p.sight = { modes: [] };
    for (const m of p._renders) {
      const file = `screenshots/${String(i + 1).padStart(3, '0')}-${m.mode}.jpg`;
      await fs.writeFile(path.join(outDir, file), m.bytes);
      p.sight.modes.push({ mode: m.mode, label: m.label, describe: m.describe, file, width: m.width, height: m.height });
    }
    renderUris.set(p.url, p._renders.map((m) => ({ mode: m.mode, label: m.label, describe: m.describe, uri: 'data:image/jpeg;base64,' + m.bytes.toString('base64') })));
  }
  const shotUris = new Map(r.pages.filter((p) => p._shot).map((p) => [p.url, 'data:image/jpeg;base64,' + p._shot.toString('base64')]));
  await fs.writeFile(path.join(outDir, 'results.json'), JSON.stringify({
    schema: r.schema, toolVersion: r.toolVersion, cms: r.cms, target: r.target, started: r.started, cancelled: !!r.cancelled,
    consent: opts.consent || null, comparison: opts.comparison || null, history: opts.history || null, crawl: r.crawl,
    pages: r.pages.map(({ _shot, _renders, _drafts, ...rest }) => rest),
    issues: serial(r.issues), thirdPartyIssues: serial(r.thirdPartyIssues),
  }, null, 2));
  await fs.writeFile(path.join(outDir, 'issues.csv'), issuesToCsv(r.issues));
  await fs.writeFile(path.join(outDir, 'report.md'), renderReport({
    target: r.target, started: r.started, pages: r.pages, issues: r.issues,
    thirdPartyIssues: r.thirdPartyIssues, crawl: r.crawl,
  }));
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({
    results: { ...r, history: opts.history || null, pages: r.pages.map(({ _shot, _renders, _drafts, ...rest }) => rest) },
    comparison: opts.comparison || null, session: opts.session || null, shots: shotUris, renders: renderUris,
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
  const renders = new Map();
  for (const p of r.pages) {
    if (!p.sight || renders.size >= 3) continue;
    const list = [];
    for (const m of p.sight.modes) {
      try { list.push({ mode: m.mode, label: m.label, describe: m.describe, uri: 'data:image/jpeg;base64,' + (await fs.readFile(path.join(outDir, m.file))).toString('base64') }); } catch { /* missing picture, skip */ }
    }
    if (list.length) renders.set(p.url, list);
  }
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({ results: r, comparison: r.comparison || null, session, shots, renders }));
  return r;
}
