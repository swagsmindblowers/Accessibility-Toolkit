// One small contract for any AI provider, so swapping provider is a settings change.
//   const p = createProvider({ kind, baseUrl, model, apiKey, ... });
//   const r = await p.judge({ system, user, images, schema, maxOutputTokens });
//   r = { ok: true, data, usage:{inputTokens, outputTokens} }  or  { ok: false, reason, message }
// Nothing here throws, and the key is never put in a message, a log line or a result.
import { validate } from './schema.mjs';
import { openAiCompatible } from './openai-compatible.mjs';
import { anthropicAdapter } from './anthropic.mjs';
import { isLoopbackHost, hostOf } from './services.mjs';

export const REASONS = ['no-key', 'bad-key', 'rate-limited', 'server-error', 'timeout', 'malformed', 'too-large', 'refused', 'unreachable', 'not-configured'];

// Plain words for the owner, one per reason.
export const REASON_TEXT = {
  'no-key': 'No key has been saved for this AI provider.',
  'bad-key': 'The provider did not accept the key. It may be wrong, expired or without credit.',
  'rate-limited': 'The provider asked us to slow down and would not answer in time.',
  'server-error': 'The provider had a problem on its side.',
  timeout: 'The provider took too long to answer.',
  malformed: 'The provider answered in a form we could not use, so the answer was thrown away.',
  'too-large': 'The request or the answer was too large.',
  refused: 'The provider declined to judge this one.',
  unreachable: 'We could not reach the provider. Check the address and your internet connection.',
  'not-configured': 'AI checking is not set up.',
};

export const KINDS = ['openai-compatible', 'anthropic', 'custom', 'ollama'];
const DEFAULTS = { timeoutMs: 45000, maxReplyBytes: 200000, maxRetryWaitMs: 5000 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (reason, extra = {}) => ({ ok: false, reason, message: REASON_TEXT[reason] || reason, ...extra });

// Pull the first JSON object out of reply text. Models sometimes wrap it in a code fence or add a sentence.
export function extractJson(text) {
  if (typeof text !== 'string') return undefined;
  const t = text.trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* fall through */ } }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  return undefined;
}

export function createProvider(settings = {}, hooks = {}) {
  const s = { ...DEFAULTS, ...settings };
  // A local model runs on this computer and never gets a key: the key is dropped here, whatever was passed in.
  // It also only ever talks to this computer; any other address is refused.
  const local = s.kind === 'ollama';
  if (local) { s.apiKey = undefined; s.keyOptional = true; }
  const keyOk = !!(s.apiKey && String(s.apiKey).trim()) || s.keyOptional;
  let adapter;
  if (s.kind === 'anthropic') adapter = anthropicAdapter(s, hooks);
  else if (s.kind === 'openai-compatible' || s.kind === 'custom') adapter = openAiCompatible(s, hooks);
  else if (local && isLoopbackHost(hostOf(s.baseUrl))) adapter = openAiCompatible(s, hooks);

  return {
    kind: s.kind, model: s.model,
    async judge(req) {
      try {
        if (!adapter || !s.model) return fail('not-configured');
        if (!keyOk) return fail('no-key');
        const body = JSON.stringify([req.system, req.user, (req.images || []).length]);
        if ((req.images || []).some((i) => (i.data || '').length > 6_000_000) || body.length > 400000) return fail('too-large');
        let out = await adapter.call(req);
        if (!out.ok && out.reason === 'rate-limited') {
          const wait = Math.min(out.retryAfterMs ?? 1000, s.maxRetryWaitMs);
          if (out.retryAfterMs != null && out.retryAfterMs > s.maxRetryWaitMs) return fail('rate-limited');
          await sleep(wait);
          out = await adapter.call(req); // one retry only
        }
        if (!out.ok) return fail(out.reason);
        if (typeof out.text !== 'string') return fail('malformed');
        if (out.text.length > s.maxReplyBytes) return fail('too-large');
        const data = extractJson(out.text);
        if (data === undefined) return fail('malformed');
        if (req.schema) {
          const err = validate(data, req.schema);
          if (err) return fail('malformed', { detail: err });
        }
        return { ok: true, data, usage: out.usage || { inputTokens: 0, outputTokens: 0 } };
      } catch {
        return fail('unreachable');
      }
    },
  };
}

// Shared by adapters: map an HTTP status to one of our reasons.
export function reasonForStatus(status) {
  if (status === 401 || status === 403) return 'bad-key';
  if (status === 429) return 'rate-limited';
  if (status === 413) return 'too-large';
  if (status >= 500) return 'server-error';
  return 'malformed';
}
export function parseRetryAfter(v) {
  if (v == null) return undefined;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, n * 1000);
  const d = Date.parse(v);
  return Number.isNaN(d) ? undefined : Math.max(0, d - Date.now());
}
