// Runs the app test. On Linux with no display it starts a virtual one (xvfb-run); on Windows and Mac it just runs.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'app.mjs');
const needsVirtualDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const [cmd, args] = needsVirtualDisplay ? ['xvfb-run', ['-a', process.execPath, script]] : [process.execPath, [script]];
const r = spawnSync(cmd, args, { stdio: 'inherit' });
if (r.error) { console.error(r.error.code === 'ENOENT' ? 'Install xvfb (for example: apt-get install xvfb) to run the app test on Linux.' : r.error.message); process.exit(2); }
process.exit(r.status ?? 1);
