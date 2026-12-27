const config = require('../config');
const { createMemoryStore } = require('./memory');
const { createSupabaseStore } = require('./supabase');

// Use the database when it is configured, otherwise memory.
function createStore() {
  if (config.supabaseUrl && config.supabaseKey) {
    return createSupabaseStore({ url: config.supabaseUrl, key: config.supabaseKey, secret: config.appSecret });
  }
  return createMemoryStore();
}

module.exports = { createStore };
