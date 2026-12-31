// MANUAL check: runs the app's "Test it" check (can it see a picture, does it judge two simple examples correctly) on REAL models in a REAL Ollama.
// Usage: node evals/manual/real-selfcheck.mjs gemma3:4b qwen2.5vl:3b ...
import { createProvider } from '../../engine/ai/provider.mjs';
import { selfCheck, selfCheckText } from '../../engine/ai/selfcheck.mjs';
import { LOCAL_URL } from '../../engine/ai/ollama.mjs';
for (const model of process.argv.slice(2)) {
  const t0 = Date.now();
  const r = await selfCheck(createProvider({ kind: 'ollama', baseUrl: `${LOCAL_URL}/v1`, model, timeoutMs: 300000 }));
  console.log(`${model} (${Math.round((Date.now() - t0) / 1000)} s): ${JSON.stringify(r)}\n   ${r.ok ? selfCheckText(r, 'local') : 'not usable'}`);
}
