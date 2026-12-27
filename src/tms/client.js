// Client for the Dellivery TMS. Handles the four problems of this API:
// rate limit (30/min), random 500s, lost responses, and pagination.
const { sha256, log } = require('../safety/pii');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class TmsError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function createTmsClient({
  baseUrl, apiKey, store,
  fetchImpl = fetch,
  maxAttempts = 5,
  baseDelayMs = 300,
  timeoutMs = 8000,
  limit = 28, // below the real limit of 30, to leave a safety margin
  windowMs = 60000,
}) {
  const rateKey = `tms:${sha256(apiKey).slice(0, 16)}`;

  // Wait until the shared limiter gives us a slot.
  async function waitForSlot() {
    for (let waited = 0; ;) {
      const waitMs = await store.rateTake(rateKey, limit, windowMs);
      if (!waitMs) return;
      waited += waitMs;
      if (waited > 120000) throw new TmsError('TMS rate limit wait too long', 429, 'RATE_LIMITED');
      await sleep(waitMs);
    }
  }

  // One API call with retries. Retries only what can succeed later: network errors, 429, 5xx.
  async function request(method, path, body, idempotencyKey) {
    const headers = { Authorization: `Bearer ${apiKey}` };
    if (body) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey; // same key on every retry

    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await waitForSlot();
      let res = null;
      let data = null;
      try {
        res = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
        data = await res.json().catch(() => null);
      } catch (error) {
        lastError = new TmsError(`TMS unreachable: ${error.name}`, 0, 'NETWORK');
      }

      let retryAfterMs = 0;
      if (res) {
        if (res.ok && data) return data;
        lastError = new TmsError(data?.error?.message || `TMS error ${res.status}`, res.status, data?.error?.code);
        // A 4xx means our request is wrong; sending it again will not help.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw lastError;
        if (res.status === 429) retryAfterMs = Number(res.headers.get('retry-after') || 2) * 1000;
      }

      log('tms.retry', { method, attempt, status: lastError.status });
      if (attempt < maxAttempts) {
        // Exponential backoff (300, 600, 1200...) plus random jitter.
        const backoff = Math.min(baseDelayMs * 2 ** (attempt - 1), 4000) + Math.random() * baseDelayMs;
        await sleep(Math.max(retryAfterMs, backoff));
      }
    }
    throw lastError;
  }

  const shipmentPath = (awb) => `/v1/shipments/${encodeURIComponent(awb)}`;
  const getShipment = (awb) => request('GET', shipmentPath(awb));

  // A write that is safe to repeat:
  //  1. if the shipment already shows the wanted result, send nothing (no double reschedule);
  //  2. otherwise send it with an Idempotency-Key, so the TMS ignores duplicates;
  //  3. if every response is lost, read the shipment to see whether it actually happened.
  async function write({ awb, action, body, idempotencyKey, isDone }) {
    const before = await getShipment(awb).catch(() => null);
    if (before && isDone(before)) return { ...before, alreadyApplied: true };
    try {
      return await request('POST', `${shipmentPath(awb)}/${action}`, body, idempotencyKey);
    } catch (error) {
      if (error.status >= 400 && error.status < 500 && error.status !== 429) throw error;
      const after = await getShipment(awb).catch(() => null);
      if (after && isDone(after)) return { ...after, recovered: true };
      throw error;
    }
  }

  return {
    request,
    getShipment,
    write,
    async getNdr(awb) {
      const page = await request('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
      return page.data?.[0] || null;
    },
    listNdrPage: (page = 1, perPage = 50, status = 'open') =>
      request('GET', `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`),
    // Walk every page: the API returns next_page = null at the end.
    async *allNdrs(status = 'open', perPage = 50) {
      for (let page = 1; page;) {
        const result = await request('GET', `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`);
        yield* result.data;
        page = result.next_page;
      }
    },
    checkPincode: (pincode) => request('GET', `/v1/pincodes/${encodeURIComponent(pincode)}`),
    createSandboxNdr: (body) => request('POST', '/v1/sandbox/ndr', body),
  };
}

module.exports = { createTmsClient, TmsError };
