// Saving and loading a human-testing session safely.
import fs from 'node:fs/promises';
import path from 'node:path';

export const RESULTS = ['worked', 'did-not-work', 'could-not-do'];
const PHOTO_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_PHOTO = 10 * 1024 * 1024;

let saves = 0;
export async function saveSession(file, session) {
  // write to a temporary file then rename, so a crash never leaves half a session on disk
  const tmp = `${file}.${process.pid}.${++saves}.tmp`;   // its own name, so two saves can never trip over one temporary file
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(session, null, 2));
  await fs.rename(tmp, file);
}

export async function loadSession(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Returns a new session with one step updated. Throws on an unknown step or result so the app cannot save nonsense.
export function setStep(session, id, { result, notes, photo } = {}) {
  const i = session.steps.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`No such step: ${id}`);
  if (result !== undefined && result !== null && !RESULTS.includes(result)) throw new Error(`Result must be one of ${RESULTS.join(', ')}`);
  const steps = session.steps.map((s, k) => (k !== i ? s : {
    ...s,
    ...(result !== undefined ? { result } : {}),
    ...(notes !== undefined ? { notes: String(notes).slice(0, 2000) } : {}),
    ...(photo !== undefined ? { photo } : {}),
  }));
  return { ...session, steps };
}

export function progress(session) {
  const total = session.steps.length;
  const done = session.steps.filter((s) => s.result).length;
  const failed = session.steps.filter((s) => s.result === 'did-not-work' || s.result === 'could-not-do').length;
  return { total, done, failed, complete: total > 0 && done === total };
}

// Copies a photo into the session folder. Only ordinary picture files, and not huge ones.
export async function attachPhoto(sessionDir, stepId, srcPath) {
  const ext = path.extname(srcPath).toLowerCase();
  if (!PHOTO_EXT.has(ext)) throw new Error('Please choose a picture (png, jpg or webp).');
  const st = await fs.stat(srcPath);
  if (st.size > MAX_PHOTO) throw new Error('That picture is over 10 MB. Please choose a smaller one.');
  const rel = path.join('photos', `${stepId.replace(/[^a-z0-9-]/gi, '_')}${ext}`);
  await fs.mkdir(path.join(sessionDir, 'photos'), { recursive: true });
  await fs.copyFile(srcPath, path.join(sessionDir, rel));
  return rel.split(path.sep).join('/');
}
