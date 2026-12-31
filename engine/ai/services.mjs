// The online AI services an owner can pick by name. Each one fills in the technical details (address, kind of request),
// so a non-technical person only chooses a name, pastes a key and picks a model.
export const SERVICES = {
  anthropic: { label: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', keyWhere: 'the Anthropic Console, under "API keys"' },
  openai: { label: 'OpenAI', kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', keyWhere: 'the OpenAI platform, under "API keys"' },
  google: { label: 'Google (Gemini)', kind: 'openai-compatible', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', keyWhere: 'Google AI Studio, under "Get API key"' },
  mistral: { label: 'Mistral', kind: 'openai-compatible', baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', keyWhere: 'the Mistral console, under "API keys"' },
  openrouter: { label: 'OpenRouter', kind: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', keyWhere: 'OpenRouter, under "Keys"' },
  other: { label: 'Another service', kind: 'openai-compatible', baseUrl: '', keyUrl: '', keyWhere: 'your service', needsAddress: true },
};
export const SERVICE_IDS = Object.keys(SERVICES);

export const hostOf = (url) => { try { return new URL(url).host.toLowerCase(); } catch { return ''; } };
export const isWeb = (url) => /^https?:\/\//i.test(String(url || '').trim());
export const isLoopbackHost = (host) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(String(host || ''));

// The address actually used: the owner's override if given, otherwise the service's own.
export function baseUrlFor(service, override) {
  const def = SERVICES[service];
  const o = String(override || '').trim().replace(/\/+$/, '');
  return o || (def ? def.baseUrl : '');
}

// A saved key belongs to ONE service at ONE address. Changing either means it is a different key slot, so a key can
// never be sent to a service or address it was not saved for.
export const keyId = (service, baseUrl) => `${service}|${hostOf(baseUrlFor(service, baseUrl))}`;

// Which named service an old, hand-typed address belongs to (used when moving old settings across).
export function serviceForHost(host) {
  const h = String(host || '').toLowerCase();
  for (const [id, s] of Object.entries(SERVICES)) if (s.baseUrl && hostOf(s.baseUrl) === h) return id;
  return 'other';
}
