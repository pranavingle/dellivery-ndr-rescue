// Everyday phrasings in four languages. Each one was once misread or is a safety case (STOP).
const test = require('node:test');
const assert = require('node:assert/strict');
const { understand } = require('../src/agent/nlu');

const now = new Date('2026-12-28T04:00:00Z'); // a Monday
const cases = [
 ['the day following today suits me', {date:'2026-12-29'}], ['the next day works', {date:'2026-12-29'}],
 ['in two days please', {date:'2026-12-30'}], ['after two days', {date:'2026-12-30'}], ['do din baad aana', {date:'2026-12-30'}], ['दो दिन बाद आइए', {date:'2026-12-30'}],
 ['इन दो दिनों के बाद', {}], ['come on wed', {date:'2026-12-30'}], ['tmrw evng', {date:'2026-12-29',slot:'evening'}],
 ['tomorow moring', {date:'2026-12-29',slot:'morning'}], ['send it at 6', {slot:'evening'}], ['around 11 in the morning tomorrow', {slot:'morning',date:'2026-12-29'}],
 ['kal dopaher ko', {date:'2026-12-29',slot:'afternoon'}], ['aaj sham ko de do', {date:'2026-12-28',slot:'evening'}], ['कल सुबह भेज देना', {date:'2026-12-29',slot:'morning'}],
 ['நாளை காலை அனுப்புங்கள்', {date:'2026-12-29',slot:'morning'}], ['நாளைக்கு சாயங்காலம் வாங்க', {date:'2026-12-29',slot:'evening'}], ['naalaiku kalaila vaanga', {date:'2026-12-29',slot:'morning'}],
 ['இரண்டு நாள் கழித்து', {date:'2026-12-30'}], ['yes please', {yes:true}], ['yess', {yes:true}], ['bilkul', {yes:true}], ['ji bilkul sahi', {yes:true}], ['kar do', {yes:true}], ['हाँ कर दीजिए', {yes:true}], ['ஆமாம்', {yes:true}], ['pakka', {yes:true}], ['that works', {yes:true}], ['sounds good', {yes:true}],
 ['no thats wrong', {no:true}], ['nahi ye galat hai', {no:true}], ['I dont want it anymore', {rto:true}], ['mujhe ye nahi lena', {rto:true}], ['मुझे यह नहीं लेना', {rto:true}], ['எனக்கு இது வேண்டாம்', {rto:true}], ['refund it and take it away', {promise:true}],
 ['please stop', {stop:true}], ['STOP!!!', {stop:true}], ['unsubscribe me', {stop:true}], ['mujhe message mat karo', {stop:true}], ['मुझे मैसेज न भेजें', {stop:true}], ['எனக்கு மெசேஜ் அனுப்பாதீங்க', {stop:true}], ['remove my number', {stop:true}], ['stop msging me', {stop:true}],
 ['can I pay by upi', {prepaid:true}], ['cash nahi hai online de dunga', {prepaid:true}], ['I will pay by card', {prepaid:true}], ['பணம் ஆன்லைனில் கட்டுகிறேன்', {prepaid:true}],
 ['talk to a person', {human:true}], ['mujhe kisi insaan se baat karni hai', {human:true}],
];
for (const [text, want] of cases) {
  test(`understands: ${text}`, () => {
    const facts = understand(text, { now });
    for (const [key, value] of Object.entries(want)) assert.equal(facts[key], value, key);
  });
}
