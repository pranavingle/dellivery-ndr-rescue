// Postgres store (Supabase). The server calls SQL functions over HTTPS; see db/schema.sql.
// Tables have row level security with no policies, so only these functions can touch them,
// and every function checks APP_SECRET.
function createSupabaseStore({ url, key, secret }) {
  async function rpc(fn, args) {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: secret, ...args }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Database error ${res.status} in ${fn}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    get: (kind, id) => rpc('ndr_get', { p_kind: kind, p_id: id }),
    put: (kind, id, data) => rpc('ndr_put', { p_kind: kind, p_id: id, p_data: data }),
    list: async (kind, limit = 500) => (await rpc('ndr_list', { p_kind: kind, p_limit: limit })) || [],
    lock: (name, ttlMs) => rpc('ndr_lock', { p_key: name, p_ttl_ms: ttlMs }),
    unlock: (name) => rpc('ndr_unlock', { p_key: name }),
    rateTake: (name, limit, windowMs) => rpc('ndr_rate_take', { p_key: name, p_limit: limit, p_window_ms: windowMs }),
  };
}

module.exports = { createSupabaseStore };
