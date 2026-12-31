// Stores the owner's AI keys encrypted with the operating system (Windows DPAPI through Electron safeStorage).
// If encryption is not available we refuse to save: there is no plain-text fallback.
// Each key is saved under an id that names the service AND address it belongs to (see engine/ai/services.mjs keyId),
// so a key can never be used for a different service or address, and a local model never uses one.
import fs from 'node:fs/promises';
import path from 'node:path';

export function createKeystore(dir, safeStorage) {
  const file = path.join(dir, 'ai-keys.bin');
  const legacy = path.join(dir, 'ai-key.bin');       // the first version stored one key with no service attached
  const settingsFile = path.join(dir, 'ai-settings.json');
  const available = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; } };
  const readAll = async () => {
    if (!available()) return {};
    try { const j = JSON.parse(safeStorage.decryptString(await fs.readFile(file))); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
  };
  const writeAll = async (m) => { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(file, safeStorage.encryptString(JSON.stringify(m))); };
  return {
    available,
    async saveKey(id, key) {
      if (!available()) return { ok: false, reason: 'This computer cannot protect a saved key, so the app will not save it. You can still use it until you close the app.' };
      if (!id) return { ok: false, reason: 'No service was chosen.' };
      if (!key || !String(key).trim()) return { ok: false, reason: 'No key was entered.' };
      const m = await readAll(); m[id] = String(key).trim(); await writeAll(m);
      return { ok: true };
    },
    async loadKey(id) { const m = await readAll(); return typeof m[id] === 'string' ? m[id] : null; },
    async hasKey(id) { const m = await readAll(); return typeof m[id] === 'string'; },
    async idsWithKeys() { return Object.keys(await readAll()); },
    async removeKey(id) { const m = await readAll(); delete m[id]; if (Object.keys(m).length && available()) await writeAll(m); else await fs.rm(file, { force: true }).catch(() => {}); return { ok: true }; },
    // An old single key cannot be tied to a service, so it is deleted rather than guessed at. Returns true if one was removed.
    async dropLegacyKey() { try { await fs.access(legacy); await fs.rm(legacy, { force: true }); return true; } catch { return false; } },
    // non-secret settings only; a key is never accepted here
    async saveSettings(s) {
      const { apiKey, ...rest } = s || {};
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(settingsFile, JSON.stringify(rest, null, 2));
    },
    async loadSettings() { try { return JSON.parse(await fs.readFile(settingsFile, 'utf8')); } catch { return {}; } },
  };
}
