// Fake Anthropic + Airtable for local work on the MARS FAQ assistant. No real API is called.
// Start it with tools/faq-bot/dev.sh. Every request it receives is appended to requests.jsonl.
// A question containing FAIL500 or REFUSE triggers those failures; AIRTABLE_DOWN=1 fails the log.
import http from 'node:http'; import fs from 'node:fs';
const log = new URL('./requests.jsonl', import.meta.url).pathname;
http.createServer((req, res) => { let b=''; req.on('data', c => b+=c); req.on('end', () => {
  const body = b ? JSON.parse(b) : null;
  fs.appendFileSync(log, JSON.stringify({ url: req.url, headers: req.headers, body }) + '\n');
  res.setHeader('content-type','application/json');
  if (req.url === '/v1/messages') {
    const last = body.messages.at(-1).content;
    if (last.includes('FAIL500')) { res.statusCode = 500; return res.end('{"error":"boom"}'); }
    if (last.includes('REFUSE')) return res.end(JSON.stringify({ model: body.model, stop_reason: 'refusal', content: [], usage: {} }));
    if (body.stream) return streamReply(res, body);
    return res.end(JSON.stringify({ model: body.model, stop_reason: 'end_turn', content: [{type:'thinking',thinking:''},{ type:'text', text: sample(body) + `\n\n(stub answer #${body.messages.length} from ${body.model})` }], usage: { input_tokens: 5, cache_read_input_tokens: 11000, output_tokens: 40 } }));
  }
  if (req.url.startsWith('/v0/')) { if (process.env.AIRTABLE_DOWN) { res.statusCode = 503; return res.end('{}'); } return res.end('{"records":[{"id":"rec1"}]}'); }
  res.statusCode = 404; res.end('{}');
}); }).listen(process.env.STUB_PORT || 8799, () => console.log('stub on ' + (process.env.STUB_PORT || 8799)));

// The same answer in Anthropic's streaming format, a few words at a time.
async function streamReply(res, body) {
  const text = sample(body) + `\n\n(stub answer #${body.messages.length} from ${body.model})`;
  res.setHeader('content-type', 'text/event-stream');
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const usage = { input_tokens: 5, cache_read_input_tokens: 11000, cache_creation_input_tokens: 0, output_tokens: 1 };
  send('message_start', { message: { id: 'msg_stub', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
  await new Promise(r => setTimeout(r, 700));
  send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  for (const piece of text.match(/\s*\S+\s*\S*\s*\S*/g)) {
    send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: piece } });
    await new Promise(r => setTimeout(r, 60));
  }
  send('content_block_stop', { index: 0 });
  send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } });
  send('message_stop', {});
  res.end();
}

function sample(body) {
  const n = body.messages.length;
  if (n % 4 === 3) return 'The FAQ does not cover that yet. If you tick the box under this answer, the MARS team will see your question.';
  return 'Usually not. The mentor FAQ ("Am I compensated?") says most mentors have preferred that the money go to their fellows.\n\nA few related points:\n- Fellows have their big-ticket travel, visa costs and lodging covered.\n- If compensation is a make-or-break consideration for an exceptional mentor, the team would consider an exception.\n\nThis describes earlier rounds, so it may change for MARS VI.';
}
