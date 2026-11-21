// Runs the audit against the deliberately broken site and checks the known issues are found.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'broken-site');
const server = http.createServer(async (req, res) => {
  const p = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  try {
    const body = await fs.readFile(path.join(root, p));
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(body);
  } catch { res.writeHead(404); res.end('nope'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const out = path.join(here, '..', 'out-eval');
const code = await new Promise((resolve) => {
  const child = spawn('node', [path.join(here, '..', 'scanners', 'audit.mjs'), url, '--out', out, '--max-pages', '5', '--delay', '0'],
    { stdio: 'inherit', env: process.env });
  child.on('exit', resolve);
});
server.close();
if (code !== 0) process.exit(code);

const results = JSON.parse(await fs.readFile(path.join(out, 'results.json'), 'utf8'));
const expected = JSON.parse(await fs.readFile(path.join(here, 'expected.json'), 'utf8'));
const found = new Set(results.issues.map((i) => i.key));
let missed = 0;
for (const id of expected.mustFindAxe) if (!found.has('axe:' + id)) { console.log('MISSED axe:' + id); missed++; }
for (const id of expected.mustFindCustom) if (!found.has('custom:' + id)) { console.log('MISSED custom:' + id); missed++; }
const total = expected.mustFindAxe.length + expected.mustFindCustom.length;
console.log(`\nEval: found ${total - missed} of ${total} known issues.`);
process.exit(missed ? 1 : 0);
