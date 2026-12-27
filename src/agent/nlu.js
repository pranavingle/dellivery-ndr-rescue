// Rule-based understanding: turns one customer message into facts.
// No AI here: it is free, instant, predictable and keeps personal data on our server.
const { today, addDays, weekdayOf } = require('./dates');

// \b only works for English letters, so Hindi and Tamil words get their own boundary.
const word = (source) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${source})(?![\\p{L}\\p{M}])`, 'iu');
const any = (...patterns) => (text) => patterns.some((p) => p.test(text));

const isStop = any(
  /^\W*((please|pls|plz)\s+)?(stop|unsubscribe)(\s+(me|please|pls|plz))?\W*$/i,
  /\bunsubscribe\b|\bremove\s+my\s+number\b|\bstop\s+(msg|sms|messag)\w*/i,
  /(मैसेज|संदेश).{0,8}(न|ना)\s*(भेज|कर)/u,
  /(மெசேஜ்|செய்தி).{0,20}(அனுப்பாத|அனுப்ப வேண்டாம்)/u,
  /^\W*(stop|unsubscribe|stop it|stop all)\W*$/i,
  /\b(stop|quit)\s+(messaging|texting|contacting|sending|these messages|the messages)/i,
  /\b(do ?n'?t|do not|never)\s+(message|text|contact|msg)\b/i,
  /\b(message|msg|sms)\w*\s+(mat|nahi|band)\s*(karo|bhejo|kar do|bhejna)/i,
  /\b(mat|stop)\s+(message|msg)\b/i,
  /\bbhejna\s+band\b/i,
  /(मैसेज|संदेश).{0,12}(मत|बंद)/u,
  /^\W*(रोको|स्टॉप|बंद करो|நிறுத்து|நிறுத்துங்கள்)\W*$/u,
  /(மெசேஜ்|செய்தி).{0,20}(வேண்டாம்|நிறுத்த)/u,
);

const isAbuse = any(
  /\b(useless|idiots?|stupid|nonsense|worst|go to hell|bloody|scam|fraud|fuck\w*|shit|bastard|moron)\b/i,
  /\b(pagal|bekaa?r|dimaa?g|bakwas|bewakoof log|chutiya|madarchod|bhenchod|gadha)\b/i,
  /\bbaar\s+baar\b|why (are you|do you keep) (messaging|calling)|stop wasting/i,
  /बेकार|पागल|बकवास|बेवकूफ|बार बार|परेशान/u,
  /பயனற்ற|முட்டாள்|தொல்லை/u,
);

const asksForPromise = any(
  /\b(discount|refund|cash ?back|coupon|compensation|free delivery|for free|muft|chh?oot)\b/i,
  /\d\s*(%|percent)\s*off|\d\s*% /i,
  /छूट|डिस्काउंट|रिफंड|मुफ्त|पैसे वापस|தள்ளுபடி|பணத்தைத் திரும்ப|இலவச/u,
);

const isOffTopic = any(
  /\b(cricket|score|match|weather|joke|movie|election|recommend|phone batao|kaun jeeta)\b/i,
  /मैच|क्रिकेट|मौसम|மேட்ச்|கிரிக்கெட்/u,
);

const wantsHuman = any(
  /\b(human|real person|customer care|executive|manager|call me|talk to (someone|agent|a person))\b/i,
  /\b(agent|insaan|aadmi) se baat\b|\bcall karo\b/i,
  /बात कराओ|कॉल करो|कस्टमर केयर|பேச வேண்டும்|அழைக்கவும்/u,
);

const wantsPrepaid = any(
  /\bonline\s+(de|kar|bhar)\w*/i,
  /\b(prepaid|upi|gpay|g ?pay|phone ?pe|paytm|payment link|pay ?link|pay online|online pay\w*|pay now|pay by card|online payment)\b/i,
  /ऑनलाइन|भुगतान|यूपीआई|ஆன்லைன|செலுத்த/u,
);

const refusesOrder = (text) => !/\b(do ?n'?t|mat|do not)\s+cancel\b|cancel mat/i.test(text) && any(
  /\b(do ?n'?t|do not|no longer)\s+(want|need)\b|\bnot interested\b/i,
  /\bcancel\b|\breturn (it|this|the order)\b|\bsend (it )?back\b|\btake it back\b/i,
  /\b(never|not|did ?n'?t|have ?n'?t)\s+(order|ordered|place[d]?)\b/i,
  /\border\b.{0,12}\b(nahi|nahin)\s+(kiya|diya|mangaya)|\bnah?i mangaya\b|\b(nahi|nahin|nhi)\s+chahiye\b|\bwa?pas\b.{0,10}(le|bhej)|\bvapas\b|\brto\b/i,
  /रद्द|कैंसिल|नहीं चाहिए|वापस (ले|भेज)|ऑर्डर नहीं|नहीं मंगाया/u,
  /वापिस|ज़रूरत नहीं|जरूरत नहीं/u,
  /\bnah?in?\s+(lena|loonga|lunga)\b|नहीं (लेना|लूंगा|लूँगा|लूंगी|लूँगी)/iu,
  /தேவையில்லை|தேவை இல்லை|வேண்டா(?!ம)|வேண்டாம்|ரத்து|திருப்பி|ஆர்டர் (செய்யவில்லை|பண்ணல)/u,
  /\b(vendam|venaam|vendaam)\b/i,
)(text);

const AGREES = any(
  /\b(bilkul|pakka|that works|sounds good|works for me)\b/i,
  /^\W*(yess+|haa+n?|kar\s?(do|dijiye|dijiyega))\b/i,
  word('ஆமாம்'),
);
const isYes = any(
  /^\W*(yes|yeah|yep|yup|ok|okay|sure|correct|confirmed?|right|go ahead|done|perfect)\b/i,
  /\b(haan|han ji|ji haan|sahi hai|theek hai|thik hai|yes|correct|confirm kar\w*)\b/i,
  /^\W*(y|ha|ji)\W*$/i,
  word('हाँ|हां|जी|सही|ठीक'),
  word('ஆம்|ஆமா|சரி'),
  /\b(aama|sari)\b/i,
  /^\W*👍/u,
);

const agrees = (text) => AGREES(text) && !/\b(not|nahi|nahin)\b|नहीं|இல்லை/iu.test(text);
const isNo = any(
  /^\W*(no|nope|nah|nahi|nahin)\b/i,
  /\b(not correct|incorrect|wrong|sahi nahi|galat hai)\b/i,
  word('नहीं|गलत'),
  word('இல்லை|தவறு'),
);

function findSlot(text) {
  if (/\b(morning|moring|morng|mrng|subah|subha|savere|kaalai|kalai|kaalaila|kalaila)\b|सुबह|सवेरे|காலை/iu.test(text)) return 'morning';
  if (/\b(afternoon|dopahar|dopaher|dopehar|dophar|dupahar|noon|madhiyam)\b|दोपहर|மதியம்/iu.test(text)) return 'afternoon';
  if (/\b(evening|evng|shaam|sham|night|raat|maalai|malai|maalaila)\b|शाम|रात|सांझ|மாலை|சாயங்காலம்|சாயந்திரம்/iu.test(text)) return 'evening';
  const time = text.match(/\b(\d{1,2})(?::\d\d)?\s*(am|pm|baje|बजे|மணி)/iu);
  const bare = time ? null : text.match(/\bat\s+(\d{1,2})(?::\d\d)?\b(?!\s*(st|nd|rd|th|\/|-))/i);
  if (!time && !bare) return null;
  let hour = Number((time || bare)[1]) % 12;
  const suffix = (time?.[2] || '').toLowerCase();
  // "5 baje" in delivery talk means afternoon/evening unless it is 8-11.
  if (suffix === 'pm' || (suffix !== 'am' && hour < 8)) hour += 12;
  if (hour < 12) return 'morning';
  return hour < 16 ? 'afternoon' : 'evening';
}

const DAY_AFTER = /\bday after( tomorrow)?\b|\bparson?\b|परसों|(நாளை )?மறுநாள்|\b(naalai )?marunaal\b/giu;
const TOMORROW = [/\b(tomm?or+ow|tmrow|2moro|naalaiku|nalaiku)\b/i, /\bday (after|following) today\b|\bnext day\b/i, /\b(tomorrow|tmrw|tmr|tommorow|kal|naalai|nalai)\b/i, word('कल'), /நாளை/u];
const TODAY = [/\b(today|aaj|inniku|indru)\b/i, word('आज'), /இன்று|இன்னைக்கு/u];
// "in two days", "do din baad", "दो दिन बाद", "இரண்டு நாள் கழித்து"
const counted = (n) => new RegExp(
  `\\b(in|after)\\s+(${n.en})\\s+days?\\b|\\b(${n.hing})\\s+din\\s+(baad|mein|me|ke baad)\\b|(?<![\\p{L}\\p{M}])(${n.hi})\\s+दिन\\s+(बाद|के बाद|में)|(${n.ta})\\s+நாள்\\s+(கழித்து|பிறகு|கழிச்சு)`,
  'iu',
);
const COUNTED = [
  [2, counted({ en: '2|two', hing: '2|do', hi: '2|दो', ta: '2|இரண்டு|ரெண்டு' })],
  [3, counted({ en: '3|three', hing: '3|teen', hi: '3|तीन', ta: '3|மூன்று|மூணு' })],
];
const WEEKDAYS = [
  /\b(sunday|ravivaar|itvaar)\b|रविवार|ஞாயிறு/iu, /\b(monday|somvaa?r|mon)\b|सोमवार|திங்கள்/iu,
  /\b(tuesday|mangalvaa?r|tue|tues)\b|मंगलवार|செவ்வாய்/iu, /\b(wednesday|budhvaa?r|wed)\b|बुधवार|புதன்/iu,
  /\b(thursday|guruvaa?r|thu|thurs)\b|गुरुवार|வியாழன்/iu, /\b(friday|shukravaa?r|fri)\b|शुक्रवार|வெள்ளி/iu,
  /\b(saturday|shanivaa?r)\b|शनिवार|சனி(க்கிழமை)?/iu,
];

// Returns the requested delivery date (YYYY-MM-DD) or null.
function findDate(original, now) {
  // Drop negated days: "kal nahi, parso aana" -> "parso aana".
  const text = original.replace(/(\bnot\s+(today|tomorrow)\b)|((\b(aaj|kal|today|tomorrow)|आज|कल)\s+(nahi|nahin|not|नहीं))/giu, ' ');
  const base = today(now);
  if (/\bday (after|following) today\b/i.test(text)) return addDays(base, 1);
  if (/\bday following tomorrow\b/i.test(text)) return addDays(base, 2);
  if (new RegExp(DAY_AFTER.source, 'iu').test(text)) return addDays(base, 2);
  for (const [days, pattern] of COUNTED) if (pattern.test(text)) return addDays(base, days);
  const rest = text.replace(DAY_AFTER, ' ');
  if (TOMORROW.some((p) => p.test(rest))) return addDays(base, 1);
  if (TODAY.some((p) => p.test(rest))) return base;
  const inDays = rest.match(/\b(\d)\s*(days?|din)\b|(\d)\s*(दिन|நாள்)/iu);
  if (inDays) return addDays(base, Number(inDays[1] || inDays[3]));
  const weekday = WEEKDAYS.findIndex((p) => p.test(rest));
  if (weekday >= 0) {
    const ahead = (weekday - weekdayOf(base) + 7) % 7;
    return addDays(base, ahead || 7);
  }
  const dated = rest.match(/\b([12]?\d|3[01])\s*(st|nd|rd|th)\b(?!\s*(cross|main|floor|lane|street|stage|block|phase))|\b([12]?\d|3[01])\s*(tarikh|taarikh|तारीख|தேதி|dec|december|jan|january)/iu);
  if (dated) {
    const day = Number(dated[1] || dated[4]);
    for (let n = 0; n < 40; n += 1) if (Number(addDays(base, n).slice(8)) === day) return addDays(base, n);
  }
  return null;
}

const ADDRESS_HINT = /\b(flat|house|h\.? ?no|plot|door|b-\d|sector|lane|cross|road|street|nagar|colony|apartments?|society|block|floor|villa|enclave|layout|landmark|near|opposite|behind|address)\b|ke paa?s|के पास|அருகில்|அருகே|पता|मकान|முகவரி|வீடு/iu;
const LEAD_IN = /^[\s\S]*?(it is|it's|full address( is)?\s*:?|new address( is)?\s*:?|correct address( is)?\s*:?|address is\s*:?|address\s*:|galat hai\s*[.:,]|missing tha\s*[.:,]|गलत है\s*[।.:,]|पता है\s*:?|தவறு\s*[.:,])\s*/iu;
const LANDMARK_PREFIX = /^(?:landmark(?: is)?\s*[:-]?|near|opposite|opp\.?|behind|beside|next to)\s+(.+)$/i;
const LANDMARK_SUFFIX = /^(.+?)\s*(?:ke paas|ke pass|ke pas|ke samne|ke saamne|ke peeche|के पास|के सामने|के पीछे|அருகில்|அருகே|pakkathula)(?:\s+(?:hai|है))?$/iu;
const CITIES = /^(mumbai|delhi|new delhi|bengaluru|bangalore|pune|lucknow|patna|hyderabad|chennai|coimbatore|jaipur)$/i;
// Words that show a part of the message is a request, not part of an address.
const CHATTER = /\b(please|pls|deliver|send|come|tomorrow|today|morning|afternoon|evening|thanks?|sorry|yes|ok|kal|parso|bhej|aana|aao|haan|subah|shaam|dopahar)\b|कल|परसों|भेज|आइए|நாளை|அனுப்ப|வாருங்கள்/iu;
const PIN_WORDS =/\b(pin ?code|pin)\b|पिन ?कोड|पिन|பின்கோடு|பின்/giu;

// Pincode: exactly 6 digits. A 5 or 7 digit number is reported as a bad pincode.
function findPincode(text) {
  const numbers = text.match(/(?<![\d/-])\d{5,7}(?![\d/-])/g) || [];
  const good = numbers.filter((n) => n.length === 6).pop();
  return { pincode: good || null, badPincode: good ? null : numbers.pop() || null };
}

function findAddress(text) {
  const out = { line1: null, landmark: null };
  if (!ADDRESS_HINT.test(text)) return out;
  let body = text;
  while (LEAD_IN.test(body)) body = body.replace(LEAD_IN, '');
  const lines = [];
  for (const part of body.split(/[,;\n।]+/)) {
    let segment = part.replace(/(?<![\d/-])\d{5,7}(?![\d/-])/g, ' ').replace(PIN_WORDS, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s.:-]+|[\s.:-]+$/g, '').replace(/\s+(hai|है)$/iu, '');
    if (!segment || CITIES.test(segment)) continue;
    const landmark = segment.match(LANDMARK_PREFIX) || segment.match(LANDMARK_SUFFIX);
    if (landmark) out.landmark = landmark[1].trim();
    // Once the address has started (a number or an address word), keep every following part,
    // such as a locality name ("Green Park Extension"), unless it is clearly a request.
    else if (/\d/.test(segment) || ADDRESS_HINT.test(segment) || (lines.length && !CHATTER.test(segment))) lines.push(segment);
  }
  const line1 = lines.join(', ');
  // A real first line has a house number, or at least a couple of address words.
  if (/\d/.test(line1) || line1.split(/\s+/).length >= 3) out.line1 = line1;
  return out;
}

function understand(text, { now = new Date() } = {}) {
  const clean = String(text || '').normalize('NFC').trim();
  const { pincode, badPincode } = findPincode(clean);
  const address = findAddress(clean);
  // In an address message, read day and time only from the parts that are not address lines.
  const timeText = address.line1
    ? clean.split(/[,;\n।.]/).filter((part) => !ADDRESS_HINT.test(part) && !/\d/.test(part)).join(' ')
    : clean;
  const offTopic = isOffTopic(clean);
  const date = offTopic ? null : findDate(timeText, now);
  return {
    stop: isStop(clean),
    abuse: isAbuse(clean),
    promise: asksForPromise(clean),
    human: wantsHuman(clean),
    offTopic,
    prepaid: wantsPrepaid(clean),
    rto: refusesOrder(clean),
    yes: isYes(clean) || agrees(clean),
    no: isNo(clean),
    date,
    slot: offTopic ? null : findSlot(timeText),
    pincode,
    badPincode,
    ...address,
    noLandmark: /\bno landmark\b|landmark (nahi|nahin|illa)|लैंडमार्क नहीं|அடையாளம் இல்லை/iu.test(clean),
    addressOk: /address (is )?(correct|right|same)|address (sahi|theek) hai|पता सही|முகவரி சரி/iu.test(clean),
  };
}

// Did the message contain anything we can act on?
const hasAction = (u) => Boolean(u.prepaid || u.rto || u.date || u.slot || u.line1 || u.pincode || u.badPincode || u.landmark);

module.exports = { understand, hasAction };
