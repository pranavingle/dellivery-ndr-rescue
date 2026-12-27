const test = require('node:test');
const assert = require('node:assert');
const { setup, makeNdr, NOW } = require('./helpers');

test('automatic polling starts only failures from the last hour, and only once', async () => {
  const { tms, service } = setup();
  const at = (minutesAgo) => new Date(NOW.getTime() - minutesAgo * 60000).toISOString();
  for (const minutesAgo of [600, 90, 10]) tms.addNdr(makeNdr({ attempted_at: at(minutesAgo) }));
  assert.deepStrictEqual(await service.pollRecent({ apiKey: 'test-key' }), { started: 1 });
  assert.deepStrictEqual(await service.pollRecent({ apiKey: 'test-key' }), { started: 0 });
});

test('webhook and polling leave demo NDRs to the demo page, so there is one chat', async () => {
  const { tms, service } = setup();
  const ndr = makeNdr({ attempted_at: NOW.toISOString(), customer: { name: 'Demo Customer', phone: '9000000001' } });
  tms.addNdr(ndr);
  assert.strictEqual(await service.startOnce({ ndr, apiKey: 'test-key', source: 'webhook' }), null);
  assert.deepStrictEqual(await service.pollRecent({ apiKey: 'test-key' }), { started: 0 });
  await service.start({ ndr, apiKey: 'test-key', source: 'demo' });
  assert.strictEqual((await service.list()).length, 1);
});
