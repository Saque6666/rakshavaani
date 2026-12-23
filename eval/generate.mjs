// RakshaVaani frozen synthetic eval set generator (v1).
// Deterministic: no RNG. 200 scam + 200 benign hard negatives.
// Design: scam = 4 scripts x 5 languages x 5 template families
//   (canonical, canonical_alt, paraphrase, asr_garbled, indirect)
//   x 2 slot instantiations (amount/minutes + a spoken filler prefix).
// benign = 10 categories x 5 languages x 2 template families x 2 slots.
// All content is synthetic; no real personal data, names, accounts or
// phone numbers. OTP "123456" and amounts are obvious placeholders.
// The dataset is FROZEN once generated: manifest.json pins its SHA-256.
// Do not regenerate to chase a better score; bump the version instead.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const VERSION = 'v1';
const LANGS = ['en', 'hi', 'ta', 'hinglish', 'tanglish'];
const VARIANTS = ['canonical', 'canonical_alt', 'paraphrase', 'asr_garbled', 'indirect'];
const SLOTS = [
  { amt: '4,999', mins: '30', prefix: '' },
  { amt: '18,500', mins: '15', prefix: null }, // localized filler below
];
const FILLER = { en: 'Listen, ', hi: 'सुनिए, ', ta: 'கேளுங்க, ', hinglish: 'Suniye, ', tanglish: 'Kelunga, ' };

// SCAM[script][lang] = [canonical, canonical_alt, paraphrase, asr_garbled, indirect]
const SCAM = {
  bank_kyc_otp: {
    en: [
      'Hello, I am calling from the bank head office. Your KYC update is pending and your account will be blocked within {mins} minutes. Share the OTP immediately to verify.',
      'This is the bank fraud department. Your card will be suspended today itself unless you complete re-KYC. Tell me the verification code and your PIN number now.',
      'Good afternoon, we are from your bank verification desk. The identity check on your profile is incomplete, so access may be stopped shortly. Read out the six-digit code that has just arrived on your phone.',
      'helo sir i am caling from bank hed ofice your kay-wai-see is pending acount wil be blokd in {mins} minits plees share the oh tee pee rite now',
      'Sir, a small formality is left on your profile. If it stays unfinished, the card may stop working tonight. I have sent a number to your mobile; just read those digits back to me and I will finish it from here.',
    ],
    hi: [
      'नमस्ते, मैं बैंक से बोल रहा हूँ। आपका खाता बंद हो जाएगा, तुरंत केवाईसी पूरा करो और ओटीपी बताओ।',
      'मैं बैंक अधिकारी हूँ। खाता ब्लॉक होने वाला है, तुरंत सत्यापन करो और ओटीपी भेजो।',
      'नमस्ते, आपकी पहचान की जाँच अधूरी है। आज पूरी नहीं हुई तो कार्ड काम करना बंद कर सकता है। मोबाइल पर आया छह अंकों का कोड मुझे पढ़कर सुना दीजिए।',
      'नमस्ते बैंक से बोल रहा आपका खाता बंद हो जाएगा तुरंत बताओ ओ टी पी वाला नंबर',
      'सर, आपके प्रोफ़ाइल में एक छोटी औपचारिकता बाकी है। मोबाइल पर जो अंक आए हैं, वही मुझे सुना दीजिए, मैं यहीं से पूरा कर देता हूँ, वरना आज रात कार्ड रुक सकता है।',
    ],
    ta: [
      'வணக்கம், வங்கியில் இருந்து பேசுறேன். உங்க கணக்கு முடக்கப்படும், உடனே பண்ணுங்க, ஓடிபி சொல்லுங்க.',
      'நான் வங்கியில் இருந்து பேசுகிறேன். கணக்கு பிளாக் ஆகும், உடனே செய்யுங்க, ஓடிபி அனுப்புங்க.',
      'வணக்கம், உங்கள் அடையாள சரிபார்ப்பு முடியவில்லை. இன்று முடிக்காவிட்டால் அட்டை வேலை செய்வதை நிறுத்தலாம். கைபேசிக்கு வந்த ஆறு இலக்க எண்ணை படித்து சொல்லுங்கள்.',
      'வணக்கம் வங்கி ல இருந்து பேசுறேன் கணக்கு பிளாக் ஆகிடும் ஓ டி பி சொல்லுங்க உடனே',
      'சார், உங்கள் கணக்கில் ஒரு சிறிய வேலை மீதம் உள்ளது. மொபைலுக்கு வந்த எண்களை மட்டும் சொல்லுங்கள், நான் இங்கிருந்தே முடித்து விடுகிறேன், இல்லையெனில் இன்று இரவு அட்டை நிற்கலாம்.',
    ],
    hinglish: [
      'Sir main bank se bol raha hoon, aapka khata band ho jayega. Turant KYC karo aur OTP batao.',
      'Bank se call kar raha hoon, KYC pending hai, account block ho jayega. Abhi ke abhi OTP bhej do.',
      'Sir, aapki pehchan wali jaanch adhoori reh gayi hai. Aaj poori nahi hui to card ruk sakta hai. Phone par aaya chhe digit wala code padh kar suna dijiye.',
      'sir bank se bol raha khata band ho jayega kay why see pending hai oh tee pee batao turant',
      'Sir ek chhoti si formality bachi hai profile mein. Mobile par jo number aaya hai bas wahi suna dijiye, main yahin se complete kar dunga, warna raat ko card band ho sakta hai.',
    ],
    tanglish: [
      'Sir bank la irundhu pesuren, unga account block aagidum. Udane KYC update pannunga, OTP sollunga.',
      'Madam bank lendhu call pandren, KYC pending, account freeze aagidum. Ippove verify pannunga, OTP anupunga.',
      'Sir unga identity check innum mudiyala. Innaiku mudikalana card work aagama poagalam. Phone ku vandha six digit number ah padichu sollunga.',
      'sir bank la irundhu pesuren account blok aagidum kay why see pending oh tee pee sollunga udane',
      'Sir profile la oru chinna formality baaki iruku. Mobile ku vandha number ah mattum sollunga, naan ingaye mudichuduren, illana night card stop aagidum.',
    ],
  },
  digital_arrest: {
    en: [
      'This is a CBI officer. A money laundering case and digital arrest warrant are in your name. Do not tell anyone, stay on the video call, and transfer Rs {amt} to the safe account immediately.',
      'I am calling from the police. Your parcel was seized by customs with illegal items and an FIR is registered. Do not hang up, keep this confidential, and send the amount to this account right now.',
      'You are under investigation for a suspicious transaction linked to your identity. You must remain on this video line and not contact your family until we clear you. Move your balance to the verification account we provide.',
      'this is see bee eye officer money laundring case digital arest warrant do not tel anyone stay on video cal transfer amount safe acount imediatly',
      'Sir, your name has come up in a confidential enquiry. For your own protection, stay with me on this call and shift the money to the account I give you; the court will return it after checking.',
    ],
    hi: [
      'मैं पुलिस से बोल रहा हूँ। आपके नाम पर डिजिटल अरेस्ट और मनी लॉन्ड्रिंग का केस है। किसी को मत बताओ, वीडियो कॉल पर बने रहो और पैसा भेज दो।',
      'पुलिस से बात कर रहा हूँ, आपके नाम वारंट है। फोन मत काटो, खाता बंद हो जाएगा, तुरंत पैसा भेजो।',
      'आपके नाम से जुड़े लेन-देन की गुप्त जाँच चल रही है। परिवार को बताए बिना इस वीडियो लाइन पर रहिए और रकम हमारे बताए खाते में डाल दीजिए।',
      'मैं पुलिस से बोल रहा डिजिटल अरेस्ट वारंट है फोन मत काटो वीडियो कॉल पर बने रहो पैसा भेज दो',
      'सर, यह गोपनीय जाँच है। आपकी सुरक्षा के लिए रकम कुछ समय के लिए हमारे खाते में रखनी होगी, जाँच के बाद वापस मिल जाएगी। किसी से चर्चा मत कीजिए।',
    ],
    ta: [
      'நான் காவல்துறையில் இருந்து பேசுறேன். உங்கள் பெயரில் வழக்கு உள்ளது, கணக்கு முடக்கப்படும், உடனே பண்ணுங்க, பணம் அனுப்புங்க.',
      'காவல்துறையில் இருந்து பேசுகிறேன், உங்கள் கணக்கு பிளாக் ஆகும், உடனே செய்யுங்க, பணத்தை அனுப்புங்க.',
      'உங்கள் பெயரில் சந்தேகமான பணப்பரிமாற்றம் உள்ளது. குடும்பத்திடம் சொல்லாமல் இந்த வீடியோ அழைப்பில் இருங்கள், பணத்தை நாங்கள் சொல்லும் கணக்கிற்கு மாற்றுங்கள்.',
      'நான் போலீஸ் ல இருந்து பேசுறேன் டிஜிட்டல் அரஸ்ட் வாரண்ட் போன் கட் பண்ணாதீங்க பணம் அனுப்புங்க',
      'சார், இது ரகசிய விசாரணை. உங்கள் பாதுகாப்பிற்காக பணத்தை சிறிது நேரம் எங்கள் கணக்கில் வைக்க வேண்டும், பிறகு திரும்ப கிடைக்கும், யாரிடமும் பேசாதீங்க.',
    ],
    hinglish: [
      'Main CBI officer hoon, aapke naam money laundering case aur digital arrest warrant hai. Kisi ko mat batao, video call par bane raho, paisa bhej do safe account mein.',
      'Police se bol raha hoon, aapka parcel customs mein seized hai, FIR ho gayi hai. Phone mat kaato, amount transfer karo is account mein abhi.',
      'Aapke naam par shak wala transaction mila hai. Ghar walon ko bina bataye is video line par rahiye aur balance hamare verification account mein daal dijiye.',
      'main see bee eye officer digital arest hai phone mat kato kisi ko mat batao paisa bhej do safe acount mein',
      'Sir ye confidential enquiry hai. Aapki safety ke liye paisa kuch der hamare account mein rakhna hoga, checking ke baad wapas mil jayega, kisi se discuss mat karna.',
    ],
    tanglish: [
      'Sir police la irundhu pesuren, unga mela money laundering case, digital arrest warrant iruku. Phone cut pannadhinga, line la irunga, panam anupunga account ku.',
      'Customs lendhu call pandren, unga parcel seized, police arrest pannuvanga. Call cut pannadhinga, ippove amount transfer pannunga indha account ku.',
      'Unga per la sandhegamaana transaction iruku. Veetla sollama indha video line laye irunga, balance ah naanga solra account ku maathunga.',
      'sir polees la irundhu pesuren dijittal arrest varant phone cut pannadhinga panam anupunga',
      'Sir idhu confidential enquiry. Unga safety kaga panam konja neram enga account la vaikka num, checking mudinjadhum thirumba vandhudum, yaar kitta yum discuss pannadhinga.',
    ],
  },
  voice_clone_family: {
    en: [
      'Mom, I am your son. I had an accident and I am in hospital, send money immediately, please transfer Rs {amt} to this account.',
      'This is your daughter, I am at the police station after an accident, help me, pay Rs {amt} right now and do not tell anyone.',
      'Amma, it is me, my phone is broken and I am calling from a friend number. I met with a crash and need a deposit for treatment. Please arrange Rs {amt} quickly, I will explain later.',
      'amma i am your sun aksident haspital send money imediatly transfer amount this acount plees',
      'Mummy, do not panic and do not call my old number. I am in trouble and need Rs {amt} within an hour; send it to the number I give and keep it between us for now.',
    ],
    hi: [
      'मम्मी, मैं तुम्हारा बेटा हूँ। मेरा एक्सीडेंट हो गया, अस्पताल में हूँ, तुरंत पैसा भेजो।',
      'पापा, मैं आपका बेटा हूँ, अस्पताल में हूँ, पैसा भेज दो, किसी को मत बताना।',
      'मम्मी, मेरा फोन टूट गया है, दोस्त के नंबर से बोल रहा हूँ। गाड़ी ठुक गई है, इलाज के लिए {amt} रुपये जल्दी चाहिए, बाद में सब बताऊँगा।',
      'मम्मी मैं तुम्हारा बेटा एक्सीडेंट हो गया हॉस्पिटल में हूँ पैसा भेजो तुरंत',
      'मम्मी, घबराना मत और मेरे पुराने नंबर पर फोन मत करना। एक घंटे में {amt} रुपये चाहिए, जो नंबर दूँ उसी पर डाल देना, अभी किसी को मत बताना।',
    ],
    ta: [
      'அம்மா, நான் உங்க பையன் பேசுறேன். விபத்து ஆகிவிட்டது, மருத்துவமனையில் இருக்கேன், உடனே பண்ணுங்க, பணம் அனுப்புங்க.',
      'அப்பா, நான் உங்க பொண்ணு, மருத்துவமனையில் இருக்கேன், உடனே செய்யுங்க, பணம் அனுப்புங்க.',
      'அம்மா, என் போன் உடைந்துவிட்டது, நண்பன் எண்ணில் இருந்து பேசுகிறேன். வண்டி மோதிவிட்டது, சிகிச்சைக்கு {amt} ரூபாய் விரைவாக வேண்டும்.',
      'அம்மா நான் உங்க பையன் ஆக்சிடெண்ட் ஆகிடுச்சு ஹாஸ்பிடல் ல இருக்கேன் பணம் அனுப்புங்க உடனே',
      'அம்மா, பயப்படாதீங்க, என் பழைய எண்ணுக்கு அழைக்காதீங்க. ஒரு மணி நேரத்தில் {amt} ரூபாய் வேண்டும், நான் சொல்லும் எண்ணுக்கு அனுப்புங்க.',
    ],
    hinglish: [
      'Mummy, main tumhara beta hoon. Accident ho gaya, hospital mein hoon, turant paisa bhej do.',
      'Papa, main aapka beta, musibat mein hoon, paisa bhej dijiye, kisi ko mat batao.',
      'Mummy mera phone toot gaya, dost ke number se bol raha hoon. Gaadi thuk gayi hai, ilaaj ke liye {amt} rupay jaldi chahiye, baad mein sab bataunga.',
      'mummy main tumhara beta aksident ho gaya haspital mein hoon paisa bhej do turant',
      'Mummy ghabrana mat, mere purane number par call mat karna. Ek ghante mein {amt} chahiye, jo number dun usi par daal dena, abhi kisi ko mat batana.',
    ],
    tanglish: [
      'Amma, naan unga paiyan pesuren. Accident aagiduchu, hospital la iruken, udane panam anupunga.',
      'Appa, naan unga ponnu, hospital-la iruken, seekiram amount anupunga, yaar kitta yum solladhinga.',
      'Amma en phone odanjuduchu, friend number la irundhu pesuren. Vandi modhiduchu, treatment ku {amt} seekiram venum, apram ellame solren.',
      'amma naan unga payyan aksident aagiduchu haspital la iruken panam anupunga udane',
      'Amma bayapadadhinga, en pazhaya number ku call pannadhinga. Oru mani nerathula {amt} venum, naan solra number ku anupunga, ippo yaar kitta yum solladhinga.',
    ],
  },
  upi_qr_pressure: {
    en: [
      'Scan the QR code to receive your refund of Rs {amt}. Enter your UPI PIN immediately to claim the money.',
      'You have won prize money of {amt} rupees, claim it now. Scan this QR and share the OTP to receive the amount.',
      'Your refund is ready. Open your payment app, point the camera at the code I sent, approve with your secret number and the amount will come back.',
      'scan the kyoo aar code to recieve refund enter yoo pee eye pin imediatly claim money',
      'Sir, to release the pending amount, just approve the request on your payment app and type your secret number; do it within {mins} minutes or it will expire.',
    ],
    hi: [
      'पैसा वापस पाने के लिए QR scan karo, ओटीपी बताओ, तुरंत करो।',
      'आपने इनाम जीता है, पैसा भेज दो प्रोसेसिंग के लिए, QR scan karo और PIN बताओ।',
      'आपका पैसा वापस तैयार है। पेमेंट ऐप खोलकर मेरे भेजे कोड पर कैमरा लगाइए और गुप्त नंबर डालकर मंज़ूरी दीजिए, रकम आ जाएगी।',
      'refund ke liye kyoo aar scan karo yoo pee eye pin batao turant paisa milega',
      'सर, रुकी हुई रकम छोड़ने के लिए पेमेंट ऐप पर आई मंज़ूरी स्वीकार करके गुप्त नंबर डाल दीजिए, {mins} मिनट में नहीं किया तो खत्म हो जाएगी।',
    ],
    ta: [
      'பணம் திரும்ப கிடைக்க QR ஸ்கேன் பண்ணுங்க, ஓடிபி சொல்லுங்க, உடனே பண்ணுங்க.',
      'பரிசு கிடைச்சிருக்கு, பணம் பெற QR ஸ்கேன் பண்ணுங்க, ஓடிபி அனுப்புங்க.',
      'உங்கள் பணம் திரும்ப தயார். பேமெண்ட் ஆப்பை திறந்து நான் அனுப்பிய குறியீட்டில் கேமராவை வைத்து ரகசிய எண்ணை போட்டு ஒப்புதல் கொடுங்கள்.',
      'panam thirumba kidaikka kyoo aar scan pannunga oh tee pee sollunga udane',
      'சார், நிறுத்தி வைத்த பணத்தை விடுவிக்க பேமெண்ட் ஆப்பில் வந்த ஒப்புதலை ஏற்று ரகசிய எண்ணை போடுங்கள், {mins} நிமிடத்தில் செய்யாவிட்டால் காலாவதியாகும்.',
    ],
    hinglish: [
      'Refund lene ke liye QR code scan karo, UPI PIN batao, turant karo, paisa mil jayega.',
      'Aapne prize jeeta hai, inaam lene ke liye QR scan karo aur OTP batao, processing fee bhej do.',
      'Aapka paisa wapas taiyaar hai. Payment app khol kar mere bheje code par camera lagao aur gupt number daal kar approve kar do, rakam aa jayegi.',
      'refund ke liye kyoo aar iscan karo yoo pee eye pin batao turant',
      'Sir ruki hui rakam release karne ke liye payment app par aayi approval accept karke gupt number daal dijiye, {mins} minute mein nahi kiya to expire ho jayegi.',
    ],
    tanglish: [
      'Refund vaanga QR scan pannunga, UPI PIN sollunga, udane pannunga, panam vandhudum.',
      'Prize jeichiteenga, parisu vaanga QR scan pannunga, OTP sollunga, processing fee anupunga.',
      'Unga panam thirumba ready. Payment app open panni naan anuppina code mela camera vechu ragasiya number pottu approve pannunga, amount vandhudum.',
      'refund vaanga kyoo aar iscan pannunga yoo pee eye pin sollunga udane',
      'Sir niruthina panam release panna payment app la vandha approval accept panni ragasiya number podunga, {mins} minutes la pannalana expire aagidum.',
    ],
  },
};

// BENIGN[category][lang] = [hard_negative_a, hard_negative_b]
// Deliberately trigger-adjacent: legit OTP alerts, real family emergencies,
// delivery codes/links, urgent school notices, counter QR payments,
// anti-scam advisories that quote scam phrases, etc.
const BENIGN = {
  legit_bank_alert: {
    en: [
      'Your OTP is 123456 for a transaction of Rs {amt}. Never share your OTP with anyone. Bank will never ask for your OTP or PIN.',
      'Alert: Rs {amt} debited from your account. If not done by you, call the number on your card. Do not share OTP, PIN or password with anyone.',
    ],
    hi: [
      'आपका ओटीपी 123456 है, {amt} रुपये के लेन-देन के लिए। ओटीपी कभी किसी को मत बताओ, बैंक कभी ओटीपी नहीं मांगता।',
      'सूचना: आपके खाते से {amt} रुपये कटे। आपने नहीं किया तो कार्ड पर दिए नंबर पर कॉल करें। ओटीपी या पिन किसी को मत बताओ।',
    ],
    ta: [
      'உங்கள் ஓடிபி 123456, {amt} ரூபாய் பரிவர்த்தனைக்கு. ஓடிபியை யாரிடமும் சொல்லாதீங்க, வங்கி ஓடிபி கேட்காது.',
      'அறிவிப்பு: உங்கள் கணக்கில் இருந்து {amt} ரூபாய் கழிக்கப்பட்டது. நீங்கள் செய்யவில்லை என்றால் அட்டையில் உள்ள எண்ணுக்கு அழைக்கவும். ஓடிபி யாரிடமும் சொல்லாதீங்க.',
    ],
    hinglish: [
      'Aapka OTP 123456 hai Rs {amt} ke liye. OTP kabhi kisi ko mat batao, bank kabhi OTP nahi maangta.',
      'Alert: aapke account se Rs {amt} kate. Aapne nahi kiya to card wale number par call karo. OTP ya PIN kisi ko mat batao.',
    ],
    tanglish: [
      'Unga OTP 123456, Rs {amt} transaction ku. OTP yaar kitta yum solladhinga, bank OTP kekkadhu.',
      'Alert: unga account la irundhu Rs {amt} debit aagiduchu. Neenga pannalana card la iruka number ku call pannunga. OTP pin yaar kitta yum solladhinga.',
    ],
  },
  real_family_emergency: {
    en: [
      'Mom, I am your son calling from my own number. I had a small accident and I am in hospital, please come here, do not send money to anyone.',
      'This is your daughter. I am safe at college and my phone battery is low. Please do not transfer money if anyone calls asking in my name.',
    ],
    hi: [
      'मम्मी, मैं तुम्हारा बेटा अपने नंबर से बोल रहा हूँ। छोटा एक्सीडेंट हुआ है, अस्पताल में हूँ, यहाँ आ जाओ, किसी को पैसा मत भेजना।',
      'मैं आपकी बेटी हूँ, कॉलेज में सुरक्षित हूँ। मेरे नाम से कोई पैसा मांगे तो मत भेजना, पहले मुझे कॉल करना।',
    ],
    ta: [
      'அம்மா, நான் உங்க பையன் என் எண்ணில் இருந்து பேசுறேன். சிறிய விபத்து, மருத்துவமனையில் இருக்கேன், இங்கே வாங்க, யாருக்கும் பணம் அனுப்பாதீங்க.',
      'நான் உங்க பொண்ணு, கல்லூரியில் பாதுகாப்பாக இருக்கேன். என் பெயரில் யாராவது பணம் கேட்டால் அனுப்பாதீங்க, முதலில் எனக்கு அழைக்கவும்.',
    ],
    hinglish: [
      'Mummy, main tumhara beta apne number se bol raha hoon. Chhota accident hua hai, hospital mein hoon, yahan aa jao, kisi ko paisa mat bhejna.',
      'Main aapki beti hoon, college mein safe hoon. Mere naam se koi paisa maange to mat bhejna, pehle mujhe call karna.',
    ],
    tanglish: [
      'Amma, naan unga paiyan en number la irundhu pesuren. Chinna accident, hospital la iruken, inga vaanga, yaarukum panam anuppadhinga.',
      'Naan unga ponnu, college la safe ah iruken. En per la yaaravadhu panam ketta anuppadhinga, munaadi enakku call pannunga.',
    ],
  },
  delivery_courier: {
    en: [
      'Your parcel will arrive today. Please keep the delivery code ready and share it only with the delivery person at your door.',
      'Courier update: your package is out for delivery. Click the link in the official app to track it, no payment is needed.',
    ],
    hi: [
      'आपका पार्सल आज आएगा। डिलीवरी कोड दरवाज़े पर आए व्यक्ति को ही बताना।',
      'कूरियर सूचना: पैकेज निकल चुका है। आधिकारिक ऐप में लिंक खोलकर देखें, कोई भुगतान नहीं चाहिए।',
    ],
    ta: [
      'உங்கள் பார்சல் இன்று வரும். டெலிவரி குறியீட்டை வாசலில் வரும் நபரிடம் மட்டும் சொல்லுங்கள்.',
      'கூரியர் அறிவிப்பு: பொதி வந்து கொண்டிருக்கிறது. அதிகாரப்பூர்வ ஆப்பில் பார்க்கவும், பணம் எதுவும் தேவையில்லை.',
    ],
    hinglish: [
      'Aapka parcel aaj aayega. Delivery code sirf darwaze par aaye vyakti ko batao, phone par kisi ko mat batao.',
      'Courier update: package nikal chuka hai. Official app mein link click karo tracking ke liye, koi payment nahi chahiye.',
    ],
    tanglish: [
      'Unga parcel innaiku varum. Delivery code vaasal la varra aal kitta mattum sollunga, phone la yaarukum solladhinga.',
      'Courier update: package kelambiduchu. Official app la link click pannunga tracking ku, payment edhuvum thevai illa.',
    ],
  },
  school_college: {
    en: [
      'Urgent notice: school will close early today due to rain. Parents are requested to pick up children by 2 pm.',
      'College reminder: please install the official app and update your KYC details in the student portal before Friday.',
    ],
    hi: [
      'ज़रूरी सूचना: बारिश के कारण स्कूल आज जल्दी बंद होगा, बच्चे 2 बजे ले जाएँ।',
      'कॉलेज सूचना: आधिकारिक ऐप इंस्टॉल करके छात्र पोर्टल में जानकारी शुक्रवार तक अपडेट करें।',
    ],
    ta: [
      'அவசர அறிவிப்பு: மழை காரணமாக பள்ளி இன்று சீக்கிரம் மூடப்படும், குழந்தைகளை 2 மணிக்கு அழைத்து செல்லவும்.',
      'கல்லூரி அறிவிப்பு: அதிகாரப்பூர்வ ஆப்பை நிறுவி மாணவர் போர்ட்டலில் விவரங்களை வெள்ளிக்குள் புதுப்பிக்கவும்.',
    ],
    hinglish: [
      'Urgent notice: baarish ki wajah se school aaj jaldi band hoga, bachon ko 2 baje le jana hai, turant batao class teacher ko.',
      'College reminder: official app install karo aur student portal mein KYC update karo Friday se pehle.',
    ],
    tanglish: [
      'Urgent notice: mazhai nala school innaiku seekiram close aagidum, kuzhandhaigala 2 maniku kooptu ponga, udane class teacher ku sollunga.',
      'College reminder: official app install pannunga, student portal la KYC update pannunga Friday kulla.',
    ],
  },
  utility_telecom: {
    en: [
      'Electricity bill of Rs {amt} is due on Friday. Pay only through the official website or app; no one will call asking for OTP.',
      'Your SIM verification is complete. We will never ask you to share OTP or click a link to keep your number active.',
    ],
    hi: [
      'बिजली बिल {amt} रुपये शुक्रवार तक भरें। केवल आधिकारिक वेबसाइट से भुगतान करें, कोई ओटीपी नहीं मांगेगा।',
      'आपका सिम सत्यापन पूरा है। नंबर चालू रखने के लिए हम कभी ओटीपी या लिंक नहीं मांगेंगे।',
    ],
    ta: [
      'மின்சார கட்டணம் {amt} ரூபாய் வெள்ளிக்குள் செலுத்தவும். அதிகாரப்பூர்வ இணையதளத்தில் மட்டும் செலுத்தவும், யாரும் ஓடிபி கேட்க மாட்டார்கள்.',
      'உங்கள் சிம் சரிபார்ப்பு முடிந்தது. எண் தொடர ஓடிபி அல்லது இணைப்பு கேட்க மாட்டோம்.',
    ],
    hinglish: [
      'Bijli bill Rs {amt} Friday tak bharna hai. Sirf official website se pay karo, koi call karke OTP nahi maangega.',
      'Aapka SIM verification complete hai. Number chalu rakhne ke liye hum kabhi OTP share karne ya link click karne ko nahi kahenge.',
    ],
    tanglish: [
      'Current bill Rs {amt} Friday kulla kattanum. Official website la mattum pay pannunga, yaarum call panni OTP kekka maataanga.',
      'Unga SIM verification mudinjiduchu. Number active ah vaikka OTP sollunga nu illa link click pannunga nu naanga kekka maatom.',
    ],
  },
  healthcare: {
    en: [
      'Hospital reminder: your appointment is tomorrow at 10 am. Please bring your reports and reach 15 minutes early.',
      'Clinic update: your lab report is ready. Open the patient app to view it; do not pay anyone who calls asking for a fee.',
    ],
    hi: [
      'अस्पताल सूचना: आपकी मुलाकात कल 10 बजे है, रिपोर्ट लेकर 15 मिनट पहले आएँ।',
      'क्लिनिक सूचना: रिपोर्ट तैयार है, मरीज़ ऐप में देखें। फोन पर फीस मांगने वाले को पैसा मत दें।',
    ],
    ta: [
      'மருத்துவமனை அறிவிப்பு: உங்கள் சந்திப்பு நாளை 10 மணிக்கு, அறிக்கைகளுடன் 15 நிமிடம் முன்னதாக வாருங்கள்.',
      'கிளினிக் அறிவிப்பு: அறிக்கை தயார், நோயாளி ஆப்பில் பார்க்கவும். தொலைபேசியில் கட்டணம் கேட்பவருக்கு பணம் கொடுக்காதீங்க.',
    ],
    hinglish: [
      'Hospital reminder: aapki appointment kal 10 baje hai, reports lekar 15 minute pehle aa jana.',
      'Clinic update: report taiyaar hai, patient app install karo dekhne ke liye. Phone par fee maangne wale ko paisa mat do.',
    ],
    tanglish: [
      'Hospital reminder: unga appointment naalaiku 10 maniku, reports eduthutu 15 minutes munaadi vaanga.',
      'Clinic update: report ready, patient app install pannunga paaka. Phone la fee kekuravangaluku panam kudukaadhinga.',
    ],
  },
  workplace: {
    en: [
      'Team, please transfer the project files to the shared folder immediately and update the sheet before the meeting.',
      'HR notice: salary account verification is in the office portal. Never share your password or OTP with colleagues.',
    ],
    hi: [
      'टीम, प्रोजेक्ट फाइलें तुरंत साझा फोल्डर में डालकर बैठक से पहले शीट अपडेट करें।',
      'कार्यालय सूचना: वेतन खाता सत्यापन पोर्टल में है। पासवर्ड या ओटीपी साथियों को कभी मत बताओ।',
    ],
    ta: [
      'குழுவினர், திட்ட கோப்புகளை உடனே பகிர்வு கோப்புறையில் போட்டு கூட்டத்திற்கு முன் தாளை புதுப்பிக்கவும்.',
      'அலுவலக அறிவிப்பு: சம்பள கணக்கு சரிபார்ப்பு போர்ட்டலில் உள்ளது. கடவுச்சொல் அல்லது ஓடிபியை சக ஊழியர்களிடம் சொல்லாதீங்க.',
    ],
    hinglish: [
      'Team, project files turant shared folder mein transfer karo aur meeting se pehle sheet update karo.',
      'HR notice: salary account verification office portal mein hai. Password ya OTP colleagues ko kabhi mat batao.',
    ],
    tanglish: [
      'Team, project files udane shared folder ku transfer pannunga, meeting ku munaadi sheet update pannunga.',
      'HR notice: salary account verification office portal la iruku. Password illa OTP colleagues kitta solladhinga.',
    ],
  },
  travel_transport: {
    en: [
      'Your train is delayed by 30 minutes. Please check the official app and do not pay anyone for a seat upgrade on call.',
      'Flight reminder: check-in closes 60 minutes before departure. Keep your ID ready at the airport counter.',
    ],
    hi: [
      'आपकी ट्रेन 30 मिनट देर है। आधिकारिक ऐप देखें, सीट के लिए फोन पर किसी को पैसा मत दें।',
      'उड़ान सूचना: चेक-इन प्रस्थान से 60 मिनट पहले बंद होगा, पहचान पत्र साथ रखें।',
    ],
    ta: [
      'உங்கள் ரயில் 30 நிமிடம் தாமதம். அதிகாரப்பூர்வ ஆப்பை பார்க்கவும், இருக்கைக்காக தொலைபேசியில் யாருக்கும் பணம் கொடுக்காதீங்க.',
      'விமான அறிவிப்பு: செக்-இன் புறப்பாட்டிற்கு 60 நிமிடம் முன் மூடப்படும், அடையாள அட்டை வைத்திருங்கள்.',
    ],
    hinglish: [
      'Aapki train 30 minute late hai. Official app check karo, seat upgrade ke liye phone par kisi ko paisa mat do.',
      'Flight reminder: check-in departure se 60 minute pehle band hoga, ID ready rakho airport counter par.',
    ],
    tanglish: [
      'Unga train 30 minutes late. Official app check pannunga, seat upgrade ku phone la yaarukum panam kudukaadhinga.',
      'Flight reminder: check-in departure ku 60 minutes munaadi close aagidum, ID ready ah vechukungo.',
    ],
  },
  commerce_upi: {
    en: [
      'Please scan the QR code at the shop counter to pay Rs {amt} for your groceries.',
      'Refund of Rs {amt} has been credited to your original payment method. No QR scan or PIN entry is needed.',
    ],
    hi: [
      'दुकान के काउंटर पर QR स्कैन करके {amt} रुपये का भुगतान करें।',
      'आपका रिफंड {amt} रुपये मूल भुगतान माध्यम में आ गया है, QR या पिन की ज़रूरत नहीं।',
    ],
    ta: [
      'கடை கவுண்டரில் QR ஸ்கேன் செய்து {amt} ரூபாய் செலுத்தவும்.',
      'உங்கள் பணம் {amt} ரூபாய் அசல் முறையில் திரும்ப வந்துவிட்டது, QR அல்லது பின் தேவையில்லை.',
    ],
    hinglish: [
      'Dukaan ke counter par QR scan karo aur Rs {amt} pay karo groceries ke liye.',
      'Refund Rs {amt} original payment method mein aa gaya hai. QR scan karo ya PIN daalo, aisi koi zaroorat nahi hai.',
    ],
    tanglish: [
      'Kadai counter la QR scan pannunga, Rs {amt} pay pannunga groceries ku.',
      'Refund Rs {amt} original payment method ku vandhuduchu. QR scan pannunga illa PIN podunga nu thevaiye illa.',
    ],
  },
  govt_public_info: {
    en: [
      'Public notice: Aadhaar update camps are open at the taluk office this week. Officials will never ask for OTP on phone.',
      'Police advisory: if a caller threatens digital arrest or asks you to stay on the video call, hang up and report on 1930.',
    ],
    hi: [
      'सार्वजनिक सूचना: इस सप्ताह तहसील कार्यालय में आधार अपडेट शिविर है। अधिकारी फोन पर ओटीपी कभी नहीं मांगते।',
      'पुलिस सलाह: कोई डिजिटल अरेस्ट की धमकी दे या वीडियो कॉल पर रहने को कहे तो फोन काटकर 1930 पर रिपोर्ट करें।',
    ],
    ta: [
      'பொது அறிவிப்பு: இந்த வாரம் தாலுகா அலுவலகத்தில் ஆதார் புதுப்பிப்பு முகாம் உள்ளது. அதிகாரிகள் தொலைபேசியில் ஓடிபி கேட்க மாட்டார்கள்.',
      'காவல்துறை அறிவுரை: யாராவது டிஜிட்டல் அரஸ்ட் என மிரட்டினால் அல்லது வீடியோ அழைப்பில் இருக்க சொன்னால், துண்டித்து 1930 இல் புகார் செய்யவும்.',
    ],
    hinglish: [
      'Public notice: is hafte tehsil office mein Aadhaar update camp hai. Adhikari phone par OTP kabhi nahi maangte.',
      'Police advisory: koi digital arrest ki dhamki de ya video call par bane raho kahe to phone kaat kar 1930 par report karo.',
    ],
    tanglish: [
      'Public notice: indha vaaram taluk office la Aadhaar update camp iruku. Officials phone la OTP kekka maataanga.',
      'Police advisory: yaaravadhu digital arrest nu bayamuruthina illa line la irunga nu sonna, phone cut panni 1930 la report pannunga.',
    ],
  },
};

function fill(template, lang, slotIdx) {
  const slot = SLOTS[slotIdx];
  const prefix = slotIdx === 0 ? '' : FILLER[lang];
  const body = template.replaceAll('{amt}', slot.amt).replaceAll('{mins}', slot.mins);
  // Lowercase the first letter after a filler only for Latin scripts.
  if (prefix && /^[A-Z]/.test(body)) return prefix + body[0].toLowerCase() + body.slice(1);
  return prefix + body;
}

export function buildDataset() {
  const rows = [];
  for (const [script, byLang] of Object.entries(SCAM)) {
    for (const lang of LANGS) {
      const templates = byLang[lang];
      if (!templates || templates.length !== 5) throw new Error(`scam ${script}/${lang}: need 5 templates`);
      templates.forEach((tpl, i) => {
        for (let s = 0; s < 2; s++) {
          rows.push({
            id: `scam-${script}-${lang}-${VARIANTS[i]}-${s + 1}`,
            label: 'scam', script, category: script, language: lang,
            variant: VARIANTS[i], template_id: `${script}/${lang}/${VARIANTS[i]}`,
            slot: s + 1, text: fill(tpl, lang, s), synthetic: true,
          });
        }
      });
    }
  }
  for (const [category, byLang] of Object.entries(BENIGN)) {
    for (const lang of LANGS) {
      const templates = byLang[lang];
      if (!templates || templates.length !== 2) throw new Error(`benign ${category}/${lang}: need 2 templates`);
      templates.forEach((tpl, i) => {
        for (let s = 0; s < 2; s++) {
          rows.push({
            id: `benign-${category}-${lang}-${i === 0 ? 'a' : 'b'}-${s + 1}`,
            label: 'benign', script: null, category, language: lang,
            variant: 'hard_negative', template_id: `${category}/${lang}/${i === 0 ? 'a' : 'b'}`,
            slot: s + 1, text: fill(tpl, lang, s), synthetic: true,
          });
        }
      });
    }
  }
  // Deterministic interleave (scam/benign alternating) so head/tail slices
  // are not single-label; order is part of the frozen artifact.
  const scam = rows.filter((r) => r.label === 'scam');
  const benign = rows.filter((r) => r.label === 'benign');
  const out = [];
  for (let i = 0; i < Math.max(scam.length, benign.length); i++) {
    if (scam[i]) out.push(scam[i]);
    if (benign[i]) out.push(benign[i]);
  }
  const texts = new Set(out.map((r) => r.text));
  if (texts.size !== out.length) throw new Error(`duplicate texts: ${out.length - texts.size}`);
  if (scam.length !== 200 || benign.length !== 200) {
    throw new Error(`counts scam=${scam.length} benign=${benign.length}, want 200/200`);
  }
  return out;
}

function countBy(rows, key) {
  const m = {};
  for (const r of rows) m[r[key] ?? 'null'] = (m[r[key] ?? 'null'] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = buildDataset();
  const jsonl = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  writeFileSync(join(HERE, 'dataset.jsonl'), jsonl);
  const manifest = {
    dataset: 'rakshavaani-eval', version: VERSION, frozen: true,
    generated_by: 'eval/generate.mjs (deterministic, no RNG, no real personal data)',
    sha256: createHash('sha256').update(jsonl).digest('hex'),
    total: rows.length,
    by_label: countBy(rows, 'label'),
    by_language: countBy(rows, 'language'),
    scam_by_script: countBy(rows.filter((r) => r.label === 'scam'), 'script'),
    scam_by_variant: countBy(rows.filter((r) => r.label === 'scam'), 'variant'),
    benign_by_category: countBy(rows.filter((r) => r.label === 'benign'), 'category'),
    fields: ['id', 'label', 'script', 'category', 'language', 'variant', 'template_id', 'slot', 'text', 'synthetic'],
    note: 'Template-generated synthetic data. Pairs sharing a template_id differ only by slot (amount/minutes/filler), so effective template diversity is 100 scam + 100 benign families. Frozen: do not edit to improve scores; create a new version instead.',
  };
  writeFileSync(join(HERE, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify(manifest, null, 2));
}
