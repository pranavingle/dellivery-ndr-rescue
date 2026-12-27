// Which language is the customer writing in? en, hinglish, hi or ta.
// Returns null when the message gives no clue ("STOP", "ok"), so we keep the current language.
const HINGLISH = /\b(hai|hain|haan|nahi|nahin|kal|parso|karo|kar|kya|bhej|bhejo|jao|aao|mein|tha|thi|ghar|paas|chahiye|kyun|tum|aap|lunga|batao|kaun|aaj|shaam|subah|dopahar|accha|theek|sahi|pehle|phir|bhaiya|galat|wapas|matlab|kab|mera|meri)\b/i;
const TANGLISH = /\b(venum|vendam|venaam|naalai|nalai|illa|illai|sari|aama|anuppunga|vaanga|kaalai|maalai)\b/i;

function detectLanguage(text) {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta'; // Tamil script
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Devanagari script
  if (TANGLISH.test(text)) return 'ta';
  if (HINGLISH.test(text)) return 'hinglish';
  const words = text.match(/[a-z]{2,}/gi) || [];
  return words.length >= 2 && !/^\s*stop\b/i.test(text) ? 'en' : null;
}

module.exports = { detectLanguage };
