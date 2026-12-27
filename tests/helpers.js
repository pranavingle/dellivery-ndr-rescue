process.env.QUIET = 'true';
const { createService } = require('../src/service');
const { createMemoryStore } = require('../src/store/memory');
const { createFakeTms } = require('./fake-tms');

// Thursday 7 Jan 2027, 09:00 India time: the next three days have no Sunday before +3.
const NOW = new Date('2027-01-07T03:30:00Z');

let counter = 0;
function makeNdr(overrides = {}) {
  counter += 1;
  return {
    ndr_id: `NDR${counter}`, awb: `AWB${counter}`, brand: 'Plum', reason_code: 'CUSTOMER_NOT_REACHABLE',
    courier_remark: 'no answer', cod_amount: 499, items: [{ name: 'Kurta' }],
    customer: { name: 'Asha Rao', phone: `90000${String(counter).padStart(5, '0')}`, preferred_language: null },
    address: { line1: '1, MG Road', city: 'Pune', pincode: '411001' },
    ...overrides,
  };
}

function setup({ llm = null, now = NOW, settings = {} } = {}) {
  const clock = { value: now };
  const tms = createFakeTms({ now: () => clock.value });
  const store = createMemoryStore();
  const service = createService({
    store, llm, fetchImpl: tms.fetch, now: () => clock.value,
    tmsOptions: { baseDelayMs: 1, limit: 100000 },
    settings: { tmsBaseUrl: 'http://tms.test', appSecret: 'test-secret', reminderMinutes: 30, ...settings },
  });
  async function start(overrides) {
    const ndr = makeNdr(overrides);
    tms.addNdr(ndr);
    const result = await service.start({ ndr, apiKey: 'test-key', source: 'test' });
    const say = async (text) => (await service.incoming(result.conversation_id, text)).map((m) => m.text).join('\n');
    return { ndr, id: result.conversation_id, opening: result.messages, say, conv: () => service.load(result.conversation_id) };
  }
  return { tms, store, service, start, clock };
}

module.exports = { setup, makeNdr, NOW };
