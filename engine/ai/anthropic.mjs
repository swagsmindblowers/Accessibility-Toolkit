// Anthropic Messages API through the official SDK. The model name comes from settings, never hard-coded.
// Retries are switched off in the SDK: the provider layer does the single polite retry itself.
import Anthropic from '@anthropic-ai/sdk';
import { parseRetryAfter } from './provider.mjs';

export function anthropicAdapter(s, hooks = {}) {
  return {
    async call(req) {
      let client;
      try {
        client = new Anthropic({ apiKey: s.apiKey, baseURL: s.baseUrl || undefined, maxRetries: 0, timeout: s.timeoutMs, fetch: hooks.fetch });
      } catch { return { ok: false, reason: 'not-configured' }; }
      const content = [];
      for (const img of req.images || []) content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } });
      content.push({ type: 'text', text: req.user });
      try {
        const r = await client.messages.create({
          model: s.model, max_tokens: req.maxOutputTokens || 600, system: req.system,
          messages: [{ role: 'user', content }],
        });
        if (r.stop_reason === 'refusal') return { ok: false, reason: 'refused' };
        const text = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        return { ok: true, text, usage: { inputTokens: r.usage?.input_tokens || 0, outputTokens: r.usage?.output_tokens || 0 } };
      } catch (e) {
        const st = e && e.status;
        if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, reason: 'timeout' };
        if (e instanceof Anthropic.APIConnectionError) return { ok: false, reason: 'unreachable' };
        if (st === 401 || st === 403) return { ok: false, reason: 'bad-key' };
        if (st === 429) return { ok: false, reason: 'rate-limited', retryAfterMs: parseRetryAfter(e.headers && (e.headers.get ? e.headers.get('retry-after') : e.headers['retry-after'])) };
        if (st === 413) return { ok: false, reason: 'too-large' };
        if (st >= 500) return { ok: false, reason: 'server-error' };
        return { ok: false, reason: 'malformed' };
      }
    },
  };
}
