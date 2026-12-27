// Re-attempt rules: today to 3 days ahead (India time), never Sunday.
const SLOT_END_HOUR = { morning: 12, afternoon: 16, evening: 20 };

// Shift the clock by +5:30 so the UTC getters read India time.
const istNow = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000);
const isoDate = (date) => date.toISOString().slice(0, 10);
const today = (now) => isoDate(istNow(now));

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

const weekdayOf = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday

// Returns '' when allowed, otherwise why not: SUNDAY, OUT_OF_RANGE or SLOT_PASSED.
function checkSlot(date, slot, now = new Date()) {
  const first = today(now);
  if (date < first || date > addDays(first, 3)) return 'OUT_OF_RANGE';
  if (weekdayOf(date) === 0) return 'SUNDAY';
  if (slot && date === first && istNow(now).getUTCHours() >= SLOT_END_HOUR[slot]) return 'SLOT_PASSED';
  return '';
}

// Dates we can offer when the customer's choice is not possible.
const openDates = (now = new Date()) =>
  [1, 2, 3].map((n) => addDays(today(now), n)).filter((date) => weekdayOf(date) !== 0);

const LOCALES = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
const formatDate = (iso, language) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(LOCALES[language] || 'en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  });

module.exports = { today, addDays, weekdayOf, checkSlot, openDates, formatDate };
