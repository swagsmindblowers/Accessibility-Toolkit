// Stores the owner's AI key encrypted with the operating system (Windows DPAPI through Electron safeStorage).
// If encryption is not available we refuse to save: there is no plain-text fallback.
import fs from 'node:fs/promises';
import path from 'node:path';

export function createKeystore(dir, safeStorage) {
  const file = path.join(dir, 'ai-key.bin');
  const settingsFile = path.join(dir, 'ai-settings.json');
  const available = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; } };
  return {
    available,
    async saveKey(key) {
      if (!available()) return { ok: false, reason: 'This computer cannot protect a saved key, so the app will not save it. You can still enter it for one run.' };
      if (!key || !String(key).trim()) return { ok: false, reason: 'No key was entered.' };
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file, safeStorage.encryptString(String(key).trim()));
      return { ok: true };
    },
    async loadKey() {
      if (!available()) return null;
      try { return safeStorage.decryptString(await fs.readFile(file)); } catch { return null; }
    },
    async hasKey() { try { await fs.access(file); return true; } catch { return false; } },
    async removeKey() { try { await fs.rm(file, { force: true }); } catch { /* already gone */ } return { ok: true }; },
    // non-secret settings only; a key is never accepted here
    async saveSettings(s) {
      const { apiKey, ...rest } = s || {};
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(settingsFile, JSON.stringify(rest, null, 2));
    },
    async loadSettings() { try { return JSON.parse(await fs.readFile(settingsFile, 'utf8')); } catch { return {}; } },
  };
}
