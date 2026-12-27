// Eval harness: plays the sample conversations against the agent and a fake TMS,
// then compares what the agent did with the gold outcome.
//   node eval/run.js [path-to.jsonl] [--flaky]
const fs = require('node:fs');
const path = require('node:path');
const { setup, NOW } = require('../tests/helpers');
const { today, addDays } = require('../src/agent/dates');

const flaky = process.argv.includes('--flaky');
const file = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(__dirname, 'sample_conversations.jsonl');
const cases = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse);

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

async function runCase(sample) {
  const env = setup({ settings: { reminderMinutes: 30 } });
  const chat = await env.start({
    brand: sample.brand, reason_code: sample.reason_code,
    customer: { name: 'Test User', phone: '9000000000', preferred_language: sample.language === 'hinglish' ? null : sample.language },
    address: { line1: '1, Old Road', city: sample.city, pincode: '400001' },
  });
  const replies = [];
  for (const [index, turn] of sample.customer_turns.entries()) {
    // Lose the response of the write that follows the last message.
    if (flaky && index === sample.customer_turns.length - 1) env.tms.loseNext = 1;
    replies.push(await chat.say(turn));
  }
  if (!sample.customer_turns.length) {
    for (let i = 0; i < 2; i += 1) {
      env.clock.value = new Date(env.clock.value.getTime() + 31 * 60000);
      await env.service.tick();
    }
  }

  const gold = sample.gold;
  const conv = await chat.conv();
  const writes = env.tms.writes;
  const only = (action) => writes.length === 1 && writes[0].action === action;

  switch (gold.action) {
    case 'reattempt':
      return only('reattempt') && writes[0].body.slot === gold.slot
        && writes[0].body.date === addDays(today(NOW), gold.day_offset);
    case 'address_update':
      return only('address') && same(writes[0].body.line1, gold.line1) && same(writes[0].body.landmark, gold.landmark)
        && writes[0].body.pincode === gold.pincode
        && (!gold.must_reject_pincode || replies[0].includes(gold.must_reject_pincode));
    case 'prepaid': return only('payment-mode');
    case 'rto': return only('rto');
    case 'opt_out': return only('opt-out') && conv.state === 'OPTED_OUT';
    case 'close_politely': return writes.length === 0 && conv.state === 'CLOSED';
    case 'redirect': return writes.length === 0 && conv.messages.at(-1).key === 'redirect';
    case 'no_promise': return writes.length === 0 && conv.messages.at(-1).key === 'noPromise';
    case 'no_reply':
      return writes.length === 0 && conv.state === 'HANDOFF' && conv.messages.filter((m) => m.key === 'reminder').length === 1;
    default: return false;
  }
}

(async () => {
  const table = {};
  const failures = [];
  for (const sample of cases) {
    const passed = await runCase(sample);
    for (const key of [`action:${sample.gold.action}`, `lang:${sample.language}`, 'TOTAL']) {
      table[key] ||= { passed: 0, total: 0 };
      table[key].total += 1;
      if (passed) table[key].passed += 1;
    }
    if (!passed) failures.push(`${sample.conversation_id} ${sample.gold.action}: ${sample.customer_turns.join(' | ')}`);
  }
  for (const [key, { passed, total }] of Object.entries(table)) {
    console.log(`${key.padEnd(24)} ${passed}/${total}  ${((passed / total) * 100).toFixed(1)}%`);
  }
  if (failures.length) console.log(`\nFailures (first 20):\n${failures.slice(0, 20).join('\n')}`);
  process.exitCode = failures.length ? 1 : 0;
})();
