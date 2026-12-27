// Per-brand settings. Any brand not listed uses DEFAULTS. The ops console can change them.
const ACTIONS = ['reattempt', 'address', 'prepaid', 'rto'];
const LANGUAGES = ['en', 'hinglish', 'hi', 'ta'];

const DEFAULTS = { tone: 'friendly', actions: ACTIONS, languages: LANGUAGES };

const PRESETS = {
  Wakefit: { tone: 'formal' },
  'Lenskart Lite': { tone: 'formal' },
};

// Keep only known values, so a bad edit cannot break the agent.
function cleanConfig(input = {}) {
  const out = {};
  if (['friendly', 'formal'].includes(input.tone)) out.tone = input.tone;
  for (const [field, allowed] of [['actions', ACTIONS], ['languages', LANGUAGES]]) {
    if (Array.isArray(input[field])) {
      const values = input[field].filter((v) => allowed.includes(v));
      if (values.length) out[field] = values;
    }
  }
  return out;
}

async function getBrandConfig(store, brand) {
  const saved = await store.get('brand', brand);
  return { ...DEFAULTS, ...PRESETS[brand], ...cleanConfig(saved || {}) };
}

module.exports = { getBrandConfig, cleanConfig, DEFAULTS, ACTIONS, LANGUAGES };
