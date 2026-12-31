// Asking an online service which models it offers, so the owner picks from a list instead of typing a name.
// Never throws. If a service has no list, or the key is not accepted, the answer says so in plain words.
import { SERVICES, baseUrlFor } from './services.mjs';

const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|davinci|babbage|transcribe|realtime|audio|imagen|veo|aqa|guard|rerank|ocr$|image-generation|omni-moderation/i;
const OPENAI_VISION = /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|chatgpt-4o|gpt-4-turbo|gpt-4-vision|(^|\/)o[134](-|$)/i;

function mapOpenAi(service, data) {
  const out = [];
  for (const m of Array.isArray(data) ? data : []) {
    let id = typeof m.id === 'string' ? m.id : null;
    if (!id || id.length > 120) continue;
    if (service === 'google') id = id.replace(/^models\//, '');
    if (NOT_CHAT.test(id)) continue;
    let vision = null;
    if (service === 'openrouter') {
      const mods = m.architecture && m.architecture.input_modalities;
      if (Array.isArray(mods)) vision = mods.includes('image');
      if (m.architecture && Array.isArray(m.architecture.output_modalities) && !m.architecture.output_modalities.includes('text')) continue;
    } else if (service === 'mistral') {
      if (m.capabilities && typeof m.capabilities.vision === 'boolean') vision = m.capabilities.vision;
    } else if (service === 'google') vision = /gemini/i.test(id) ? true : null;
    else if (service === 'openai') vision = OPENAI_VISION.test(id) ? true : null;
    out.push({ id, label: m.name && service === 'openrouter' ? `${m.name} (${id})` : id, vision });
  }
  return out;
}

export async function listOnlineModels({ service, baseUrl, apiKey, fetch: doFetch = globalThis.fetch, timeoutMs = 12000 }) {
  const def = SERVICES[service];
  if (!def) return { ok: false, reason: 'not-configured', message: 'Please choose a service first.' };
  const base = baseUrlFor(service, baseUrl);
  if (!base) return { ok: false, reason: 'not-configured', message: 'Please type the address of the service first (under Advanced).' };
  if (!apiKey && service !== 'openrouter' && service !== 'other') return { ok: false, reason: 'no-key', message: 'Paste your key first, then load the list.' };
  const headers = def.kind === 'anthropic' ? { 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' } : (apiKey ? { authorization: `Bearer ${apiKey}` } : {});
  const url = def.kind === 'anthropic' ? `${base}/v1/models?limit=100` : `${base}/models`;
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await doFetch(url, { headers, signal: ac.signal });
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'bad-key', message: 'The service did not accept the key, so the list could not be loaded.' };
    if (res.status === 404 || res.status === 405) return { ok: false, reason: 'no-list', message: 'This service does not offer a list of models. Type the model name instead.' };
    if (!res.ok) return { ok: false, reason: 'server-error', message: 'The service could not give a list just now. You can type the model name instead.' };
    const j = await res.json();
    const raw = def.kind === 'anthropic' ? (j.data || []).map((m) => ({ id: m.id, name: m.display_name })).filter((m) => typeof m.id === 'string')
      .map((m) => ({ id: m.id, label: m.name ? `${m.name} (${m.id})` : m.id, vision: true })) : mapOpenAi(service, j.data);
    const models = raw.slice(0, 300).sort((a, b) => (b.vision === true) - (a.vision === true) || a.id.localeCompare(b.id));
    if (!models.length) return { ok: false, reason: 'no-list', message: 'The service gave an empty list. Type the model name instead.' };
    return { ok: true, models };
  } catch (e) {
    return { ok: false, reason: ac.signal.aborted ? 'timeout' : 'unreachable', message: ac.signal.aborted ? 'The service took too long to answer. You can type the model name instead.' : 'Could not reach the service. Check the address and your internet connection, or type the model name instead.' };
  } finally { clearTimeout(timer); }
}
