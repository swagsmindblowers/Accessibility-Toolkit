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
      const json = (code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(obj)); };
      const reply = typeof sc.reply === 'function' ? sc.reply(body) : (sc.reply ?? { verdict: 'ok', reason: 'fine' });
      const wrap = (text, usage = { in: 120, out: 30 }) => isAnthropic
        ? json(200, { id: 'msg_1', type: 'message', role: 'assistant', model: 'mock', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: usage.in, output_tokens: usage.out } })
        : json(200, { id: 'c1', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage: { prompt_tokens: usage.in, completion_tokens: usage.out } });
      const err = (code, type) => isAnthropic ? json(code, { type: 'error', error: { type, message: 'mock' } }, sc.headers) : json(code, { error: { message: 'mock', type } }, sc.headers);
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
    set(scenario) { state.scenario = scenario; state.requests = []; state.hits = 0; },
    get requests() { return state.requests; },
    get hits() { return state.hits; },
    async close() { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); },
  };
}
