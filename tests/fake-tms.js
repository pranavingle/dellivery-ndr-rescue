// A small in-process copy of the TMS, used by tests and the eval harness.
// It can return 500s and can "lose" the response of a write that succeeded.
const { today, addDays, weekdayOf } = require('../src/agent/dates');

const respond = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const fail = (status, code, message = code) => respond(status, { error: { code, message } });

function createFakeTms({ now = () => new Date(), badPincodes = ['999999'] } = {}) {
  const ndrs = new Map();
  const shipments = new Map();
  const seenKeys = new Map();
  const tms = {
    calls: [],
    writes: [], // writes that really changed something
    failNext: 0, // next N requests answer 500 without doing anything
    loseNext: 0, // next N writes succeed but answer 500
    failAction: null, // this write action answers 500 until cleared

    addNdr(ndr) {
      ndrs.set(ndr.awb, ndr);
      shipments.set(ndr.awb, {
        awb: ndr.awb, status: 'NDR', payment_mode: 'COD', address: { ...ndr.address },
        next_attempt: null, opted_out: false, payment_link: null, timeline: [],
      });
    },
    shipment: (awb) => shipments.get(awb),

    async fetch(url, { method = 'GET', headers = {}, body } = {}) {
      const { pathname, searchParams } = new URL(url);
      const data = body ? JSON.parse(body) : {};
      tms.calls.push(`${method} ${pathname}`);
      if (tms.failNext > 0) {
        tms.failNext -= 1;
        return fail(500, 'FLAKY');
      }

      if (pathname === '/v1/ndr') {
        const all = searchParams.get('awb') ? [ndrs.get(searchParams.get('awb'))].filter(Boolean) : [...ndrs.values()];
        const page = Number(searchParams.get('page') || 1);
        const perPage = Number(searchParams.get('per_page') || 50);
        return respond(200, {
          data: all.slice((page - 1) * perPage, page * perPage), page, total: all.length,
          next_page: page * perPage < all.length ? page + 1 : null,
        });
      }
      const pin = pathname.match(/^\/v1\/pincodes\/(.+)$/);
      if (pin) {
        const valid = /^\d{6}$/.test(pin[1]);
        return respond(200, { pincode: pin[1], valid, serviceable: valid && !badPincodes.includes(pin[1]) });
      }

      const match = pathname.match(/^\/v1\/shipments\/([^/]+)(?:\/(.+))?$/);
      const shipment = match && shipments.get(match[1]);
      if (!shipment) return fail(404, 'NOT_FOUND');
      const action = match[2];
      if (method === 'GET') return respond(200, shipment);

      const key = headers['Idempotency-Key'];
      if (key && seenKeys.has(key)) return respond(200, seenKeys.get(key)); // duplicate: ignored

      if (action === tms.failAction) return fail(500, 'FLAKY');

      if (action === 'reattempt') {
        const first = today(now());
        if (shipment.opted_out) return fail(409, 'OPTED_OUT');
        if (data.date < first || data.date > addDays(first, 3) || weekdayOf(data.date) === 0) return fail(422, 'BAD_DATE');
        Object.assign(shipment, { status: 'REATTEMPT_SCHEDULED', next_attempt: { date: data.date, slot: data.slot } });
      } else if (action === 'address') {
        if (badPincodes.includes(data.pincode)) return fail(422, 'NOT_SERVICEABLE');
        shipment.address = data;
      } else if (action === 'payment-mode') {
        Object.assign(shipment, { payment_mode: 'PREPAID_PENDING', payment_link: `https://pay.example/${shipment.awb}` });
      } else if (action === 'rto') {
        shipment.status = 'RTO_CONFIRMED';
      } else if (action === 'opt-out') {
        shipment.opted_out = true;
      }
      tms.writes.push({ awb: shipment.awb, action, body: data });
      if (key) seenKeys.set(key, { ...shipment });
      if (tms.loseNext > 0) {
        tms.loseNext -= 1;
        return fail(500, 'LOST_RESPONSE');
      }
      return respond(200, shipment);
    },
  };
  return tms;
}

module.exports = { createFakeTms };
