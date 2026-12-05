// Writes the files an owner or developer opens: results.json and report.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import { renderReport } from '../scanners/report.mjs';

const serial = (x) => x.map((i) => ({ ...i, pages: [...i.pages] }));

export async function writeResults(outDir, r) {
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'results.json'), JSON.stringify({
    schema: r.schema, cms: r.cms, target: r.target, started: r.started, crawl: r.crawl, pages: r.pages,
    issues: serial(r.issues), thirdPartyIssues: serial(r.thirdPartyIssues),
  }, null, 2));
  await fs.writeFile(path.join(outDir, 'report.md'), renderReport({
    target: r.target, started: r.started, pages: r.pages, issues: r.issues,
    thirdPartyIssues: r.thirdPartyIssues, crawl: r.crawl,
  }));
}
