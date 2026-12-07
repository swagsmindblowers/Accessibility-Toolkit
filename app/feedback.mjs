// Feedback from a tester: one small file they can read before they send it.
// It holds the tester's own words, the app version, the Windows version, a short log and a few run numbers.
// It never holds page content, results, site addresses (unless the tester ticks the box) or any key.
export const MOODS = ['worked', 'confused', 'broke'];
export const MAX_TEXT = 4000;
const MAX_LOG = 200;

// Hides anything that looks like an address, an email, a folder path or a long secret-looking string.
export function redact(line, { keepHost = null } = {}) {
  let s = String(line ?? '');
  const host = keepHost ? String(keepHost).toLowerCase() : null;
  s = s.replace(/https?:\/\/[^\s)'"<>]+/gi, (m) => { try { return host && new URL(m).host.toLowerCase() === host ? m : '[address]'; } catch { return '[address]'; } });
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
  s = s.replace(/[A-Za-z]:\\[^\s'"]*/g, '[folder]').replace(/(?:^|\s)\/(?:home|Users|root|tmp)\/[^\s'"]*/g, ' [folder]');
  s = s.replace(/\b(?:sk|key|tok|pk)[-_][A-Za-z0-9_-]{8,}\b/gi, '[secret]').replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[secret]');
  return s.slice(0, 300);
}

// A short in-memory record of what the app did. Oldest lines fall off the end.
export function createLog(max = MAX_LOG) {
  const lines = [];
  return {
    add(kind, message) { lines.push(`${new Date().toISOString().slice(11, 19)} ${kind}: ${String(message ?? '').slice(0, 300)}`); while (lines.length > max) lines.shift(); },
    lines: () => lines.slice(),
    size: () => lines.length,
  };
}

// numbers only: nothing that identifies a page or a finding
export function runNumbers(saved) {
  if (!saved || !saved.crawl) return null;
  const c = saved.crawl, ai = c.ai || {};
  return {
    pages: (saved.pages || []).length, kindsOfProblem: (saved.issues || []).length, seconds: c.elapsedSeconds ?? null,
    sight: c.senses ? c.senses.sight : null, speech: c.senses ? c.senses.asr : null, pictureText: c.senses ? c.senses.ocr : null,
    ai: { state: ai.state || 'off', calls: ai.calls || 0, stoppedBecause: ai.stoppedBecause || null }, toolVersion: saved.toolVersion || null,
  };
}

export function buildFeedback({ version, platform, osRelease, log = [], text = '', mood = '', wasTrying = '', numbers = null, includeHost = false, host = null, now = new Date() }) {
  const keepHost = includeHost && host ? host : null;
  const clip = (t) => String(t ?? '').slice(0, MAX_TEXT);
  return {
    kind: 'website-accessibility-check feedback',
    savedAt: now.toISOString(),
    app: { version, platform, osRelease },
    mood: MOODS.includes(mood) ? mood : null,
    wasTrying: clip(wasTrying),
    whatHappened: clip(text),
    site: keepHost ? { host: keepHost } : null,
    run: numbers,
    log: log.slice(-MAX_LOG).map((l) => redact(l, { keepHost })),
    note: 'This file holds what you typed, the app version and a short log. It holds no page content, no results and no key. You can open it in Notepad to read it before you send it.',
  };
}
