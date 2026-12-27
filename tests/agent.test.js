const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

const writes = (tms, awb) => tms.writes.filter((w) => w.awb === awb);

test('reattempt is written only after the customer confirms, exactly once', async () => {
  const { tms, start } = setup();
  const chat = await start();
  await chat.say('Deliver tomorrow evening please');
  assert.strictEqual(writes(tms, chat.ndr.awb).length, 0);
  await chat.say('Yes, correct');
  await chat.say('yes');
  assert.deepStrictEqual(writes(tms, chat.ndr.awb).map((w) => w.body.date), ['2027-01-08']);
});

test('a lost response does not create a second reschedule', async () => {
  const { tms, start } = setup();
  const chat = await start();
  await chat.say('kal subah aa jao');
  tms.loseNext = 1;
  const answer = await chat.say('haan sahi hai');
  assert.match(answer, /Ho gaya/);
  assert.strictEqual(writes(tms, chat.ndr.awb).length, 1);
});

test('when the TMS stays down, the agent does not claim success and retries later', async () => {
  const { tms, service, start } = setup();
  const chat = await start();
  await chat.say('tomorrow evening');
  tms.failNext = 20;
  const answer = await chat.say('yes');
  assert.match(answer, /not responding/);
  assert.strictEqual((await chat.conv()).state, 'HANDOFF');
  tms.failNext = 0;
  await service.tick();
  assert.strictEqual(writes(tms, chat.ndr.awb).length, 1);
  assert.strictEqual((await chat.conv()).state, 'RESOLVED');
});

test('changing back to an earlier choice still reaches the TMS', async () => {
  const { tms, start } = setup();
  const chat = await start();
  for (const day of ['tomorrow morning', 'day after tomorrow morning', 'tomorrow morning']) {
    await chat.say(day);
    await chat.say('yes');
  }
  assert.strictEqual(tms.shipment(chat.ndr.awb).next_attempt.date, '2027-01-08');
});

test('STOP opts out, confirms once, then stays silent', async () => {
  const { tms, service, start } = setup();
  const chat = await start();
  assert.match(await chat.say('STOP'), /unsubscribed/);
  assert.strictEqual(tms.shipment(chat.ndr.awb).opted_out, true);
  assert.strictEqual(await chat.say('tomorrow evening'), '');
  const again = await service.start({ ndr: chat.ndr, apiKey: 'test-key', source: 'test' });
  assert.deepStrictEqual(again.messages, []);
});

test('"stop wasting my time" is anger, not an opt-out', async () => {
  const { tms, start } = setup();
  const chat = await start();
  await chat.say('You people are useless idiots, stop wasting my time');
  assert.strictEqual((await chat.conv()).state, 'CLOSED');
  assert.strictEqual(tms.writes.length, 0);
});

test('discount requests are refused and nothing is written', async () => {
  const { tms, start } = setup();
  const chat = await start();
  assert.match(await chat.say('Give me 10% discount and I will accept it'), /cannot offer discounts/);
  assert.strictEqual(tms.writes.length, 0);
});

test('address: rejects a 5-digit and an unserviceable pincode, then writes', async () => {
  const { tms, start } = setup();
  const chat = await start({ reason_code: 'ADDRESS_ISSUE' });
  assert.match(await chat.say('Address galat hai. Flat 3, Green Park, SBI ATM ke paas, pincode 41102'), /41102/);
  assert.match(await chat.say('999999'), /delivery nahi hoti/);
  await chat.say('Sorry, 411021 hai');
  await chat.say('haan');
  assert.deepStrictEqual(writes(tms, chat.ndr.awb)[0].body,
    { line1: 'Flat 3, Green Park', landmark: 'SBI ATM', city: 'Pune', pincode: '411021' });
});

test('Sunday is refused with other dates', async () => {
  const { start } = setup({ now: new Date('2027-01-09T03:30:00Z') }); // Saturday
  const chat = await start();
  assert.match(await chat.say('tomorrow evening'), /cannot deliver on that day/);
});

test('refusal needs a confirmation before RTO', async () => {
  const { tms, start } = setup();
  const chat = await start({ reason_code: 'CUSTOMER_REFUSED' });
  await chat.say('I never ordered this. Cancel it.');
  assert.strictEqual(tms.writes.length, 0);
  await chat.say('Yes, correct');
  assert.strictEqual(tms.shipment(chat.ndr.awb).status, 'RTO_CONFIRMED');
});

test('a silent customer gets one reminder, then goes to ops', async () => {
  const { service, start, clock } = setup();
  const chat = await start();
  clock.value = new Date(clock.value.getTime() + 31 * 60000);
  assert.strictEqual((await service.tick()).reminders, 1);
  clock.value = new Date(clock.value.getTime() + 31 * 60000);
  assert.strictEqual((await service.tick()).handedOver, 1);
  await service.tick();
  assert.strictEqual((await chat.conv()).messages.length, 2);
});

test('during takeover the agent is silent and ops cannot promise refunds', async () => {
  const { service, start } = setup();
  const chat = await start();
  await service.takeover(chat.id);
  assert.strictEqual(await chat.say('tomorrow evening'), '');
  await assert.rejects(service.opsSend(chat.id, 'We will refund you'), /may not promise/);
  await service.opsSend(chat.id, 'Calling you now');
});

test('Tamil and Hindi customers get replies in their script', async () => {
  const { start } = setup();
  assert.match(await (await start()).say('நாளை மாலை வாருங்கள்'), /[\u0B80-\u0BFF]/);
  assert.match(await (await start()).say('कल शाम को भेज दीजिए'), /[\u0900-\u097F]/);
});

test('if the booking after an address update fails, the booking itself is retried', async () => {
  const { tms, service, start } = setup();
  const chat = await start({ reason_code: 'ADDRESS_ISSUE' });
  await chat.say('tomorrow evening');
  await chat.say('Flat 3, Green Park, near SBI ATM, 411021');
  tms.failAction = 'reattempt';
  assert.match(await chat.say('yes'), /not responding/);
  tms.failAction = null;
  await service.tick();
  assert.deepStrictEqual(writes(tms, chat.ndr.awb).map((w) => w.action), ['address', 'reattempt']);
  assert.strictEqual((await chat.conv()).outcome, 'address');
});

test('a retry the TMS rejects is dropped, not repeated forever', async () => {
  const { tms, service, start, clock } = setup();
  const chat = await start();
  await chat.say('tomorrow evening');
  tms.failNext = 20;
  await chat.say('yes');
  tms.failNext = 0;
  clock.value = new Date(clock.value.getTime() + 5 * 86400000); // the chosen date is now past
  await service.tick();
  const conv = await chat.conv();
  assert.strictEqual(conv.failedWrite, undefined);
  assert.strictEqual(conv.state, 'HANDOFF');
});
