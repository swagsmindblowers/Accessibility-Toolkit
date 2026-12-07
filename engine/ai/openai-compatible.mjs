// Chat-completions style requests. Works for OpenAI, Azure OpenAI, Mistral, Groq, OpenRouter and local
// servers (Ollama, LM Studio). "custom" uses the same code with the owner's header and path.
import { reasonForStatus, parseRetryAfter } from './provider.mjs';

export function openAiCompatible(s, hooks = {}) {
  const doFetch = hooks.fetch || globalThis.fetch;
  const base = String(s.baseUrl || '').replace(/\/+$/, '');
  const path = s.path || '/chat/completions';
  const headerName = s.authHeader || 'Authorization';
  const prefix = s.authPrefix === undefined ? 'Bearer ' : s.authPrefix;
  return {
    async call(req) {
      const content = [];
      for (const img of req.images || []) content.push({ type: 'image_url', image_url: { url: `data:${img.mediaType};base64,${img.data}` } });
      content.push({ type: 'text', text: req.user });
      const body = {
        model: s.model,
        messages: [{ role: 'system', content: req.system }, { role: 'user', content }],
        max_tokens: req.maxOutputTokens || 600,
        response_format: { type: 'json_object' },
      };
      const headers = { 'content-type': 'application/json' };
      if (s.apiKey) headers[headerName] = prefix + s.apiKey;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), s.timeoutMs);
      let res, text;
      try {
        res = await doFetch(base + path, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal });
        text = await readLimited(res, s.maxReplyBytes * 2);
      } catch (e) {
        return { ok: false, reason: ac.signal.aborted ? 'timeout' : 'unreachable' };
      } finally { clearTimeout(timer); }
      if (text === null) return { ok: false, reason: 'too-large' };
      if (!res.ok) return { ok: false, reason: reasonForStatus(res.status), retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) };
      let j;
      try { j = JSON.parse(text); } catch { return { ok: false, reason: 'malformed' }; }
      const choice = j && j.choices && j.choices[0];
      if (!choice || !choice.message) return { ok: false, reason: 'malformed' };
      if (choice.message.refusal || choice.finish_reason === 'content_filter') return { ok: false, reason: 'refused' };
      const u = j.usage || {};
      return { ok: true, text: choice.message.content, usage: { inputTokens: u.prompt_tokens || 0, outputTokens: u.completion_tokens || 0 } };
    },
  };
}

// Read a body but stop at a byte limit, so a huge reply cannot fill memory. Returns null if over.
export async function readLimited(res, limit) {
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) { const t = await res.text(); return t.length > limit ? null : t; }
  const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { try { await reader.cancel(); } catch { /* ignore */ } return null; }
    parts.push(value);
  }
  return Buffer.concat(parts).toString('utf8');
}
