// Ties the pieces together: create conversations, save them, lock them, remind, report.
const crypto = require('node:crypto');
const config = require('./config');
const { createTmsClient } = require('./tms/client');
const { handleMessage, openingMessage, writeToTms, say, event } = require('./agent/orchestrator');
const { createLlm } = require('./agent/llm');
const { getBrandConfig } = require('./brands');
const { sha256, maskPhone, encrypt, decrypt, log } = require('./safety/pii');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Customer name of the NDRs made by the public demo page. The demo starts its own chat.
const DEMO_CUSTOMER = 'Demo Customer';

const RESCUED = ['reattempt', 'address', 'prepaid'];
// Assumed prices, shown in the console so finance can change them.
const COST = { messagePerConversationInr: 0.15, llmPerMillionTokensInr: 60 };

function createService({ store, fetchImpl = fetch, llm, now = () => new Date(), tmsOptions = {}, settings = config }) {
  const ai = llm !== undefined ? llm : createLlm({ apiKey: settings.geminiApiKey, model: settings.llmModel });
  const clients = new Map();

  const tenantOf = (apiKey) => sha256(apiKey).slice(0, 16);

  function tmsFor(apiKey) {
    if (!apiKey) throw new HttpError(500, 'No TMS API key configured');
    if (!clients.has(apiKey)) {
      clients.set(apiKey, createTmsClient({ baseUrl: settings.tmsBaseUrl, apiKey, store, fetchImpl, ...tmsOptions }));
    }
    return clients.get(apiKey);
  }
  const tmsOf = (conv) => tmsFor(decrypt(conv.apiKeyEnc, settings.appSecret));

  const save = async (conv) => {
    conv.updatedAt = now().toISOString();
    await store.put('conv', conv.id, conv);
  };

  async function load(id) {
    const conv = await store.get('conv', String(id));
    if (!conv) throw new HttpError(404, 'Conversation not found');
    return conv;
  }

  // Only one request at a time may change a conversation (double taps, webhook retries).
  async function withLock(id, work) {
    const key = `conv:${id}`;
    for (let tries = 0; !(await store.lock(key, 120000)); tries += 1) {
      if (tries > 120) throw new HttpError(409, 'Conversation is busy');
      await new Promise((r) => setTimeout(r, 250));
    }
    try {
      const conv = await load(id);
      const result = await work(conv);
      await save(conv);
      return result;
    } finally {
      await store.unlock(key);
    }
  }

  const contextFor = async (conv) => ({
    tms: tmsOf(conv), store, llm: ai, now: now(),
    brandConfig: await getBrandConfig(store, conv.brand),
  });

  // Start the conversation for one NDR.
  async function start({ ndr, apiKey, source }) {
    const tms = tmsFor(apiKey);
    const tenant = tenantOf(apiKey);
    const phoneHash = sha256(ndr.customer.phone);
    const shipment = await tms.getShipment(ndr.awb).catch(() => null);
    const optedOut = shipment?.opted_out || Boolean(await store.get('optout', `${tenant}:${phoneHash}`));
    const brandConfig = await getBrandConfig(store, ndr.brand);
    const preferred = ndr.customer.preferred_language || 'en';

    const conv = {
      id: crypto.randomUUID(), tenant, source, apiKeyEnc: encrypt(apiKey, settings.appSecret),
      createdAt: now().toISOString(), awb: ndr.awb, ndrId: ndr.ndr_id, brand: ndr.brand,
      reason: ndr.reason_code, item: ndr.items?.[0]?.name || 'item', amount: ndr.cod_amount,
      city: ndr.address.city, address: ndr.address, customerName: ndr.customer.name,
      phoneMasked: maskPhone(ndr.customer.phone), phoneHash,
      language: brandConfig.languages.includes(preferred) ? preferred : brandConfig.languages[0],
      state: 'OPEN', pending: null, draft: {}, messages: [], timeline: [], writes: [],
      outcome: null, unclear: 0, llmTokens: 0, reminderSent: false,
    };
    event(conv, 'NDR_RECEIVED', `${ndr.reason_code}: ${ndr.courier_remark}`);

    let messages = [];
    if (optedOut) {
      conv.state = 'OPTED_OUT';
      event(conv, 'NOT_CONTACTED', 'customer had opted out');
    } else {
      messages = openingMessage(conv, brandConfig);
    }
    await save(conv);
    await store.put('ndr', `${tenant}:${ndr.ndr_id}`, { conversationId: conv.id });
    log('conversation.started', { id: conv.id, awb: conv.awb, reason: conv.reason });
    return { conversation_id: conv.id, messages };
  }

  async function startByAwb({ awb, apiKey, source }) {
    const ndr = await tmsFor(apiKey).getNdr(awb);
    if (!ndr) throw new HttpError(404, 'No NDR for that AWB');
    return start({ ndr, apiKey, source });
  }

  // Start only if this NDR has no conversation yet (webhook and polling can both see it).
  async function startOnce({ ndr, apiKey, source }) {
    // The webhook can arrive while the demo is still saving its chat, so never start a second one.
    if (ndr.customer.name === DEMO_CUSTOMER) return null;
    const key = `ndr:${tenantOf(apiKey)}:${ndr.ndr_id}`;
    if (!(await store.lock(key, 60000))) return null;
    try {
      if (await store.get('ndr', `${tenantOf(apiKey)}:${ndr.ndr_id}`)) return null;
      return await start({ ndr, apiKey, source });
    } finally {
      await store.unlock(key);
    }
  }

  // Poll the NDR feed (the TMS webhook drops events, so polling is the safety net).
  // Walks pages until it has started `max` new conversations (or read `maxPages` pages).
  async function syncNdrs({ apiKey, page = 1, max = 5, maxPages = 4 }) {
    let started = 0;
    let total = 0;
    let next = page;
    for (let read = 0; next && read < maxPages && started < max; read += 1) {
      const result = await tmsFor(apiKey).listNdrPage(next, 50);
      total = result.total;
      for (const ndr of result.data) {
        if (started >= max) break;
        if (await startOnce({ ndr, apiKey, source: 'poll' })) started += 1;
      }
      next = result.next_page;
    }
    return { started, total, nextPage: next };
  }

  // Automatic polling: pick up failures from the last hour only. New ones are added at the
  // end of the feed, so read the last two pages. Older backlog is started by ops ("Poll TMS").
  async function pollRecent({ apiKey, max = 3, minutes = 60 }) {
    const tms = tmsFor(apiKey);
    const lastPage = Math.max(1, Math.ceil((await tms.listNdrPage(1, 50)).total / 50));
    let started = 0;
    for (let page = lastPage; page >= Math.max(1, lastPage - 1) && started < max; page -= 1) {
      const { data } = await tms.listNdrPage(page, 50);
      for (const ndr of [...data].reverse()) {
        if (started >= max) break;
        if (now() - new Date(ndr.attempted_at) > minutes * 60000) continue;
        if (await startOnce({ ndr, apiKey, source: 'poll' })) started += 1;
      }
    }
    return { started };
  }

  const incoming = (id, text) => withLock(id, async (conv) => handleMessage(conv, text, await contextFor(conv)));

  // ---- Ops actions ----
  const takeover = (id) => withLock(id, async (conv) => {
    if (conv.state === 'OPTED_OUT') throw new HttpError(409, 'Customer opted out');
    conv.state = 'HUMAN';
    conv.pending = null;
    event(conv, 'TAKEOVER', 'ops took over');
  });

  const release = (id) => withLock(id, async (conv) => {
    if (conv.state !== 'HUMAN') throw new HttpError(409, 'Not in takeover');
    conv.state = 'OPEN';
    event(conv, 'RELEASED', 'returned to the agent');
  });

  const opsSend = (id, text) => withLock(id, async (conv) => {
    if (conv.state === 'OPTED_OUT') throw new HttpError(409, 'Customer opted out; no messages allowed');
    if (conv.state !== 'HUMAN') throw new HttpError(409, 'Take over the chat first');
    if (/discount|refund|cash ?back|free delivery|% ?off|छूट|रिफंड|தள்ளுபடி/i.test(text)) {
      throw new HttpError(400, 'Messages may not promise refunds, discounts or free delivery');
    }
    conv.messages.push({ from: 'ops', text, at: now().toISOString() });
    conv.lastAgentAt = now().toISOString();
  });

  // ---- Background work: reminders, silent customers, failed writes ----
  async function tick() {
    const done = { reminders: 0, handedOver: 0, retried: 0 };
    const waitMs = settings.reminderMinutes * 60000;
    for (const item of await store.list('conv', 500)) {
      const quiet = now() - new Date(item.lastAgentAt || item.createdAt) >= waitMs;
      const silent = quiet && item.state === 'OPEN' && !item.lastCustomerAt;
      if (!silent && !item.failedWrite) continue;
      await withLock(item.id, async (conv) => {
        if (conv.failedWrite) {
          try {
            await writeToTms(conv, conv.failedWrite.type, conv.failedWrite.pending, await contextFor(conv));
            if (conv.failedWrite.type !== 'optout') {
              conv.outcome = conv.failedWrite.outcome;
              conv.state = 'RESOLVED';
              conv.resolvedAt = now().toISOString();
            }
            delete conv.failedWrite;
            done.retried += 1;
          } catch (error) {
            event(conv, 'TMS_WRITE_FAILED', `retry: ${error.code || error.status}`);
            // The TMS rejected it (for example the date has passed): retrying cannot help.
            if (error.status >= 400 && error.status < 500 && error.status !== 429) {
              delete conv.failedWrite;
              conv.state = 'HANDOFF';
            }
          }
        } else if (conv.state === 'OPEN' && !conv.lastCustomerAt) {
          if (!conv.reminderSent) {
            say(conv, [], 'reminder');
            conv.reminderSent = true;
            event(conv, 'REMINDER_SENT');
            done.reminders += 1;
          } else {
            conv.state = 'HANDOFF';
            conv.outcome = 'no_reply';
            event(conv, 'HANDOFF', 'no reply after one reminder');
            done.handedOver += 1;
          }
        }
      }).catch((error) => log('tick.failed', { id: item.id, reason: error.message }));
    }
    return done;
  }

  // What the browser may see: no API key, no hashes.
  const view = ({ apiKeyEnc, phoneHash, ...conv }) => conv;

  async function list({ state, reason, language, q } = {}) {
    const rows = await store.list('conv', 500);
    return rows
      .filter((c) => (!state || c.state === state) && (!reason || c.reason === reason)
        && (!language || c.language === language)
        && (!q || `${c.awb} ${c.brand} ${c.city}`.toLowerCase().includes(q.toLowerCase())))
      .map((c) => ({
        id: c.id, awb: c.awb, brand: c.brand, reason: c.reason, language: c.language, state: c.state,
        outcome: c.outcome, city: c.city, createdAt: c.createdAt, updatedAt: c.updatedAt,
      }));
  }

  async function metrics() {
    const rows = await store.list('conv', 500);
    const contacted = rows.filter((c) => c.contactedAt);
    const resolved = contacted.filter((c) => c.resolvedAt);
    const rescued = contacted.filter((c) => RESCUED.includes(c.outcome));
    const minutes = resolved.map((c) => (new Date(c.resolvedAt) - new Date(c.contactedAt)) / 60000).sort((a, b) => a - b);
    const tokens = rows.reduce((sum, c) => sum + (c.llmTokens || 0), 0);
    const cost = contacted.length * COST.messagePerConversationInr + (tokens / 1e6) * COST.llmPerMillionTokensInr;
    const count = (field, list = contacted) => list.reduce((acc, c) => ({ ...acc, [c[field] || 'open']: (acc[c[field] || 'open'] || 0) + 1 }), {});
    return {
      contacted: contacted.length,
      replied: contacted.filter((c) => c.lastCustomerAt).length,
      resolved: resolved.length,
      rescued: rescued.length,
      rescuedPercent: contacted.length ? Math.round((rescued.length / contacted.length) * 1000) / 10 : 0,
      medianMinutesToResolve: minutes.length ? Math.round(minutes[Math.floor(minutes.length / 2)] * 10) / 10 : 0,
      costInr: Math.round(cost * 100) / 100,
      costPerRescueInr: rescued.length ? Math.round((cost / rescued.length) * 100) / 100 : 0,
      costAssumptions: COST,
      byOutcome: count('outcome'),
      byReason: count('reason'),
      byLanguage: count('language'),
    };
  }

  return {
    start, startByAwb, startOnce, syncNdrs, pollRecent, incoming, takeover, release, opsSend,
    tick, list, metrics, load, view, tmsFor, tmsOf,
  };
}

module.exports = { createService, HttpError, DEMO_CUSTOMER };
