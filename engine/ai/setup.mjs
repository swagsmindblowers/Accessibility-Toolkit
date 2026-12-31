// Turns what the owner chose on the AI settings screen into the settings the engine uses, and refuses anything unsafe.
// The saved file holds choices only, never a key.
import { SERVICES, SERVICE_IDS, baseUrlFor, hostOf, isWeb, keyId, serviceForHost, isLoopbackHost } from './services.mjs';
import { LOCAL_URL } from './ollama.mjs';

const num = (v) => { if (v === '' || v == null) return null; const n = +v; return Number.isFinite(n) && n >= 0 ? n : null; };
export const pricesKnown = (p) => !!p && p.inputPerM != null && p.outputPerM != null;

// Saved settings, version 2:
//   { v: 2, where: 'local' | 'online' | null,
//     online: { service, baseUrl, model, authHeader?, authPrefix?, path? },
//     local:  { model },
//     prices: { inputPerM: number|null, outputPerM: number|null },   null = not entered
//     cap: number|null }                                             money limit, only works when prices are entered
// Older files (version 1) are moved across here. A price of 0 in the old file meant "left empty", so it becomes "not entered".
export function normaliseSaved(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  if (r.v === 2) {
    return {
      v: 2, where: r.where === 'local' || r.where === 'online' ? r.where : null,
      online: { service: SERVICE_IDS.includes(r.online && r.online.service) ? r.online.service : 'anthropic', baseUrl: String((r.online && r.online.baseUrl) || ''), model: String((r.online && r.online.model) || ''),
        ...(r.online && r.online.authHeader ? { authHeader: String(r.online.authHeader), authPrefix: String(r.online.authPrefix ?? ''), path: String(r.online.path || '') } : {}) },
      local: { model: String((r.local && r.local.model) || '') },
      prices: { inputPerM: num(r.prices && r.prices.inputPerM), outputPerM: num(r.prices && r.prices.outputPerM) }, cap: num(r.cap),
    };
  }
  const base = normaliseSaved({ v: 2 });
  if (!r.kind) return base;
  const host = hostOf(r.baseUrl);
  const prices = { inputPerM: num(r.prices && r.prices.inputPerM) || null, outputPerM: num(r.prices && r.prices.outputPerM) || null };
  if (r.kind === 'openai-compatible' && (isLoopbackHost(host) || /:11434$/.test(host))) return { ...base, where: 'local', local: { model: String(r.model || '') } };
  const service = r.kind === 'anthropic' ? 'anthropic' : serviceForHost(host || (r.kind === 'anthropic' ? hostOf(SERVICES.anthropic.baseUrl) : ''));
  return { ...base, where: 'online', online: { service, baseUrl: service === 'other' ? String(r.baseUrl || '') : '', model: String(r.model || ''), ...(r.authHeader ? { authHeader: String(r.authHeader), authPrefix: String(r.authPrefix ?? ''), path: String(r.path || '') } : {}) }, prices, cap: num(r.cap) };
}

// What the screen sends to be saved. Returns { ok:true, saved } or { ok:false, field, error } (the first problem, in screen order).
export function validateChoice(c) {
  const where = c && c.where;
  if (where !== 'local' && where !== 'online') return { ok: false, field: 'ai-where', error: 'Please choose where the AI should run.' };
  const prices = { inputPerM: num(c.prices && c.prices.inputPerM), outputPerM: num(c.prices && c.prices.outputPerM) };
  const cap = num(c.cap);
  if (where === 'local') {
    const model = String((c.local && c.local.model) || '').trim();
    return { ok: true, saved: { v: 2, where, online: normaliseSaved({ v: 2 }).online, local: { model }, prices, cap } };
  }
  const service = c.online && c.online.service;
  if (!SERVICE_IDS.includes(service)) return { ok: false, field: 'ai-service', error: 'Please choose a service.' };
  const baseUrl = String((c.online && c.online.baseUrl) || '').trim();
  if (baseUrl && !isWeb(baseUrl)) return { ok: false, field: 'ai-url', error: 'The address must start with http:// or https://.' };
  if (service === 'other' && !baseUrl) return { ok: false, field: 'ai-url', error: 'Please type the address of the service (under Advanced).' };
  const model = String((c.online && c.online.model) || '').trim();
  if (!model) return { ok: false, field: 'ai-model', error: 'Please choose a model, or type its name.' };
  return { ok: true, saved: { v: 2, where, online: { service, baseUrl, model }, local: { model: '' }, prices, cap } };
}

// keys: { get(id) -> key|null }. Returns { ok:true, settings, where } or { ok:false, problem }.
export function effectiveSettings(saved, keys = { get: () => null }, { localUrl = LOCAL_URL } = {}) {
  const s = normaliseSaved(saved);
  if (!s.where) return { ok: false, problem: 'AI checking is not set up yet. Open the AI settings first.' };
  if (s.where === 'local') {
    if (!s.local.model) return { ok: false, problem: 'Please choose or download a model in the AI settings first.' };
    // a local model never gets a key, never leaves this computer, and costs nothing
    return { ok: true, where: 'local', settings: { kind: 'ollama', service: 'ollama', baseUrl: `${localUrl}/v1`, model: s.local.model, local: true, prices: { inputPerM: 0, outputPerM: 0 }, costKnown: true, cap: null, timeoutMs: 180000 } };
  }
  const o = s.online; const def = SERVICES[o.service];
  const base = baseUrlFor(o.service, o.baseUrl);
  if (!base) return { ok: false, problem: 'Please type the address of the service in the AI settings.' };
  if (!o.model) return { ok: false, problem: 'Please choose a model in the AI settings first.' };
  const key = keys.get(keyId(o.service, o.baseUrl));
  if (!key) return { ok: false, problem: `Please save your ${def.label} key in the AI settings first. A key saved for another service, or another address, is never used here.` };
  const known = pricesKnown(s.prices);
  return { ok: true, where: 'online', settings: { kind: def.kind, service: o.service, baseUrl: base, model: o.model, apiKey: key, prices: known ? s.prices : { inputPerM: 0, outputPerM: 0 }, costKnown: known, cap: s.cap, timeoutMs: 45000,
    ...(o.authHeader ? { authHeader: o.authHeader, authPrefix: o.authPrefix, path: o.path } : {}) } };
}
