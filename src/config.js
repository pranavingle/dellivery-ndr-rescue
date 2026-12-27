// All settings come from environment variables, read in this one place.
const env = process.env;

module.exports = {
  tmsBaseUrl: env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net',
  tmsApiKey: env.TMS_API_KEY || '',
  appSecret: env.APP_SECRET || 'local-dev-secret',
  opsPassword: env.OPS_PASSWORD || '',
  evalHooks: env.EVAL_HOOKS === 'true',
  supabaseUrl: env.SUPABASE_URL || '',
  supabaseKey: env.SUPABASE_KEY || '',
  geminiApiKey: env.GEMINI_API_KEY || '',
  llmModel: env.LLM_MODEL || 'gemini-3.5-flash-lite',
  reminderMinutes: Number(env.REMINDER_MINUTES || 30),
};
