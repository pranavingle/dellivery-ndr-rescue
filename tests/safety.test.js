const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const { maskText, encrypt, decrypt } = require('../src/safety/pii');
const { createLlm } = require('../src/agent/llm');
const { createTmsClient } = require('../src/tms/client');
const { createMemoryStore } = require('../src/store/memory');
const { TEMPLATES } = require('../src/agent/replies');

test('phone numbers, names, addresses and pincodes are masked', () => {
  const out = maskText('I am Asha Rao, 98765 43210, 12 MG Road Pune 411001, a@b.com', ['Asha Rao', '12 MG Road', 'Pune']);
  for (const secret of ['Asha', '98765', '43210', 'Road', 'Pune', '411001', 'a@b.com']) assert.ok(!out.includes(secret), secret);
});

test('the AI model only ever receives masked text, and only when rules fail', async () => {
  const sent = [];
  const llm = createLlm({
    apiKey: 'k', model: 'm',
    fetchImpl: async (url, options) => {
      sent.push(options.body);
      const text = JSON.stringify({ intent: 'schedule', day_offset: 1, slot: 'evening' });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 10 } }));
    },
  });
  const { start } = setup({ llm });
  const chat = await start();
  const answer = await chat.say('Asha here on 9876543210, whenever the sun goes down next works');
  assert.strictEqual(sent.length, 1);
  assert.ok(!sent[0].includes('Asha') && !sent[0].includes('9876543210'));
  assert.match(answer, /confirm/i);
});

test('no template promises money except the one that refuses it', () => {
  for (const [key, versions] of Object.entries(TEMPLATES)) {
    if (key === 'noPromise') continue;
    for (const text of versions) assert.doesNotMatch(text, /discount|refund|free|cashback|छूट|रिफंड|தள்ளுபடி/i, key);
  }
});

test('TMS client retries 500s and respects the rate limit', async () => {
  let calls = 0;
  const client = createTmsClient({
    baseUrl: 'http://tms.test', apiKey: 'k', store: createMemoryStore(), baseDelayMs: 1, limit: 2, windowMs: 100,
    fetchImpl: async () => {
      calls += 1;
      return calls < 3 ? new Response('{}', { status: 500 }) : new Response('{"ok":1}', { status: 200 });
    },
  });
  const started = Date.now();
  assert.deepStrictEqual(await client.request('GET', '/x'), { ok: 1 });
  assert.strictEqual(calls, 3);
  assert.ok(Date.now() - started >= 90, 'third call had to wait for the window');
});

test('TMS client does not retry a 4xx and walks every page', async () => {
  let calls = 0;
  const client = createTmsClient({
    baseUrl: 'http://tms.test', apiKey: 'k', store: createMemoryStore(), baseDelayMs: 1,
    fetchImpl: async (url) => {
      calls += 1;
      if (url.includes('bad')) return new Response('{"error":{"code":"BAD"}}', { status: 422 });
      const page = Number(new URL(url).searchParams.get('page'));
      return new Response(JSON.stringify({ data: [page], next_page: page < 3 ? page + 1 : null }));
    },
  });
  await assert.rejects(client.request('POST', '/bad', {}), /422/);
  assert.strictEqual(calls, 1);
  const seen = [];
  for await (const item of client.allNdrs()) seen.push(item);
  assert.deepStrictEqual(seen, [1, 2, 3]);
});

test('the stored TMS key is encrypted', () => {
  const sealed = encrypt('tms_secret', 'app');
  assert.ok(!sealed.includes('tms_secret'));
  assert.strictEqual(decrypt(sealed, 'app'), 'tms_secret');
});
