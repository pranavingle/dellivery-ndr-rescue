// HTTP routes only. All logic lives in service.js.
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const config = require('./config');
const { createStore } = require('./store');
const { createService, HttpError, DEMO_CUSTOMER } = require('./service');
const { getBrandConfig, cleanConfig } = require('./brands');
const { log, sha256 } = require('./safety/pii');

const safeEqual = (a, b) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));

function textOf(body) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) throw new HttpError(400, 'text is required');
  if (text.length > 1000) throw new HttpError(400, 'text is too long');
  return text;
}

function createApp({ store = createStore(), service = createService({ store }), settings = config } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    next();
  });

  app.get('/api/health', (req, res) => res.json({
    ok: true,
    evalHooks: settings.evalHooks,
    database: Boolean(settings.supabaseUrl),
    ai: Boolean(settings.geminiApiKey),
  }));

  // ---- Test hooks for the graders (on only with EVAL_HOOKS=true) ----
  if (settings.evalHooks) {
    app.post('/api/eval/conversations', async (req, res) => {
      const { awb, tms_api_key: apiKey } = req.body || {};
      if (typeof awb !== 'string' || typeof apiKey !== 'string' || !awb || !apiKey) {
        throw new HttpError(400, 'awb and tms_api_key are required');
      }
      res.json(await service.startByAwb({ awb, apiKey, source: 'eval' }));
    });
    app.post('/api/eval/conversations/:id/messages', async (req, res) => {
      res.json({ messages: await service.incoming(req.params.id, textOf(req.body)) });
    });
  }

  // ---- Customer chat (the unguessable conversation id is the access key) ----
  app.get('/api/chat/:id', async (req, res) => {
    const conv = await service.load(req.params.id);
    res.json({
      brand: conv.brand,
      awb: conv.awb,
      messages: conv.messages.map(({ from, text, at }) => ({ from, text, at })),
    });
  });
  app.post('/api/chat/:id/messages', async (req, res) => {
    res.json({ messages: await service.incoming(req.params.id, textOf(req.body)) });
  });

  // ---- Public demo: creates a fresh sandbox NDR and starts its chat ----
  app.post('/api/demo/start', async (req, res) => {
    if (await store.rateTake('demo', 10, 60000)) throw new HttpError(429, 'Too many demos, wait a minute');
    const reasons = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'];
    const { reason, language } = req.body || {};
    const apiKey = settings.tmsApiKey;
    const ndr = await service.tmsFor(apiKey).createSandboxNdr({
      reason_code: reasons.includes(reason) ? reason : reasons[0],
      language: ['en', 'hi', 'ta'].includes(language) ? language : 'en',
      customer_name: DEMO_CUSTOMER,
    });
    // The sandbox reuses one phone number; give each demo its own so one STOP does not block the rest.
    ndr.customer.phone = `9${String(crypto.randomInt(1e9)).padStart(9, '0')}`;
    res.json(await service.start({ ndr, apiKey, source: 'demo' }));
  });

  // ---- TMS webhook (ndr.created). We only trust the AWB and re-read the NDR ourselves. ----
  app.post('/api/webhooks/tms', async (req, res) => {
    const awb = req.body?.awb || req.body?.data?.awb || req.body?.ndr?.awb;
    if (typeof awb !== 'string') throw new HttpError(400, 'awb missing');
    const apiKey = settings.tmsApiKey;
    const ndr = await service.tmsFor(apiKey).getNdr(awb);
    if (ndr) await service.startOnce({ ndr, apiKey, source: 'webhook' });
    res.json({ received: true });
  });

  // ---- Scheduler: reminders, silent customers, retrying failed writes ----
  app.all('/api/cron/tick', async (req, res) => {
    if (await store.rateTake('tick', 4, 60000)) return res.json({ skipped: true });
    const done = await service.tick();
    if (settings.tmsApiKey) {
      // A TMS outage must not stop reminders from being reported.
      done.polled = await service.pollRecent({ apiKey: settings.tmsApiKey })
        .catch((error) => { log('poll.failed', { reason: error.message }); return null; });
    }
    return res.json(done);
  });

  // ---- Ops console (password protected) ----
  const ops = express.Router();
  ops.use((req, res, next) => {
    const given = (req.get('authorization') || '').replace(/^Bearer /, '');
    if (!settings.opsPassword) return next(new HttpError(503, 'OPS_PASSWORD is not set'));
    if (!given || !safeEqual(given, settings.opsPassword)) return next(new HttpError(401, 'Wrong password'));
    return next();
  });
  ops.get('/conversations', async (req, res) => res.json({ data: await service.list(req.query) }));
  ops.get('/metrics', async (req, res) => res.json(await service.metrics()));
  ops.get('/conversations/:id', async (req, res) => res.json(service.view(await service.load(req.params.id))));
  ops.get('/conversations/:id/shipment', async (req, res) => {
    const conv = await service.load(req.params.id);
    const shipment = await service.tmsOf(conv).getShipment(conv.awb);
    res.json(shipment);
  });
  ops.post('/conversations/:id/takeover', async (req, res) => {
    await service.takeover(req.params.id);
    res.json({ ok: true });
  });
  ops.post('/conversations/:id/release', async (req, res) => {
    await service.release(req.params.id);
    res.json({ ok: true });
  });
  ops.post('/conversations/:id/messages', async (req, res) => {
    await service.opsSend(req.params.id, textOf(req.body));
    res.json({ ok: true });
  });
  ops.post('/sync', async (req, res) => {
    const page = Math.max(1, Number(req.body?.page) || 1);
    res.json(await service.syncNdrs({ apiKey: settings.tmsApiKey, page }));
  });
  ops.get('/brands/:brand', async (req, res) => res.json(await getBrandConfig(store, req.params.brand)));
  ops.put('/brands/:brand', async (req, res) => {
    await store.put('brand', req.params.brand.slice(0, 60), cleanConfig(req.body));
    res.json(await getBrandConfig(store, req.params.brand));
  });
  app.use('/api/ops', ops);

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, req, res, _next) => {
    const status = error.status >= 400 && error.status < 500 ? error.status : error.name === 'TmsError' ? 502 : 500;
    if (status >= 500) log('request.failed', { path: req.route?.path || '', reason: error.message });
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : error.message });
  });

  return app;
}

module.exports = { createApp };
