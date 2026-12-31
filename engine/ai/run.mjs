// The runner the audit uses: consent gate, cache, hard cap, and a record of what happened.
import { createProvider, REASON_TEXT } from './provider.mjs';
import { Budget, estimateTokens } from './cost.mjs';
import { createCache, keyFor } from './cache.mjs';
import { consentOk } from './consent.mjs';

export function createAiRunner(ai, hooks = {}) {
  const state = { state: 'off', calls: 0, cached: 0, skipped: 0, failures: {}, stoppedBecause: null };
  if (!ai || !ai.enabled) return { state, enabled: false, summary: () => ({ state: 'off' }), judge: async () => ({ ok: false, reason: 'not-configured' }) };
  if (!consentOk(ai)) {
    state.state = 'unavailable'; state.stoppedBecause = 'consent';
    return { state, enabled: false, summary: () => ({ state: 'unavailable', reason: 'You have not agreed to send anything to the AI provider.' }), judge: async () => ({ ok: false, reason: 'no-consent' }) };
  }
  const settings = ai.settings;
  const provider = hooks.provider || createProvider(settings, hooks);
  const costKnown = settings.costKnown !== false && !!(settings.prices && (settings.prices.inputPerM > 0 || settings.prices.outputPerM > 0 || settings.local));
  const budget = new Budget(ai.cap ?? null, settings.prices || {}, costKnown);
  const cache = hooks.cache || createCache(ai.cacheDir);
  const maxCalls = ai.maxCalls ?? 10;
  state.state = 'on';
  let consecutiveFatal = 0;

  const stop = (why) => { if (!state.stoppedBecause) { state.stoppedBecause = why; budget.stop(); } };
  return {
    state, enabled: true, budget,
    async judge(kind, req) {
      if (budget.stopped) { state.skipped++; return { ok: false, reason: 'stopped', message: 'AI checking stopped for this run.' }; }
      const key = keyFor({ model: settings.model, kind, system: req.system, user: req.user, images: req.images });
      const hit = await cache.get(key);
      if (hit) { state.cached++; return { ok: true, data: hit, cached: true }; }
      if (state.calls >= maxCalls) { stop('call-limit'); state.skipped++; return { ok: false, reason: 'stopped', message: 'Call limit reached.' }; }
      if (!budget.canAfford(estimateTokens(req, req.maxOutputTokens))) { stop('cost-cap'); state.skipped++; return { ok: false, reason: 'stopped', message: 'Cost cap reached.' }; }
      state.calls++;
      const r = await provider.judge(req);
      if (r.ok) { budget.add(r.usage); consecutiveFatal = 0; await cache.set(key, r.data); return r; }
      budget.add({ inputTokens: 0, outputTokens: 0 });
      state.failures[r.reason] = (state.failures[r.reason] || 0) + 1;
      // a wrong key or unreachable server will not get better within this run
      if (['bad-key', 'no-key', 'unreachable', 'not-configured'].includes(r.reason)) stop(r.reason);
      else if (++consecutiveFatal >= 3) stop('repeated-' + r.reason);
      return r;
    },
    summary() {
      return {
        state: state.state, provider: settings.kind, service: settings.service || null, where: settings.local ? 'local' : 'online', model: settings.model, calls: state.calls, cached: state.cached, skipped: state.skipped,
        cost: costKnown ? Math.round(budget.spent * 10000) / 10000 : null, costKnown, cap: costKnown && !settings.local ? (ai.cap ?? null) : null, maxCalls, failures: state.failures, stoppedBecause: state.stoppedBecause,
        stoppedText: state.stoppedBecause ? (REASON_TEXT[state.stoppedBecause] || ({ 'cost-cap': 'The cost limit you set was reached.', 'call-limit': 'The limit on the number of checks was reached.', consent: 'No consent was given.' }[state.stoppedBecause]) || 'AI checking stopped because of repeated problems.') : null,
        costIsEstimate: true,
      };
    },
  };
}
