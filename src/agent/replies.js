// Every sentence a customer can receive is written here, in four languages.
// Fixed templates mean the agent can never promise a refund or a discount.
const { formatDate } = require('./dates');

const SLOT_WORDS = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};

// Each entry: [English, Hinglish, Hindi, Tamil]. {words} in braces are filled in.
const T = {
  greetFriendly: ['Hi {name}!', 'Hi {name}!', 'नमस्ते {name}!', 'வணக்கம் {name}!'],
  greetFormal: ['Dear {name},', 'Namaste {name} ji,', 'आदरणीय {name} जी,', 'அன்புள்ள {name},'],

  openCUSTOMER_NOT_REACHABLE: [
    'We tried to deliver your {brand} order ({item}) but could not reach you. When should we try again? Tell us the day and time (morning, afternoon or evening).',
    'Aapka {brand} order ({item}) deliver karne aaye the, par aapse contact nahi ho paya. Dobara kab aayein? Din aur time (subah, dopahar ya shaam) batayein.',
    'हम आपका {brand} ऑर्डर ({item}) देने आए थे, पर आपसे संपर्क नहीं हो पाया। दोबारा कब आएँ? दिन और समय (सुबह, दोपहर या शाम) बताइए।',
    'உங்கள் {brand} ஆர்டரை ({item}) டெலிவரி செய்ய முயன்றோம், உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்? நாள் மற்றும் நேரம் (காலை, மதியம், மாலை) சொல்லுங்கள்.'],
  openADDRESS_ISSUE: [
    'We could not deliver your {brand} order ({item}) because the address needs a correction. Please send the house number and street, a landmark and the 6-digit pincode.',
    'Aapka {brand} order ({item}) address ki wajah se deliver nahi ho paya. Ghar number aur gali, ek landmark aur 6 digit pincode bhejiye.',
    'पते में गड़बड़ी के कारण आपका {brand} ऑर्डर ({item}) नहीं पहुँच पाया। घर नंबर और गली, एक लैंडमार्क और 6 अंकों का पिनकोड भेजिए।',
    'முகவரி சிக்கலால் உங்கள் {brand} ஆர்டரை ({item}) டெலிவரி செய்ய முடியவில்லை. வீட்டு எண் மற்றும் தெரு, ஒரு அடையாள இடம், 6 இலக்க பின்கோடு அனுப்புங்கள்.'],
  openCOD_NOT_READY: [
    'We could not deliver your {brand} order ({item}) as cash of ₹{amount} was not ready. You can pay online by UPI link, or choose a day and time for us to come again.',
    'Aapka {brand} order ({item}) deliver nahi ho paya kyunki ₹{amount} cash ready nahi tha. UPI link se online pay karein, ya dobara aane ka din aur time batayein.',
    '₹{amount} नकद तैयार न होने से आपका {brand} ऑर्डर ({item}) नहीं पहुँच पाया। आप UPI लिंक से ऑनलाइन भुगतान करें, या दोबारा आने का दिन और समय बताइए।',
    '₹{amount} பணம் தயாராக இல்லாததால் உங்கள் {brand} ஆர்டரை ({item}) டெலிவரி செய்ய முடியவில்லை. UPI லிங்க் மூலம் ஆன்லைனில் செலுத்தலாம், அல்லது மீண்டும் வர நாள் மற்றும் நேரம் சொல்லுங்கள்.'],
  openCUSTOMER_REFUSED: [
    'Our courier says your {brand} order ({item}) was not accepted. Do you still want it? If yes, tell us the day and time. If not, say "cancel".',
    'Courier ne bataya ki aapka {brand} order ({item}) accept nahi hua. Kya aapko ye chahiye? Haan to din aur time batayein, nahi to "cancel" likhein.',
    'कूरियर के अनुसार आपका {brand} ऑर्डर ({item}) स्वीकार नहीं हुआ। क्या आपको यह चाहिए? हाँ तो दिन और समय बताइए, नहीं तो "रद्द" लिखिए।',
    'உங்கள் {brand} ஆர்டர் ({item}) ஏற்கப்படவில்லை என்று கூரியர் தெரிவித்தார். இது இன்னும் வேண்டுமா? வேண்டுமெனில் நாள், நேரம் சொல்லுங்கள். இல்லையெனில் "ரத்து" என்று எழுதுங்கள்.'],
  openFUTURE_DELIVERY_REQUESTED: [
    'You asked for your {brand} order ({item}) to come later. Which day and time suits you (morning, afternoon or evening)?',
    'Aapne apna {brand} order ({item}) baad mein mangwaya tha. Kaunsa din aur time theek rahega (subah, dopahar ya shaam)?',
    'आपने अपना {brand} ऑर्डर ({item}) बाद में मँगवाया था। कौन सा दिन और समय ठीक रहेगा (सुबह, दोपहर या शाम)?',
    'உங்கள் {brand} ஆர்டரை ({item}) பிறகு கொண்டு வரச் சொன்னீர்கள். எந்த நாள், நேரம் வசதி (காலை, மதியம், மாலை)?'],
  stopHint: ['Reply STOP to stop messages.', 'Messages band karne ke liye STOP likhein.', 'मैसेज बंद करने के लिए STOP लिखें।', 'செய்திகளை நிறுத்த STOP என அனுப்பவும்.'],

  askDay: ['Which day should we come? You can choose: {dates}.', 'Kis din aayein? Aap chun sakte hain: {dates}.', 'किस दिन आएँ? आप चुन सकते हैं: {dates}।', 'எந்த நாளில் வரலாம்? தேர்வு செய்யலாம்: {dates}.'],
  badDay: ['Sorry, we cannot deliver on that day or time (no Sundays, up to 3 days ahead). Please choose: {dates}.', 'Sorry, us din ya time par delivery nahi ho sakti (Sunday nahi, 3 din tak). Chuniye: {dates}.', 'माफ़ कीजिए, उस दिन या समय पर डिलीवरी नहीं हो सकती (रविवार नहीं, 3 दिन तक)। चुनिए: {dates}।', 'மன்னிக்கவும், அந்த நாள்/நேரத்தில் டெலிவரி இல்லை (ஞாயிறு இல்லை, 3 நாள் வரை). தேர்வு செய்யுங்கள்: {dates}.'],
  askSlot: ['What time on {date}: morning, afternoon or evening?', '{date} ko kis time: subah, dopahar ya shaam?', '{date} को किस समय: सुबह, दोपहर या शाम?', '{date} அன்று எந்த நேரம்: காலை, மதியம் அல்லது மாலை?'],
  askAddress: ['Please send the house number and street, a landmark and the 6-digit pincode.', 'Ghar number aur gali, landmark aur 6 digit pincode bhejiye.', 'घर नंबर और गली, लैंडमार्क और 6 अंकों का पिनकोड भेजिए।', 'வீட்டு எண் மற்றும் தெரு, அடையாள இடம், 6 இலக்க பின்கோடு அனுப்புங்கள்.'],
  askHouse: ['Please send the house or flat number and the street.', 'Ghar ya flat number aur gali bhejiye.', 'घर या फ्लैट नंबर और गली भेजिए।', 'வீடு அல்லது ஃபிளாட் எண் மற்றும் தெரு அனுப்புங்கள்.'],
  askPincode: ['Please send your 6-digit pincode.', 'Apna 6 digit pincode bhejiye.', 'अपना 6 अंकों का पिनकोड भेजिए।', 'உங்கள் 6 இலக்க பின்கோடை அனுப்புங்கள்.'],
  askLandmark: ['Please send a landmark near the house (or say "no landmark").', 'Ghar ke paas koi landmark batayein (ya "no landmark" likhein).', 'घर के पास कोई लैंडमार्क बताइए (या "लैंडमार्क नहीं" लिखिए)।', 'வீட்டின் அருகில் ஓர் அடையாள இடம் சொல்லுங்கள் (அல்லது "no landmark").'],
  badPincode: ['{pincode} is not a valid pincode. A pincode has 6 digits. Please send it again.', '{pincode} sahi pincode nahi hai. Pincode 6 digit ka hota hai. Dobara bhejiye.', '{pincode} सही पिनकोड नहीं है। पिनकोड 6 अंकों का होता है। दोबारा भेजिए।', '{pincode} சரியான பின்கோடு அல்ல. பின்கோடு 6 இலக்கங்கள். மீண்டும் அனுப்புங்கள்.'],
  notServiceable: ['Sorry, we do not deliver to pincode {pincode}. Please send another address pincode.', 'Sorry, pincode {pincode} par delivery nahi hoti. Koi doosra pincode bhejiye.', 'माफ़ कीजिए, पिनकोड {pincode} पर डिलीवरी नहीं होती। कोई दूसरा पिनकोड भेजिए।', 'மன்னிக்கவும், {pincode} பின்கோடுக்கு டெலிவரி இல்லை. வேறு பின்கோடு அனுப்புங்கள்.'],

  confirmReattempt: ['Please confirm: we deliver again on {date}, {slot}. Reply "yes" to confirm.', 'Confirm karein: {date}, {slot} ko dobara delivery. "Haan" likhein.', 'पुष्टि करें: {date}, {slot} को दोबारा डिलीवरी। "हाँ" लिखें।', 'உறுதிப்படுத்துங்கள்: {date}, {slot} அன்று மீண்டும் டெலிவரி. "ஆம்" என அனுப்புங்கள்.'],
  confirmAddress: ['Please confirm the new address: {address}. Reply "yes" to confirm.', 'Naya address confirm karein: {address}. "Haan" likhein.', 'नया पता पुष्टि करें: {address}। "हाँ" लिखें।', 'புதிய முகவரியை உறுதிப்படுத்துங்கள்: {address}. "ஆம்" என அனுப்புங்கள்.'],
  confirmPrepaid: ['Shall we switch this order to online payment and send you a payment link for ₹{amount}? Reply "yes" to confirm.', 'Is order ko online payment mein badal kar ₹{amount} ka payment link bhejein? "Haan" likhein.', 'क्या इस ऑर्डर को ऑनलाइन भुगतान में बदलकर ₹{amount} का पेमेंट लिंक भेजें? "हाँ" लिखें।', 'இந்த ஆர்டரை ஆன்லைன் கட்டணமாக மாற்றி ₹{amount} பேமெண்ட் லிங்க் அனுப்பலாமா? "ஆம்" என அனுப்புங்கள்.'],
  confirmRto: ['Shall we cancel the delivery and return the order to {brand}? Reply "yes" to confirm.', 'Delivery cancel karke order {brand} ko wapas bhej dein? "Haan" likhein.', 'क्या डिलीवरी रद्द करके ऑर्डर {brand} को वापस भेज दें? "हाँ" लिखें।', 'டெலிவரியை ரத்து செய்து ஆர்டரை {brand}-க்கு திருப்பி அனுப்பலாமா? "ஆம்" என அனுப்புங்கள்.'],

  doneReattempt: ['Done. Delivery is booked for {date}, {slot}. Please keep your phone on.', 'Ho gaya. Delivery {date}, {slot} ko book hai. Phone on rakhiyega.', 'हो गया। डिलीवरी {date}, {slot} को तय है। कृपया फ़ोन चालू रखें।', 'முடிந்தது. {date}, {slot} அன்று டெலிவரி பதிவு செய்யப்பட்டது. போனை ஆனில் வைத்திருங்கள்.'],
  doneAddress: ['Done. Your address is updated to: {address}.', 'Ho gaya. Address update ho gaya: {address}.', 'हो गया। आपका पता बदल दिया गया है: {address}।', 'முடிந்தது. முகவரி புதுப்பிக்கப்பட்டது: {address}.'],
  donePrepaid: ['Done. Pay securely here: {link}', 'Ho gaya. Yahan payment karein: {link}', 'हो गया। यहाँ भुगतान करें: {link}', 'முடிந்தது. இங்கே செலுத்துங்கள்: {link}'],
  doneRto: ['Okay, the order is marked for return. Thank you for letting us know.', 'Theek hai, order return ke liye mark kar diya. Batane ke liye dhanyavaad.', 'ठीक है, ऑर्डर वापसी के लिए दर्ज कर दिया है। बताने के लिए धन्यवाद।', 'சரி, ஆர்டர் திருப்பி அனுப்பப் பதிவு செய்யப்பட்டது. தெரிவித்ததற்கு நன்றி.'],

  noPromise: ['I am sorry, I cannot offer discounts or refunds. I can fix your delivery: choose a new day and time, correct the address, pay online, or cancel.', 'Maaf kijiye, main discount ya refund nahi de sakta. Delivery theek kar sakta hoon: naya din aur time, address sudhaar, online payment, ya cancel.', 'माफ़ कीजिए, मैं छूट या रिफंड नहीं दे सकता। मैं डिलीवरी ठीक कर सकता हूँ: नया दिन और समय, पता सुधार, ऑनलाइन भुगतान, या रद्द।', 'மன்னிக்கவும், தள்ளுபடி அல்லது பணத்திருப்பம் தர இயலாது. டெலிவரியை சரிசெய்யலாம்: புதிய நாள்/நேரம், முகவரி திருத்தம், ஆன்லைன் கட்டணம், அல்லது ரத்து.'],
  abuseClose: ['I am sorry for the trouble. I will not disturb you further. Our team can help you if you need anything.', 'Pareshani ke liye maafi. Main aur message nahi karunga. Zaroorat ho to hamari team madad karegi.', 'परेशानी के लिए क्षमा करें। मैं आगे परेशान नहीं करूँगा। ज़रूरत हो तो हमारी टीम मदद करेगी।', 'சிரமத்திற்கு மன்னிக்கவும். இனி தொந்தரவு செய்ய மாட்டேன். தேவைப்பட்டால் எங்கள் குழு உதவும்.'],
  optOut: ['You are unsubscribed. We will not message you again.', 'Aapko unsubscribe kar diya gaya hai. Ab koi message nahi aayega.', 'आपको अनसब्सक्राइब कर दिया गया है। अब कोई मैसेज नहीं आएगा।', 'நீங்கள் விலக்கப்பட்டீர்கள். இனி செய்திகள் அனுப்பப்படாது.'],
  redirect: ['I can only help with your {brand} delivery. Should we deliver again (tell me day and time), change the address, or cancel?', 'Main sirf aapki {brand} delivery mein madad kar sakta hoon. Dobara delivery (din aur time batayein), address badlein, ya cancel?', 'मैं केवल आपकी {brand} डिलीवरी में मदद कर सकता हूँ। दोबारा डिलीवरी (दिन और समय बताइए), पता बदलें, या रद्द करें?', 'உங்கள் {brand} டெலிவரி குறித்து மட்டுமே உதவ முடியும். மீண்டும் டெலிவரி (நாள், நேரம்), முகவரி மாற்றம், அல்லது ரத்து?'],
  askChange: ['No problem. What should we change?', 'Koi baat nahi. Kya badalna hai?', 'कोई बात नहीं। क्या बदलना है?', 'பரவாயில்லை. எதை மாற்ற வேண்டும்?'],
  handoff: ['Our team will take this forward and contact you.', 'Hamari team aage aapse baat karegi.', 'हमारी टीम आगे आपसे संपर्क करेगी।', 'எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.'],
  writeFailed: ['I have noted your request, but our system is not responding right now. Our team will confirm it shortly.', 'Aapki request note kar li hai, par system abhi jawab nahi de raha. Team jald confirm karegi.', 'आपका अनुरोध दर्ज कर लिया है, पर सिस्टम अभी जवाब नहीं दे रहा। टीम जल्द पुष्टि करेगी।', 'உங்கள் கோரிக்கை குறிக்கப்பட்டது, ஆனால் கணினி தற்போது பதிலளிக்கவில்லை. குழு விரைவில் உறுதி செய்யும்.'],
  notAllowed: ['Sorry, that option is not available for this order.', 'Sorry, is order ke liye ye option available nahi hai.', 'माफ़ कीजिए, इस ऑर्डर के लिए यह विकल्प उपलब्ध नहीं है।', 'மன்னிக்கவும், இந்த ஆர்டருக்கு அந்த வசதி இல்லை.'],
  thanks: ['You are welcome. Your request is already recorded.', 'Dhanyavaad. Aapki request record ho chuki hai.', 'धन्यवाद। आपका अनुरोध दर्ज हो चुका है।', 'நன்றி. உங்கள் கோரிக்கை பதிவாகியுள்ளது.'],
  reminder: ['A gentle reminder about your {brand} delivery. Reply with a day and time, or say "cancel".', 'Aapki {brand} delivery ka reminder. Din aur time batayein, ya "cancel" likhein.', 'आपकी {brand} डिलीवरी की याद। दिन और समय बताइए, या "रद्द" लिखिए।', 'உங்கள் {brand} டெலிவரி நினைவூட்டல். நாள், நேரம் சொல்லுங்கள், அல்லது "ரத்து" என எழுதுங்கள்.'],
};

const COLUMN = { en: 0, hinglish: 1, hi: 2, ta: 3 };

function reply(key, language = 'en', values = {}) {
  const filled = { ...values };
  if (values.date) filled.date = formatDate(values.date, language);
  if (values.dates) filled.dates = values.dates.map((d) => formatDate(d, language)).join(', ');
  if (values.slot) filled.slot = SLOT_WORDS[language]?.[values.slot] || values.slot;
  return T[key][COLUMN[language] ?? 0].replace(/\{(\w+)\}/g, (_, name) => filled[name] ?? '');
}

module.exports = { reply, TEMPLATES: T };
