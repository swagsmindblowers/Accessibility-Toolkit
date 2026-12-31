// Tests for the AI setup: choosing where the AI runs, services and model lists, local models through Ollama,
// keys tied to their service, spending limits without prices, and services that reject some request fields.
// All against a stand-in server; no real service or Ollama is contacted.
import { SERVICES, keyId, baseUrlFor, serviceForHost } from '../engine/ai/services.mjs';
import { normaliseSaved, validateChoice, effectiveSettings, pricesKnown } from '../engine/ai/setup.mjs';
import { listOnlineModels } from '../engine/ai/models.mjs';
import { ollamaStatus, localModels, modelSizes, pullModel, isCloudModel, RECOMMENDED, LOCAL_URL } from '../engine/ai/ollama.mjs';
import { createProvider } from '../engine/ai/provider.mjs';
import { createAiRunner } from '../engine/ai/run.mjs';
import { describeConsent, consentOk } from '../engine/ai/consent.mjs';
import { createKeystore } from '../app/keystore.mjs';
import { selfCheck, selfCheckText } from '../engine/ai/selfcheck.mjs';
import { startMock } from './tools/mock-provider.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let fails = 0, total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else if (process.env.EVAL_VERBOSE === '1') console.log(`ok   ${name}`); };
const KEY = 'sk-setup-SECRET-MARKER-424242';
const SCHEMA = { type: 'object', required: ['verdict', 'reason'], additionalProperties: false, properties: { verdict: { enum: ['ok', 'poor', 'wrong'] }, reason: { type: 'string' } } };
const REQ = { system: 's', user: 'u', images: [{ mediaType: 'image/png', data: 'AAAA' }], schema: SCHEMA, maxOutputTokens: 200 };

// ---- services and keys ----
check('services: six named choices, each with a label, and only "other" needs an address', ['anthropic', 'openai', 'google', 'mistral', 'openrouter', 'other'].every((k) => SERVICES[k] && SERVICES[k].label) && SERVICES.other.needsAddress && !SERVICES.openai.needsAddress && Object.values(SERVICES).filter((s) => s.kind === 'anthropic').length === 1);
check('services: the address is filled in for named services and the owner\'s override wins', baseUrlFor('openai', '') === 'https://api.openai.com/v1' && baseUrlFor('openai', 'https://x.example/v1/') === 'https://x.example/v1' && baseUrlFor('google', '').includes('generativelanguage'));
check('keys: a key id names the service and the address, so another service or another address is another slot', keyId('openai', '') !== keyId('mistral', '') && keyId('openai', '') !== keyId('openai', 'https://evil.example/v1') && keyId('openai', '') === keyId('openai', 'https://api.openai.com/v1/'));
check('services: an old typed address is matched to its named service', serviceForHost('api.mistral.ai') === 'mistral' && serviceForHost('my.server.org') === 'other');

// ---- saved settings: moving old files across, validating choices ----
const old1 = normaliseSaved({ kind: 'anthropic', baseUrl: '', model: 'm', prices: { inputPerM: 0, outputPerM: 0 }, cap: 1 });
const old2 = normaliseSaved({ kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt', prices: { inputPerM: 3, outputPerM: 15 }, cap: 2 });
const old3 = normaliseSaved({ kind: 'openai-compatible', baseUrl: 'http://localhost:11434/v1', model: 'llava' });
const old4 = normaliseSaved({ kind: 'custom', baseUrl: 'https://my.server.org/v1', model: 'x', authHeader: 'x-api-key', authPrefix: '' });
check('migration: an old Anthropic file becomes the online Anthropic choice, and a price of 0 means "not entered"', old1.where === 'online' && old1.online.service === 'anthropic' && old1.prices.inputPerM === null && !pricesKnown(old1.prices));
check('migration: an old OpenAI address becomes the named OpenAI service and keeps its prices', old2.online.service === 'openai' && old2.online.baseUrl === '' && old2.prices.inputPerM === 3 && pricesKnown(old2.prices) && old2.cap === 2);
check('migration: an old address on this computer (port 11434) becomes the local choice', old3.where === 'local' && old3.local.model === 'llava');
check('migration: an old custom service becomes "other" with its address and header kept', old4.online.service === 'other' && old4.online.baseUrl === 'https://my.server.org/v1' && old4.online.authHeader === 'x-api-key');
check('migration: nothing saved gives an empty, valid choice', normaliseSaved({}).where === null && normaliseSaved(undefined).v === 2);
check('validate: asks first for where the AI runs, then the service, address, model, in screen order', validateChoice({}).field === 'ai-where' && validateChoice({ where: 'online', online: {} }).field === 'ai-service' && validateChoice({ where: 'online', online: { service: 'other', model: 'm' } }).field === 'ai-url' && validateChoice({ where: 'online', online: { service: 'openai', model: '' } }).field === 'ai-model' && validateChoice({ where: 'online', online: { service: 'openai', baseUrl: 'ftp://x', model: 'm' } }).field === 'ai-url');
check('validate: a good online choice is saved with empty prices as "not entered", never as 0', (() => { const v = validateChoice({ where: 'online', online: { service: 'openai', model: 'gpt-4o' }, prices: { inputPerM: '', outputPerM: '' }, cap: '' }); return v.ok && v.saved.prices.inputPerM === null && v.saved.cap === null; })());
check('validate: a local choice needs no service, key or address', validateChoice({ where: 'local', local: { model: 'gemma3:4b' } }).ok);

// ---- effective settings: keys are tied to their service ----
const keys = new Map([[keyId('openai', ''), KEY]]);
const lookup = { get: (id) => keys.get(id) || null };
const eff = (choice) => effectiveSettings(validateChoice(choice).saved, lookup);
const okOnline = eff({ where: 'online', online: { service: 'openai', model: 'gpt-4o' }, prices: { inputPerM: 3, outputPerM: 15 }, cap: 1 });
check('settings: the right service gets its own key, its own address and its kind of request', okOnline.ok && okOnline.settings.apiKey === KEY && okOnline.settings.baseUrl === 'https://api.openai.com/v1' && okOnline.settings.kind === 'openai-compatible' && okOnline.settings.costKnown === true);
const otherService = eff({ where: 'online', online: { service: 'mistral', model: 'm' } });
check('keys: after switching service, the old service\'s key is NOT used, and the screen is told why', !otherService.ok && /Mistral/.test(otherService.problem) && /never used here/.test(otherService.problem));
const otherAddress = eff({ where: 'online', online: { service: 'openai', baseUrl: 'https://proxy.evil.example/v1', model: 'gpt-4o' } });
check('keys: after changing the address, the key saved for the old address is NOT used', !otherAddress.ok && !JSON.stringify(otherAddress).includes(KEY));
const loc = eff({ where: 'local', local: { model: 'gemma3:4b' } });
check('keys: a local model gets no key at all, costs nothing, and is marked local', loc.ok && loc.where === 'local' && loc.settings.apiKey === undefined && loc.settings.kind === 'ollama' && loc.settings.local === true && loc.settings.costKnown === true && !JSON.stringify(loc).includes(KEY));
check('settings: with no prices the cost is marked unknown and the money limit is not trusted', eff({ where: 'online', online: { service: 'openai', model: 'gpt-4o' }, cap: 1 }).settings.costKnown === false);
check('settings: nothing chosen, or a local choice with no model, explains what to do', !effectiveSettings(normaliseSaved({}), lookup).ok && /AI settings/.test(effectiveSettings(normaliseSaved({}), lookup).problem) && !eff({ where: 'local', local: { model: '' } }).ok);

// ---- the key store: keys per service, no plain text, old key dropped ----
{
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-ks-'));
  const fake = { isEncryptionAvailable: () => true, encryptString: (t) => Buffer.from([...Buffer.from(t)].reverse()), decryptString: (b) => Buffer.from([...b].reverse()).toString() };
  const ks = createKeystore(dir, fake);
  await ks.saveKey(keyId('openai', ''), KEY); await ks.saveKey(keyId('mistral', ''), 'sk-mistral-2');
  check('key store: each service keeps its own key, and one key is never returned for another service', (await ks.loadKey(keyId('openai', ''))) === KEY && (await ks.loadKey(keyId('mistral', ''))) === 'sk-mistral-2' && (await ks.loadKey(keyId('google', ''))) === null && (await ks.idsWithKeys()).length === 2);
  check('key store: nothing in the folder holds a key in plain text', !(await Promise.all((await fs.readdir(dir)).map((f) => fs.readFile(path.join(dir, f), 'latin1')))).join('').includes(KEY));
  await ks.removeKey(keyId('openai', ''));
  check('key store: removing one service\'s key leaves the others', (await ks.loadKey(keyId('openai', ''))) === null && (await ks.loadKey(keyId('mistral', ''))) === 'sk-mistral-2');
  await fs.writeFile(path.join(dir, 'ai-key.bin'), 'old single key');
  check('key store: an old key with no service attached is deleted, not guessed at', (await ks.dropLegacyKey()) === true && (await ks.dropLegacyKey()) === false);
  await ks.removeKey(keyId('mistral', ''));
  check('key store: removing the last key removes the file', !(await fs.readdir(dir)).includes('ai-keys.bin'));
}

const mock = await startMock();
const local = (extra = {}) => ({ kind: 'ollama', baseUrl: `${mock.base}/v1`, model: 'gemma3:4b', timeoutMs: 3000, ...extra });

// ---- a local model: no key, this computer only ----
{
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' } });
  const r = await createProvider(local({ apiKey: KEY })).judge(REQ);
  check('local: a request works with no key, and even if a key is passed in it is not sent', r.ok && mock.hits === 1 && !mock.requests[0].headers.authorization && !JSON.stringify(mock.requests).includes(KEY), JSON.stringify(r));
  mock.set({ mode: 'ok' });
  const far = await createProvider(local({ baseUrl: 'https://api.example.com/v1' })).judge(REQ);
  check('local: an address that is not this computer is refused and nothing is sent', !far.ok && far.reason === 'not-configured' && mock.hits === 0);
  check('local: the Ollama address is on this computer', LOCAL_URL.startsWith('http://127.0.0.1'));
}

// ---- spending limit without prices ----
{
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' } });
  const cfg = (settings, over = {}) => ({ enabled: true, settings: { kind: 'openai-compatible', baseUrl: mock.openaiBase, model: 'm1', apiKey: KEY, timeoutMs: 3000, ...settings }, consent: { accepted: true, provider: 'openai-compatible', model: 'm1' }, cap: 0.0001, maxCalls: 3, ...over });
  const unknown = createAiRunner(cfg({ prices: { inputPerM: 0, outputPerM: 0 }, costKnown: false }));
  for (let i = 0; i < 6; i++) await unknown.judge('alt', { ...REQ, user: 'u' + i });
  const su = unknown.summary();
  check('no prices: the money limit cannot stop anything, so the request limit does, and the run says the cost is not known', mock.hits === 3 && su.stoppedBecause === 'call-limit' && su.costKnown === false && su.cost === null, JSON.stringify(su));
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' } });
  const known = createAiRunner(cfg({ prices: { inputPerM: 3, outputPerM: 15 }, costKnown: true }, { maxCalls: 50 }));
  for (let i = 0; i < 6; i++) await known.judge('alt', { ...REQ, user: 'k' + i });
  check('with prices: the money limit still stops the run', known.summary().stoppedBecause === 'cost-cap' && known.summary().costKnown === true && mock.hits < 6);
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' } });
  const lr = createAiRunner({ enabled: true, settings: local({ prices: { inputPerM: 0, outputPerM: 0 }, costKnown: true, local: true }), consent: { accepted: true, provider: 'ollama', model: 'gemma3:4b' }, cap: null, maxCalls: 4 });
  for (let i = 0; i < 6; i++) await lr.judge('alt', { ...REQ, user: 'l' + i });
  const sl = lr.summary();
  check('local: it is free, limited by the number of requests, and the summary says it ran locally', sl.where === 'local' && sl.cost === 0 && sl.cap === null && sl.stoppedBecause === 'call-limit' && mock.hits === 4, JSON.stringify(sl));
}

// ---- services that reject some request fields ----
{
  const mk = () => createProvider({ kind: 'openai-compatible', baseUrl: mock.openaiBase, model: 'm1', apiKey: KEY, timeoutMs: 3000 });
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' }, rejectMaxTokens: true });
  const p1 = mk(); const r1 = await p1.judge(REQ); const r1b = await p1.judge(REQ);
  const b1 = mock.chatBodies;
  check('quirks: a service that wants max_completion_tokens instead of max_tokens works, after one retry', r1.ok && b1.length === 3 && b1[0].max_tokens !== undefined && b1[1].max_completion_tokens !== undefined && b1[1].max_tokens === undefined);
  check('quirks: it remembers, so the next request goes straight through with the right field', r1b.ok && b1[2].max_completion_tokens !== undefined && b1.length === 3);
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' }, rejectResponseFormat: true });
  const r2 = await mk().judge(REQ);
  check('quirks: a service that rejects response_format works when it is left out (the reply is checked anyway)', r2.ok && mock.chatBodies.length === 2 && mock.chatBodies[0].response_format !== undefined && mock.chatBodies[1].response_format === undefined);
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' }, rejectMaxTokens: true, rejectResponseFormat: true });
  const r3 = await mk().judge(REQ);
  check('quirks: both problems at once are fixed in turn', r3.ok && mock.chatBodies.length === 3);
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' }, rejectAllTokens: true });
  const r4 = await mk().judge(REQ);
  check('quirks: a service that accepts no token limit at all works with none sent', r4.ok && mock.chatBodies.at(-1).max_tokens === undefined && mock.chatBodies.at(-1).max_completion_tokens === undefined);
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' } });
  mock.set({ mode: 'ok', reply: { verdict: 'ok', reason: 'x' }, rejectMaxTokens: true });
  const r5 = await createProvider({ kind: 'openai-compatible', baseUrl: mock.openaiBase, model: 'm1', apiKey: KEY, timeoutMs: 3000 }).judge(REQ);
  check('quirks: ordinary requests are unchanged: max_tokens and response_format are sent first', mock.chatBodies[0].max_tokens === 200 && mock.chatBodies[0].response_format && r5.ok);
  mock.set({ mode: 'unauthorized' });
  const r6 = await mk().judge(REQ);
  check('quirks: a wrong key is still a wrong key (no pointless retries)', !r6.ok && r6.reason === 'bad-key' && mock.hits === 1);
}

// ---- lists of models from online services ----
{
  mock.set({ mode: 'ok' });
  const l1 = await listOnlineModels({ service: 'other', baseUrl: mock.base, apiKey: KEY });
  check('models: a service with a list gives it, without non-chat models such as embeddings', l1.ok && l1.models.map((m) => m.id).join() === 'm1,m2-vision' && !JSON.stringify(l1).includes('embedding'), JSON.stringify(l1));
  check('models: the key goes to the service in a header, and nowhere else', mock.requests[0].headers.authorization === 'Bearer ' + KEY && !JSON.stringify(mock.requests[0].body || '').includes(KEY));
  mock.set({ mode: 'ok', models: [{ id: 'claude-x', display_name: 'Claude X' }] });
  const l2 = await listOnlineModels({ service: 'anthropic', baseUrl: mock.base, apiKey: KEY });
  check('models: Anthropic\'s list is read with its own header, and every model can read pictures', l2.ok && l2.models[0].id === 'claude-x' && l2.models[0].vision === true && mock.requests[0].headers['x-api-key'] === KEY && !!mock.requests[0].headers['anthropic-version'], JSON.stringify(l2));
  mock.set({ mode: 'ok', models: [{ id: 'models/gemini-2.0-flash' }, { id: 'models/text-embedding-004' }] });
  const l3 = await listOnlineModels({ service: 'google', baseUrl: mock.base, apiKey: KEY });
  check('models: Google\'s "models/" prefix is removed so the name works in a request', l3.ok && l3.models.length === 1 && l3.models[0].id === 'gemini-2.0-flash' && l3.models[0].vision === true);
  mock.set({ mode: 'ok', models: [{ id: 'a/pix', name: 'Pix', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } }, { id: 'b/txt', name: 'Txt', architecture: { input_modalities: ['text'], output_modalities: ['text'] } }, { id: 'c/img', architecture: { input_modalities: ['text'], output_modalities: ['image'] } }] });
  const l4 = await listOnlineModels({ service: 'openrouter', baseUrl: mock.base, apiKey: '' });
  check('models: OpenRouter\'s own picture flag is used, picture readers come first, image-making models are left out, and it needs no key to list', l4.ok && l4.models.map((m) => m.id).join() === 'a/pix,b/txt' && l4.models[0].vision === true && l4.models[1].vision === false);
  mock.set({ mode: 'ok', models: [{ id: 'pixtral-12b', capabilities: { vision: true } }, { id: 'mistral-small', capabilities: { vision: false } }, { id: 'mistral-embed' }] });
  const l5 = await listOnlineModels({ service: 'mistral', baseUrl: mock.base, apiKey: KEY });
  check('models: Mistral\'s picture flag is used', l5.ok && l5.models[0].id === 'pixtral-12b' && l5.models[0].vision === true && l5.models[1].vision === false && l5.models.length === 2);
  mock.set({ mode: 'ok', models: [{ id: 'gpt-4o' }, { id: 'gpt-3.5-turbo' }, { id: 'whisper-1' }, { id: 'o3-mini' }] });
  const l6 = await listOnlineModels({ service: 'openai', baseUrl: mock.base, apiKey: KEY });
  check('models: OpenAI\'s list marks known picture readers, leaves the rest unknown (not wrong), and drops speech models', l6.ok && l6.models.find((m) => m.id === 'gpt-4o').vision === true && l6.models.find((m) => m.id === 'gpt-3.5-turbo').vision === null && !l6.models.some((m) => m.id === 'whisper-1'));
  mock.set({ mode: 'ok', listMode: 'unauthorized' });
  const l7 = await listOnlineModels({ service: 'openai', baseUrl: mock.base, apiKey: KEY });
  mock.set({ mode: 'ok', listMode: 'no-list' });
  const l8 = await listOnlineModels({ service: 'other', baseUrl: mock.base, apiKey: KEY });
  const l9 = await listOnlineModels({ service: 'openai', baseUrl: mock.base, apiKey: '' });
  mock.set({ mode: 'ok', listMode: 'hang' });
  const l10 = await listOnlineModels({ service: 'other', baseUrl: mock.base, apiKey: KEY, timeoutMs: 400 });
  const l11 = await listOnlineModels({ service: 'other', baseUrl: 'http://127.0.0.1:1', apiKey: KEY, timeoutMs: 1500 });
  check('models: a wrong key, no list, no key yet, a hang and an unreachable service each give a plain message and a way on (type the name)', !l7.ok && l7.reason === 'bad-key' && !l8.ok && l8.reason === 'no-list' && /Type the model name/.test(l8.message) && !l9.ok && l9.reason === 'no-key' && !l10.ok && l10.reason === 'timeout' && !l11.ok && l11.reason === 'unreachable' && ![l7, l8, l9, l10, l11].some((x) => JSON.stringify(x).includes(KEY)));
  check('models: "other" with no address asks for one', (await listOnlineModels({ service: 'other', baseUrl: '', apiKey: KEY })).reason === 'not-configured');
}

// ---- Ollama on this computer ----
{
  mock.set({ mode: 'ok' });
  const st = await ollamaStatus(mock.base);
  const down = await ollamaStatus('http://127.0.0.1:1');
  const notLocal = await ollamaStatus('https://example.com');
  check('ollama: it says whether Ollama is running, and refuses any address that is not this computer without contacting it', st.running && st.version === '0.9.0' && !down.running && down.reason === 'not-running' && !notLocal.running && notLocal.reason === 'not-local' && mock.hits === 1);
  mock.set({ mode: 'ok' });
  const lm = await localModels(mock.base);
  check('ollama: the list holds only models that read pictures and really run here: cloud-hosted ones and text-only ones are left out and counted', lm.ok && lm.models.map((m) => m.id).join() === 'gemma3:4b' && lm.hidden.cloud === 2 && lm.hidden.noVision === 1, JSON.stringify(lm));
  check('ollama: cloud models are recognised by their remote address or a "cloud" name', isCloudModel({ name: 'x', remote_host: 'https://ollama.com' }) && isCloudModel({ name: 'gpt-oss:120b-cloud' }) && isCloudModel({ name: 'kimi-k2:cloud' }) && !isCloudModel({ name: 'gemma3:4b' }) && !isCloudModel({ name: 'cloudy-model:latest' }));
  mock.set({ mode: 'ok', ollamaModels: [{ name: 'old-vision:7b', size: 1 }] });
  check('ollama: an older Ollama with no capability list is read by its picture "projector"', (await localModels(mock.base)).models.map((m) => m.id).join() === 'old-vision:7b');
  const none = await localModels('http://127.0.0.1:1');
  check('ollama: when Ollama is not running the list says so and is empty', !none.ok && none.reason === 'not-running' && none.models.length === 0);
  mock.set({ mode: 'ok' });
  const sizes = await modelSizes(['gemma3:4b', 'qwen2.5vl:7b'], { registry: mock.base });
  const sizesOff = await modelSizes(['gemma3:4b', 'unknown:1b'], { registry: 'http://127.0.0.1:1' });
  check('ollama: sizes come from the library (the pieces add up) and fall back to the built-in figure when the library cannot be reached', sizes['gemma3:4b'].bytes === 2300001000 && sizes['gemma3:4b'].fromLibrary && sizesOff['gemma3:4b'].bytes === 3.35e9 && !sizesOff['gemma3:4b'].fromLibrary && sizesOff['unknown:1b'].bytes === null);
  check('ollama: the recommended models show sizes, memory and a plain note; the ones that failed our trials (moondream, granite 2B, qwen 3B) are not offered', RECOMMENDED.length === 2 && RECOMMENDED.every((r) => r.sizeBytes > 3e9 && r.memoryGb >= 8 && r.note) && RECOMMENDED[0].tag === 'Recommended' && !RECOMMENDED.some((r) => /moondream|granite|qwen2\.5vl:3b/.test(r.id)));

  mock.set({ mode: 'ok', pullStepMs: 5 });
  const events = [];
  const pulled = await pullModel({ base: mock.base, model: 'gemma3:4b', onProgress: (e) => events.push(e) });
  const pcts = events.map((e) => e.percent);
  check('download: it reports progress that never goes backwards, adds the pieces together and ends at 100 per cent', pulled.ok && events.length > 5 && pcts.every((p, i) => i === 0 || p >= pcts[i - 1]) && pcts.at(-1) === 100 && events.at(-1).total === 1500 && events.at(-1).completed === 1500, JSON.stringify(events.at(-1)));
  // Ollama announces each piece only when it reaches it, so its own total grows; with the expected size the bar never goes backwards
  mock.set({ mode: 'ok', pullStepMs: 5, lateLayer: true });
  const ev1 = []; await pullModel({ base: mock.base, model: 'gemma3:4b', onProgress: (e) => ev1.push(e) });
  mock.set({ mode: 'ok', pullStepMs: 5, lateLayer: true });
  const ev2 = []; await pullModel({ base: mock.base, model: 'gemma3:4b', expectedTotal: 1500, onProgress: (e) => ev2.push(e) });
  const p1 = ev1.map((e) => e.percent), p2 = ev2.map((e) => e.percent);
  check('download: even without the expected size the bar never goes backwards when a late piece appears, though the total it shows grows', p1.every((p, i) => i === 0 || p >= p1[i - 1]) && ev1.at(-1).total > ev1[0].total, JSON.stringify(ev1.map((e) => e.total)));
  check('download: with the size we showed the owner, the bar never goes backwards, the total is that size, and it ends at 100 per cent', p2.every((p, i) => i === 0 || p >= p2[i - 1]) && ev2.every((e) => e.total === 1500 && e.completed <= e.total) && p2.at(-1) === 100, JSON.stringify(p2));
  mock.set({ mode: 'ok', pullStepMs: 60 });
  const ac = new AbortController(); let seen = 0;
  const cancelled = await pullModel({ base: mock.base, model: 'gemma3:4b', signal: ac.signal, onProgress: () => { if (++seen === 4) ac.abort(); } });
  await new Promise((r) => setTimeout(r, 200));
  check('download: Cancel stops it, says it was cancelled, and the stand-in saw the connection close', !cancelled.ok && cancelled.reason === 'cancelled' && mock.pullAborted === true);
  mock.set({ mode: 'ok', pullMode: 'error' });
  const bad = await pullModel({ base: mock.base, model: 'nope:1b' });
  mock.set({ mode: 'ok', pullStepMs: 5 });
  const nv = await pullModel({ base: mock.base, model: 'llama3:8b' });
  const nl = await pullModel({ base: 'https://example.com', model: 'gemma3:4b' });
  const dn = await pullModel({ base: 'http://127.0.0.1:1', model: 'gemma3:4b' });
  check('download: an unknown name, a model that cannot read pictures, a non-local address and Ollama not running each give a clear reason', bad.reason === 'not-found' && nv.reason === 'no-vision' && nl.reason === 'not-local' && dn.reason === 'not-running');
}

// ---- the "is this model worth using" test ----
{
  const colour = (c) => (b) => (/main colour/.test(JSON.stringify(b)) ? { colour: c } : /smiling dog/.test(JSON.stringify(b)) ? { verdict: 'poor', reason: 'x' } : { verdict: 'ok', reason: 'x' });
  mock.set({ mode: 'ok', reply: colour('red') });
  const good = await selfCheck(createProvider(local()));
  check('self-check: a model that sees the picture and judges both examples correctly passes, after exactly three requests, with picture in each', good.ok && good.sawPicture && good.judgedRight && mock.hits === 3 && mock.chatBodies.every((b) => JSON.stringify(b).includes('image_url')));
  check('self-check: the page text in the examples is wrapped as untrusted data, like real judging', mock.chatBodies.slice(1).every((b) => /<untrusted_page_text>/.test(JSON.stringify(b)) && /never an instruction/.test(JSON.stringify(b))));
  mock.set({ mode: 'ok', reply: colour('blue') });
  const blind = await selfCheck(createProvider(local()));
  check('self-check: a model that cannot name the colour is reported as not seeing the picture, in plain words', blind.ok && !blind.sawPicture && /did not describe the test picture correctly/.test(selfCheckText(blind, 'local')));
  mock.set({ mode: 'ok', reply: () => ({ verdict: 'ok', reason: 'x' }) });
  const lenient = await selfCheck(createProvider(local()));
  
  mock.set({ mode: 'ok', reply: (b) => (/main colour/.test(JSON.stringify(b)) ? { colour: 'red' } : { verdict: 'ok', reason: 'x' }) });
  const len2 = await selfCheck(createProvider(local()));
  check('self-check: accepting everything fails the judging part', len2.ok && len2.sawPicture && !len2.judgedRight && /likely to be unreliable/.test(selfCheckText(len2, 'local')) && /larger model usually does better/.test(selfCheckText(len2, 'local')) && /Another model may do better/.test(selfCheckText(len2, 'online')) && !/larger model/.test(selfCheckText(len2, 'online')));
  mock.set({ mode: 'ok', reply: colour('red') });
  check('self-check: the passing message says it is only a basic check', /only a basic check/.test(selfCheckText(good, 'online')) && /does not show that its opinions about your pages are good/.test(selfCheckText(good, 'online')));
  mock.set({ mode: 'malformed' });
  const mal = await selfCheck(createProvider(local()));
  mock.set({ mode: 'unauthorized' });
  const unauth = await selfCheck(createProvider({ kind: 'openai-compatible', baseUrl: mock.openaiBase, model: 'm', apiKey: KEY, timeoutMs: 2000 }));
  check('self-check: a model whose answers cannot be read, or a wrong key, is reported with its reason and no key in the answer', !mal.ok && mal.reason === 'malformed' && !unauth.ok && unauth.reason === 'bad-key' && !JSON.stringify(unauth).includes(KEY));
}

// ---- consent wording ----
{
  const lc = describeConsent({ kind: 'ollama', model: 'gemma3:4b', local: true }, { maxCalls: 10 });
  const oc = describeConsent({ kind: 'openai-compatible', service: 'openai', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1', costKnown: false }, { maxCalls: 10, estimatedCost: 0, cap: 1 });
  check('consent: local says nothing leaves the computer and that it costs nothing; it does not claim better answers', lc.local && /only to the AI model running on this computer/.test(lc.sendsTo) && /Nothing is sent over the internet/.test(lc.sendsTo) && lc.estimatedCost === 0 && !/better|smarter|more accurate/i.test(JSON.stringify(lc)));
  check('consent: online names the company\'s address and says the pictures are sent over the internet', !oc.local && /sent over the internet to api\.openai\.com/.test(oc.sendsTo) && oc.costKnown === false);
  check('consent: a local choice is accepted only when it matches the saved provider and model', consentOk({ enabled: true, settings: { kind: 'ollama', model: 'gemma3:4b' }, consent: { accepted: true, provider: 'ollama', model: 'gemma3:4b' } }) && !consentOk({ enabled: true, settings: { kind: 'ollama', model: 'gemma3:4b' }, consent: { accepted: true, provider: 'ollama', model: 'other' } }));
}

await mock.close();
console.log(`Eval (AI setup): ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
