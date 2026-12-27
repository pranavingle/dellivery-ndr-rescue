// In-memory store for local development and tests. Same operations as the database store.
function createMemoryStore() {
  const docs = new Map(); // "kind/id" -> { data, order }
  const locks = new Map(); // key -> expiry time
  const hits = new Map(); // key -> request timestamps
  let order = 0;

  return {
    async get(kind, id) {
      const row = docs.get(`${kind}/${id}`);
      return row ? JSON.parse(row.data) : null;
    },
    async put(kind, id, data) {
      const key = `${kind}/${id}`;
      docs.set(key, { data: JSON.stringify(data), order: docs.get(key)?.order ?? (order += 1) });
    },
    // Newest first.
    async list(kind, limit = 500) {
      return [...docs.entries()]
        .filter(([key]) => key.startsWith(`${kind}/`))
        .sort((a, b) => b[1].order - a[1].order)
        .slice(0, limit)
        .map(([, row]) => JSON.parse(row.data));
    },
    async lock(key, ttlMs) {
      if ((locks.get(key) || 0) > Date.now()) return false;
      locks.set(key, Date.now() + ttlMs);
      return true;
    },
    async unlock(key) {
      locks.delete(key);
    },
    // Sliding window: returns 0 if a request may go now, else how many ms to wait.
    async rateTake(key, limit, windowMs) {
      const now = Date.now();
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) return windowMs - (now - recent[0]) + 50;
      recent.push(now);
      hits.set(key, recent);
      return 0;
    },
  };
}

module.exports = { createMemoryStore };
