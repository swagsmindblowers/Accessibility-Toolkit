// A stand-in AI provider for tests. It speaks the two wire formats we support and misbehaves on request.
// It records every request so tests can check exactly what was sent. It is NOT a real provider.
import http from 'node:http';

export async function startMock() {
  const state = { scenario: { mode: 'ok' }, requests: [], hits: 0 };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* keep null */ }
      state.requests.push({ path: req.url, headers: req.headers, body });
      state.hits++;
      const sc = state.scenario;
      const isAnthropic = req.url.startsWith('/v1/messages');
      const pathOnly = req.url.split('?')[0];
      const j0 = (code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(obj)); };
      // ---- lists of models ----
      if (req.method === 'GET' && (pathOnly === '/models' || pathOnly === '/v1/models')) {
        const lm = sc.listMode || 'ok';
        if (lm === 'unauthorized') return j0(401, { error: { message: 'bad key' } });
        if (lm === 'no-list') return j0(404, { error: { message: 'not found' } });
        if (lm === 'hang') return;
        return j0(200, { data: sc.models || [{ id: 'm1' }, { id: 'text-embedding-3-small' }, { id: 'm2-vision' }], has_more: false });
      }
      // a stand-in for Ollama's library, which says how big each download is
      const man = pathOnly.match(/^\/v2\/library\/([^/]+)\/manifests\/([^/]+)$/);
      if (man) { if (sc.registryDown) return j0(500, {}); return j0(200, { layers: [{ size: 2000000000 }, { size: 300000000 }, { size: 1000 }] }); }
      // ---- Ollama on "this computer" ----
      if (pathOnly === '/api/version') return j0(200, { version: '0.9.0' });
      if (pathOnly === '/api/tags') return j0(200, { models: sc.ollamaModels || [{ name: 'gemma3:4b', size: 3350000000 }, { name: 'llama3:8b', size: 4700000000 }, { name: 'gpt-oss:120b-cloud', size: 0, remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss:120b' }, { name: 'kimi-k2:cloud', size: 0 }] });
      if (pathOnly === '/api/show') {
        const caps = { 'gemma3:4b': ['completion', 'vision'], 'moondream:latest': ['completion', 'vision'], 'qwen2.5vl:7b': ['completion', 'vision'], 'llama3:8b': ['completion'], 'old-vision:7b': null };
        const name = body && body.model;
        if (name === 'old-vision:7b') return j0(200, { projector_info: { x: 1 }, details: { families: ['llama', 'clip'] } });
        if (!(name in caps) && !sc.knowAll) return j0(404, { error: 'model not found' });
        return j0(200, { capabilities: caps[name] || ['completion', 'vision'] });
      }
      if (pathOnly === '/api/pull') {
        state.pullRequests = (state.pullRequests || 0) + 1;
        if (sc.pullMode === 'error') { res.writeHead(200, { 'content-type': 'application/x-ndjson' }); return res.end(JSON.stringify({ error: sc.pullError || 'pull model manifest: file does not exist' }) + '\n'); }
        if (sc.pullMode === 'no-vision') { state.pulledNoVision = true; }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        let step = 0; const total = 1000; const timer = setInterval(() => {
          if (res.destroyed || res.writableEnded) { clearInterval(timer); return; }
          step++;
          if (step === 1) res.write(JSON.stringify({ status: 'pulling manifest' }) + '\n');
          const done = Math.min(total, step * 100);
          res.write(JSON.stringify({ status: 'pulling aaa', digest: 'sha256:aaa', total, completed: done }) + '\n');
          if (!sc.lateLayer || step >= 6) res.write(JSON.stringify({ status: 'pulling bbb', digest: 'sha256:bbb', total: 500, completed: Math.min(500, (sc.lateLayer ? step - 5 : step) * 50) }) + '\n');
          if (done >= total) { clearInterval(timer); res.write(JSON.stringify({ status: 'success' }) + '\n'); res.end(); }
        }, sc.pullStepMs || 30);
        res.on('close', () => { if (!res.writableEnded) { state.pullAborted = true; clearInterval(timer); } });
        return;
      }
      const json = (code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(obj)); };
      const reply = typeof sc.reply === 'function' ? sc.reply(body) : (sc.reply ?? { verdict: 'ok', reason: 'fine' });
      const wrap = (text, usage = { in: 120, out: 30 }) => isAnthropic
        ? json(200, { id: 'msg_1', type: 'message', role: 'assistant', model: 'mock', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: usage.in, output_tokens: usage.out } })
        : json(200, { id: 'c1', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage: { prompt_tokens: usage.in, completion_tokens: usage.out } });
      const err = (code, type) => isAnthropic ? json(code, { type: 'error', error: { type, message: 'mock' } }, sc.headers) : json(code, { error: { message: 'mock', type } }, sc.headers);
      if (!isAnthropic && body && body.messages) {
        const bad = (m) => j0(400, { error: { message: m, type: 'invalid_request_error' } });
        state.chatBodies = (state.chatBodies || []).concat([body]);
        if (sc.rejectMaxTokens && body.max_tokens !== undefined) return bad("Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.");
        if (sc.rejectAllTokens && (body.max_tokens !== undefined || body.max_completion_tokens !== undefined)) return bad('Unsupported parameter: max_tokens and max_completion_tokens are not supported');
        if (sc.rejectResponseFormat && body.response_format !== undefined) return bad("response_format 'json_object' is not supported by this model");
      }
      switch (sc.mode) {
        case 'ok': return wrap(JSON.stringify(reply));
        case 'fenced': return wrap('Here you go:\n```json\n' + JSON.stringify(reply) + '\n```');
        case 'unauthorized': return err(401, 'authentication_error');
        case 'rate-limit-then-ok':
          if (state.hits <= (sc.times ?? 1)) return err(429, 'rate_limit_error');
          return wrap(JSON.stringify(reply));
        case 'rate-limit': return err(429, 'rate_limit_error');
        case 'server-error': return err(500, 'api_error');
        case 'too-large-status': return err(413, 'request_too_large');
        case 'hang': return; // never answers
        case 'malformed': return wrap('this is not json at all');
        case 'wrong-shape': return wrap(JSON.stringify({ something: 'else' }));
        case 'oversized': return wrap(JSON.stringify({ verdict: 'ok', reason: 'x'.repeat(500000) }));
        case 'bad-body': res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{not json');
        case 'refusal': return isAnthropic
          ? json(200, { id: 'm', type: 'message', role: 'assistant', model: 'mock', stop_reason: 'refusal', content: [], usage: { input_tokens: 1, output_tokens: 0 } })
          : json(200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: null, refusal: 'no' } }] });
        default: return err(500, 'api_error');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    openaiBase: base,           // adapter appends /chat/completions
    anthropicBase: base,        // the SDK appends /v1/messages
    set(scenario) { state.scenario = scenario; state.requests = []; state.hits = 0; state.chatBodies = []; state.pullAborted = false; state.pullRequests = 0; },
    get requests() { return state.requests; },
    get hits() { return state.hits; },
    get chatBodies() { return state.chatBodies || []; },
    get pullAborted() { return !!state.pullAborted; },
    get pullRequests() { return state.pullRequests || 0; },
    async close() { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); },
  };
}
