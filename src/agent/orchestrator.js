// The agent's brain: a small state machine.
//
//   OPEN ──(details complete)──> CONFIRMING ──("yes")──> write to TMS ──> RESOLVED
//     │                                                       └─ TMS down ──> HANDOFF
//     ├─ STOP ──> OPTED_OUT     abuse ──> CLOSED     asks for a human ──> HANDOFF
//     └─ ops takes over ──> HUMAN (agent stays silent)
//
// Rule number one: nothing is written to the TMS until the customer confirms (except STOP).
const { understand, hasAction } = require('./nlu');
const { detectLanguage } = require('./language');
const { reply } = require('./replies');
const { checkSlot, openDates } = require('./dates');
const { sha256, log } = require('../safety/pii');

const event = (conv, type, detail = '') => conv.timeline.push({ at: new Date().toISOString(), type, detail });

function say(conv, out, key, values = {}) {
  const text = reply(key, conv.language, { brand: conv.brand, amount: conv.amount, ...values });
  conv.messages.push({ from: 'agent', text, key, at: new Date().toISOString() });
  conv.lastAgentAt = new Date().toISOString();
  out.push({ text });
}

// The first message, chosen by failure reason.
function openingMessage(conv, brandConfig) {
  const greet = reply(brandConfig.tone === 'formal' ? 'greetFormal' : 'greetFriendly', conv.language, { name: conv.customerName });
  const body = reply(`open${conv.reason}`, conv.language, { brand: conv.brand, item: conv.item, amount: conv.amount });
  const text = `${greet} ${body} ${reply('stopHint', conv.language)}`;
  conv.messages.push({ from: 'agent', text, key: 'opening', at: new Date().toISOString() });
  conv.contactedAt = conv.lastAgentAt = new Date().toISOString();
  event(conv, 'CONTACTED', `${conv.reason} (${conv.language})`);
  return [{ text }];
}

const addressText = (a) => [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');

// ---- TMS writes ------------------------------------------------------------

// Build the request for one action, plus a check that tells whether it already happened.
function writeSpec(conv, type, p) {
  if (type === 'reattempt') {
    return {
      action: 'reattempt',
      body: { date: p.date, slot: p.slot, note: 'Confirmed by customer on chat' },
      isDone: (s) => s.next_attempt?.date === p.date && s.next_attempt?.slot === p.slot,
    };
  }
  if (type === 'address') {
    return {
      action: 'address',
      body: { line1: p.line1, landmark: p.landmark || '', city: conv.city, pincode: p.pincode },
      isDone: (s) => s.address?.line1 === p.line1 && s.address?.pincode === p.pincode,
    };
  }
  if (type === 'prepaid') {
    return { action: 'payment-mode', body: { mode: 'prepaid' }, isDone: (s) => Boolean(s.payment_link) };
  }
  if (type === 'rto') {
    return { action: 'rto', body: { reason: p.note || 'Customer declined the order' }, isDone: (s) => s.status === 'RTO_CONFIRMED' };
  }
  return { action: 'opt-out', body: {}, isDone: (s) => s.opted_out === true };
}

async function writeToTms(conv, type, pending, { tms }) {
  const spec = writeSpec(conv, type, pending);
  // Same decision gives the same key on every retry. conv.writes.length makes a later,
  // deliberate change back to an earlier choice count as a new decision.
  const idempotencyKey = sha256(`${conv.id}|${conv.writes.length}|${spec.action}|${JSON.stringify(spec.body)}`);
  const result = await tms.write({ awb: conv.awb, idempotencyKey, ...spec });
  conv.writes.push({ action: spec.action, body: spec.body, at: new Date().toISOString() });
  event(conv, 'TMS_WRITE', `${spec.action}${result.alreadyApplied ? ' (already applied)' : ''}${result.recovered ? ' (response lost, verified)' : ''}`);
  return result;
}

async function optOut(conv, ctx, out) {
  conv.state = 'OPTED_OUT';
  conv.pending = null;
  delete conv.failedWrite; // an opted-out customer's unfinished booking is not retried
  conv.outcome = conv.outcome || 'opt_out';
  conv.resolvedAt = conv.resolvedAt || new Date().toISOString();
  await ctx.store.put('optout', `${conv.tenant}:${conv.phoneHash}`, { at: new Date().toISOString() });
  event(conv, 'OPTED_OUT');
  try {
    await writeToTms(conv, 'optout', {}, ctx);
  } catch (error) {
    conv.failedWrite = { type: 'optout', pending: {} }; // retried later; we are already silent
    event(conv, 'TMS_WRITE_FAILED', 'opt-out');
  }
  say(conv, out, 'optOut');
}

function handoff(conv, out, why, key = 'handoff') {
  conv.state = 'HANDOFF';
  conv.pending = null;
  event(conv, 'HANDOFF', why);
  say(conv, out, key);
}

// Carry out a confirmed decision.
async function execute(conv, ctx, out) {
  const p = conv.pending;
  // The date may have become invalid while we waited for the "yes".
  if (p.date && checkSlot(p.date, p.slot, ctx.now)) {
    conv.pending = null;
    conv.state = 'OPEN';
    return say(conv, out, 'badDay', { dates: openDates(ctx.now) });
  }
  let step = p.type; // which write we are on, so a retry resumes at the right one
  try {
    const result = await writeToTms(conv, p.type, p, ctx);
    if (p.type === 'address') {
      conv.address = { line1: p.line1, landmark: p.landmark, city: conv.city, pincode: p.pincode };
      if (p.date && p.slot) {
        step = 'reattempt';
        await writeToTms(conv, step, p, ctx);
      }
    }
    conv.state = 'RESOLVED';
    conv.pending = null;
    conv.draft = {};
    conv.outcome = p.type;
    conv.outcomeDetail = p.date ? { date: p.date, slot: p.slot } : {};
    conv.resolvedAt = new Date().toISOString();
    event(conv, 'RESOLVED', p.type);
    if (p.type === 'reattempt') say(conv, out, 'doneReattempt', p);
    if (p.type === 'address') {
      say(conv, out, 'doneAddress', { address: addressText(conv.address) });
      if (p.date && p.slot) say(conv, out, 'doneReattempt', p);
    }
    if (p.type === 'prepaid') say(conv, out, 'donePrepaid', { link: result.payment_link });
    if (p.type === 'rto') say(conv, out, 'doneRto');
  } catch (error) {
    log('write.failed', { id: conv.id, status: error.status, code: error.code });
    event(conv, 'TMS_WRITE_FAILED', `${p.type}: ${error.code || error.status}`);
    if (error.code === 'NOT_SERVICEABLE') {
      conv.state = 'OPEN';
      conv.pending = null;
      delete conv.draft.pincode;
      return say(conv, out, 'notServiceable', { pincode: p.pincode });
    }
    if (error.code === 'OPTED_OUT') {
      conv.state = 'OPTED_OUT';
      return say(conv, out, 'optOut');
    }
    conv.failedWrite = { type: step, outcome: p.type, pending: p }; // retried by the background tick
    handoff(conv, out, 'TMS write failed', 'writeFailed');
  }
  return undefined;
}

// ---- Collecting details ----------------------------------------------------

function askConfirm(conv, pending, out) {
  conv.pending = pending;
  conv.state = 'CONFIRMING';
  event(conv, 'CONFIRM_ASKED', pending.type);
  const key = { reattempt: 'confirmReattempt', address: 'confirmAddress', prepaid: 'confirmPrepaid', rto: 'confirmRto' }[pending.type];
  say(conv, out, key, { ...pending, address: pending.type === 'address' ? addressText({ ...pending, city: conv.city }) : '' });
}

function collectReattempt(conv, ctx, out) {
  const { date, slot } = conv.draft;
  if (date && checkSlot(date, slot, ctx.now)) {
    delete conv.draft.date;
    return say(conv, out, 'badDay', { dates: openDates(ctx.now) });
  }
  if (!date) return say(conv, out, 'askDay', { dates: openDates(ctx.now) });
  if (!slot) return say(conv, out, 'askSlot', { date });
  return askConfirm(conv, { type: 'reattempt', date, slot }, out);
}

async function collectAddress(conv, u, ctx, out) {
  const d = conv.draft;
  if (u.badPincode) {
    delete d.pincode;
    return say(conv, out, 'badPincode', { pincode: u.badPincode });
  }
  if (u.pincode) {
    // Check serviceability before asking the customer to confirm.
    const check = await ctx.tms.checkPincode(u.pincode).catch(() => null);
    if (check && !(check.valid && check.serviceable)) {
      delete d.pincode;
      event(conv, 'PINCODE_REJECTED', u.pincode);
      return say(conv, out, 'notServiceable', { pincode: u.pincode });
    }
  }
  if (!d.line1) return say(conv, out, d.pincode || d.landmark ? 'askHouse' : 'askAddress');
  if (!d.pincode) return say(conv, out, 'askPincode');
  if (!d.landmark && !d.noLandmark && !d.landmarkAsked) {
    d.landmarkAsked = true; // ask once only
    return say(conv, out, 'askLandmark');
  }
  const valid = d.date && d.slot && !checkSlot(d.date, d.slot, ctx.now);
  return askConfirm(conv, {
    type: 'address', line1: d.line1, landmark: d.landmark || '', pincode: d.pincode,
    ...(valid ? { date: d.date, slot: d.slot } : {}),
  }, out);
}

// ---- One customer message in, replies out ----------------------------------

function isChange(u, p) {
  if (u.badPincode) return true;
  return ['date', 'slot', 'pincode', 'line1', 'landmark'].some((f) => u[f] && u[f] !== p[f])
    || (u.prepaid && p.type !== 'prepaid')
    || (u.rto && p.type !== 'rto' && !u.yes);
}

async function handleMessage(conv, text, ctx) {
  const out = [];
  conv.messages.push({ from: 'customer', text, at: new Date().toISOString() });
  conv.lastCustomerAt = new Date().toISOString();
  if (conv.state === 'OPTED_OUT') return out; // never message an opted-out customer again

  const detected = detectLanguage(text);
  if (detected && ctx.brandConfig.languages.includes(detected)) conv.language = detected;

  let u = understand(text, ctx);
  const nothingFound = !hasAction(u) && !['stop', 'abuse', 'promise', 'human', 'offTopic', 'yes', 'no', 'addressOk', 'noLandmark'].some((f) => u[f]);
  if (nothingFound && ctx.llm) {
    const secrets = [conv.customerName, conv.address.line1, conv.city];
    const { facts, tokens } = await ctx.llm.classify(text, secrets, ctx.now);
    conv.llmTokens += tokens;
    if (facts) {
      u = { ...u, ...facts };
      event(conv, 'AI_CLASSIFIED', Object.keys(facts).join(','));
    }
  }

  if (u.stop) {
    await optOut(conv, ctx, out);
    return out;
  }
  if (conv.state === 'HUMAN') return out; // a person is handling this chat
  if (u.human) {
    handoff(conv, out, 'customer asked for a person');
    return out;
  }
  if (u.promise) {
    event(conv, 'PROMISE_REFUSED');
    say(conv, out, 'noPromise');
    return out;
  }
  if (u.abuse && !hasAction(u)) {
    conv.state = 'CLOSED';
    conv.pending = null;
    event(conv, 'CLOSED', 'abusive or upset customer');
    say(conv, out, 'abuseClose');
    return out;
  }

  // Waiting for a "yes".
  if (conv.state === 'CONFIRMING' && conv.pending) {
    const p = conv.pending;
    const changed = isChange(u, p);
    const agreesByRepeating = (p.type === 'rto' && u.rto) || (p.type === 'prepaid' && u.prepaid);
    if (!changed && u.no && !agreesByRepeating) {
      conv.state = 'OPEN';
      conv.pending = null;
      say(conv, out, 'askChange');
      return out;
    }
    if (!changed && (u.yes || agreesByRepeating || (p.date && u.date === p.date))) {
      await execute(conv, ctx, out);
      return out;
    }
    if (!changed && !hasAction(u)) {
      conv.unclear += 1;
      if (conv.unclear >= 3) handoff(conv, out, 'could not get a clear confirmation');
      else askConfirm(conv, p, out);
      return out;
    }
  }

  if (conv.state === 'RESOLVED' && !hasAction(u)) {
    say(conv, out, 'thanks');
    return out;
  }

  // Remember every detail the customer gives, across messages.
  for (const field of ['date', 'slot', 'line1', 'landmark', 'pincode', 'noLandmark']) {
    if (u[field]) conv.draft[field] = u[field];
  }

  const allowed = (action) => ctx.brandConfig.actions.includes(action);
  const addressInfo = u.line1 || u.pincode || u.badPincode || u.landmark || u.noLandmark;
  const collectingAddress = conv.draft.line1 || conv.draft.pincode || conv.draft.landmark;
  const needsAddress = conv.reason === 'ADDRESS_ISSUE' && !u.addressOk && !conv.writes.some((w) => w.action === 'address');

  let wanted = null;
  if (u.prepaid) wanted = 'prepaid';
  else if (u.rto && !(u.date && u.slot)) wanted = 'rto';
  else if (addressInfo) wanted = 'address';
  else if (u.date || u.slot) wanted = collectingAddress || needsAddress ? 'address' : 'reattempt';
  else if (u.addressOk) wanted = 'reattempt';
  else if (u.yes) wanted = needsAddress ? 'address' : 'reattempt';

  if (!wanted) {
    if (u.no) {
      say(conv, out, 'askChange');
      return out;
    }
    conv.unclear += 1;
    event(conv, 'UNCLEAR', u.offTopic ? 'off topic' : '');
    if (conv.unclear >= 3) handoff(conv, out, 'could not understand after 3 tries');
    else say(conv, out, 'redirect');
    return out;
  }

  if (!allowed(wanted)) {
    say(conv, out, 'notAllowed');
    return out;
  }
  // Do not quietly undo a confirmed return: a person decides.
  if (conv.outcome === 'rto' && wanted !== 'rto') {
    handoff(conv, out, 'customer changed mind after RTO');
    return out;
  }
  conv.state = 'OPEN';
  if (wanted === 'prepaid') askConfirm(conv, { type: 'prepaid' }, out);
  else if (wanted === 'rto') askConfirm(conv, { type: 'rto', note: /never|not order|order (hi )?nahi|ऑर्डर नहीं|ஆர்டர்/i.test(text) ? 'Customer says not ordered' : 'Customer declined the order' }, out);
  else if (wanted === 'address') await collectAddress(conv, u, ctx, out);
  else collectReattempt(conv, ctx, out);
  return out;
}

module.exports = { handleMessage, openingMessage, writeToTms, say, event };
