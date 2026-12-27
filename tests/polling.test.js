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
