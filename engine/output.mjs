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
  // pictures with numbered boxes on the problems, and the order the Tab key visits controls
  const annotatedUris = new Map();
  for (const [i, p] of r.pages.entries()) {
    const a = p._annotated;
    if (!a) continue;
    await fs.mkdir(path.join(outDir, 'screenshots'), { recursive: true });
    p.sight = p.sight || { modes: [] };
    const rec = { items: a.items, picture: null, tab: null };
    const nn = String(i + 1).padStart(3, '0');
    if (a.picture) { rec.picture = `screenshots/${nn}-problems.jpg`; await fs.writeFile(path.join(outDir, rec.picture), a.picture); }
    if (a.tab) { rec.tab = { file: `screenshots/${nn}-tab-order.jpg`, count: a.tab.count, names: a.tab.names }; await fs.writeFile(path.join(outDir, rec.tab.file), a.tab.bytes); }
    p.sight.annotated = rec;
    if (annotatedUris.size < 3) annotatedUris.set(p.url, { picture: a.picture ? 'data:image/jpeg;base64,' + a.picture.toString('base64') : null, tab: a.tab ? 'data:image/jpeg;base64,' + a.tab.bytes.toString('base64') : null });
  }
  // pictures of single elements for the one-at-a-time questions
  for (const c of r.checks || []) {
    if (!c._files) continue;
    await fs.mkdir(path.join(outDir, 'checks'), { recursive: true });
    c.files = [];
    for (const f of c._files) {
      const file = `checks/${c.id}-${f.suffix}.jpg`;
      await fs.writeFile(path.join(outDir, file), f.bytes);
      c.files.push({ file, label: f.label });
    }
  }
  const shotUris = new Map(r.pages.filter((p) => p._shot).map((p) => [p.url, 'data:image/jpeg;base64,' + p._shot.toString('base64')]));
  await fs.writeFile(path.join(outDir, 'results.json'), JSON.stringify({
    schema: r.schema, toolVersion: r.toolVersion, cms: r.cms, target: r.target, started: r.started, cancelled: !!r.cancelled,
    consent: opts.consent || null, comparison: opts.comparison || null, history: opts.history || null, crawl: r.crawl,
    pages: r.pages.map(({ _shot, _renders, _drafts, _annotated, ...rest }) => rest),
    issues: serial(r.issues), thirdPartyIssues: serial(r.thirdPartyIssues),
    checks: (r.checks || []).map(({ _files, sig, ...rest }) => rest),
  }, null, 2));
  await fs.writeFile(path.join(outDir, 'issues.csv'), issuesToCsv(r.issues));
  await fs.writeFile(path.join(outDir, 'report.md'), renderReport({
    target: r.target, started: r.started, pages: r.pages, issues: r.issues,
    thirdPartyIssues: r.thirdPartyIssues, crawl: r.crawl,
  }));
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({
    results: { ...r, history: opts.history || null, pages: r.pages.map(({ _shot, _renders, _drafts, _annotated, ...rest }) => rest) },
    comparison: opts.comparison || null, session: opts.session || null, shots: shotUris, renders: renderUris, annotated: annotatedUris,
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
  // pictures for problems a person confirmed (first ten only, to keep the file small)
  const checkPictures = new Map();
  for (const c of (session && session.checks) || []) {
    if (c.answer !== 'no' || checkPictures.size >= 10) continue;
    const list = [];
    for (const f of c.files || []) { try { list.push({ label: f.label, uri: 'data:image/jpeg;base64,' + (await fs.readFile(path.join(outDir, f.file))).toString('base64') }); } catch { /* missing picture, skip */ } }
    if (list.length) checkPictures.set(c.id, list);
  }
  const annotated = new Map();
  for (const p of r.pages) {
    const a = p.sight && p.sight.annotated;
    if (!a || annotated.size >= 3) continue;
    const rd = async (f) => { try { return 'data:image/jpeg;base64,' + (await fs.readFile(path.join(outDir, f))).toString('base64'); } catch { return null; } };
    annotated.set(p.url, { picture: a.picture ? await rd(a.picture) : null, tab: a.tab ? await rd(a.tab.file) : null });
  }
  await fs.writeFile(path.join(outDir, 'report.html'), renderHtmlReport({ results: r, comparison: r.comparison || null, session, shots, renders, annotated, checkPictures }));
  return r;
}
