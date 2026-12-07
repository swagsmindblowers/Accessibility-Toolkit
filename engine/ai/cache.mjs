// Verdicts are cached by what was asked (model, instructions, text, picture bytes) so re-runs do not pay twice.
// The model name is part of the key, so a model change never reuses an old verdict.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const keyFor = ({ model, kind, system, user, images = [] }) => {
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify([model, kind, system, user]));
  for (const i of images) h.update(i.data || '');
  return h.digest('hex');
};
export function createCache(dir) {
  const mem = new Map();
  return {
    async get(key) {
      if (mem.has(key)) return mem.get(key);
      if (!dir) return undefined;
      try { const v = JSON.parse(await fs.readFile(path.join(dir, key + '.json'), 'utf8')); mem.set(key, v); return v; } catch { return undefined; }
    },
    async set(key, value) {
      mem.set(key, value);
      if (!dir) return;
      try { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, key + '.json'), JSON.stringify(value)); } catch { /* cache is optional */ }
    },
  };
}
