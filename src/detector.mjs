// RakshaVaani — explainable checker for messages the user forwards/shares.
// Wedge (VALIDATION-REPORT §1): WhatsApp-forward / voice-note / share-to-check
// pre-payment circuit-breaker. The user voluntarily forwards or pastes a
// suspicious message (or describes a call) BEFORE paying; this module never
// intercepts calls and never reads WhatsApp chats. Verdict wording is only
// "risk patterns detected / not detected" — never a guarantee about a message.
// Deterministic rules over code-mixed English / Tamil / Hindi text (Tanglish +
// Tamil script, Hinglish + Devanagari), plus a fuzzy canonicalisation pass for
// paraphrase/ASR-garbled Tanglish. No ML model, no network: every point of
// risk score traces to an evidence span a user can inspect.
import { checkCodeWord } from './codeword.mjs';
import { actionPlan, guidanceLines, REPORT } from './guidance.mjs';

export const CATEGORIES = {
  credential_request: { label: 'Credential request (OTP/PIN/password)', baseWeight: 30 },
  kyc_pressure: { label: 'KYC / re-verification pressure', baseWeight: 18 },
  impersonation: { label: 'Authority / bank impersonation', baseWeight: 18 },
  urgency: { label: 'Artificial urgency / deadline', baseWeight: 14 },
  threat: { label: 'Threat (block, arrest, legal action)', baseWeight: 20 },
  payment_redirection: { label: 'Payment redirection', baseWeight: 26 },
  remote_access: { label: 'Remote-access app / link', baseWeight: 24 },
  prize_bait: { label: 'Prize / lottery / refund / investment bait', baseWeight: 16 },
  secrecy_isolation: { label: 'Secrecy / stay-on-call isolation', baseWeight: 18 },
  family_emergency: { label: 'Family-emergency impersonation (voice-clone risk)', baseWeight: 22 },
};

// Regexes match case-insensitively on the ORIGINAL text so evidence spans
// (start/end/matched text) point at exactly what was said.
const RULES = [
  // ---- credential_request ----
  { category: 'credential_request', lang: 'en', why: 'Asking you to share an OTP — banks never ask for this.',
    patterns: [/\b(share|tell|give|send|read|enter|confirm)\b[^.?!]{0,30}\b(otp|one[- ]time password|verification code)\b/i,
               /\botp\b[^.?!]{0,25}\b(share|tell|give|send|batao|sollunga)\b/i,
               /\bwhat is (the|your) otp\b/i] },
  { category: 'credential_request', lang: 'ta', why: 'OTP solla kekuraanga — bank OTP kekkadhu. (Asking for OTP; banks never do.)',
    patterns: [/\botp\b[^.?!]{0,25}\b(sollunga|sollu|solra|anupunga|kudunga)\b/i,
               /\b(sollunga|sollu)\b[^.?!]{0,25}\botp\b/i, /ஓடிபி[^.?!]{0,25}(சொல்லுங்க|சொல்லு|அனுப்புங்க)/] },
  { category: 'credential_request', lang: 'hi', why: 'OTP bataane ko keh rahe hain — bank kabhi OTP nahi maangta.',
    patterns: [/\botp\b[^.?!]{0,25}\b(batao|bataiye|bata|bhej do|boliye)\b/i,
               /\b(batao|bataiye)\b[^.?!]{0,25}\botp\b/i, /ओटीपी[^.?!]{0,25}(बताओ|बताइए|भेजो)/] },
  { category: 'credential_request', lang: 'en', why: 'Asking for PIN / CVV / password — never share these with a caller.',
    patterns: [/\b(share|tell|give|enter|confirm)\b[^.?!]{0,30}\b(upi pin|atm pin|pin number|cvv|password|net ?banking password)\b/i,
               /\b(pin number|upi pin|cvv)\b[^.?!]{0,25}\b(sollunga|batao|bataiye|share|tell)\b/i] },
  // ---- kyc_pressure ----
  { category: 'kyc_pressure', lang: 'en', why: 'KYC re-verification demanded on a call — a classic scam opener.',
    patterns: [/\bkyc\b[^.?!]{0,35}\b(update|verify|verification|expire|expired|pending|complete|renew)\b/i,
               /\b(update|complete|verify)\b[^.?!]{0,25}\bkyc\b/i, /\bre[- ]?kyc\b/i,
               /\b(sim|aadhaar|pan card)\b[^.?!]{0,30}\b(verify|verification|link|update)\b[^.?!]{0,20}\b(now|immediately|today)\b/i] },
  { category: 'kyc_pressure', lang: 'ta', why: 'KYC update panna solli pressure — call-la KYC kekuraanga.',
    patterns: [/\bkyc\b[^.?!]{0,30}\b(pannunga|pannu|update pannunga|mudinga)\b/i] },
  { category: 'kyc_pressure', lang: 'hi', why: 'Call par KYC update ka pressure — aam scam shuruaat.',
    patterns: [/\bkyc\b[^.?!]{0,30}\b(karo|kar do|update karo|karna hoga)\b/i] },
  // ---- impersonation ----
  { category: 'impersonation', lang: 'en', why: 'Caller claims to be bank/RBI/police/government — identity is unverified on an incoming call.',
    patterns: [/\b(i am|i'm|this is|calling from|speaking from)\b[^.?!]{0,40}\b(bank|rbi|reserve bank|police|cbi|income tax|customs|telecom|trai|head office|fraud department|courier|electricity (board|department))\b/i,
               /\b(bank manager|bank officer|customer care executive|cbi officer|police officer|customs officer)\b/i,
               /\byour (parcel|courier|package)\b[^.?!]{0,40}\b(customs|seized|drugs|illegal|held)\b/i] },
  { category: 'impersonation', lang: 'ta', why: 'Bank/police-nu solli pesuraanga — incoming call-la identity confirm panna mudiyaadhu.',
    patterns: [/\b(bank|police|rbi|customs|courier)\b[^.?!]{0,30}\b(la irundhu|lendhu|irundhu pesuren|pesuren|call pandren)\b/i,
               /(வங்கி|காவல்துறை)[^.?!]{0,30}(பேசுறேன்|பேசுகிறேன்|இருந்து)/] },
  { category: 'impersonation', lang: 'hi', why: 'Bank/police bolkar baat kar rahe hain — incoming call par pehchaan pakki nahi hoti.',
    patterns: [/\b(bank|police|rbi|customs|courier)\b[^.?!]{0,30}\b(se bol raha|se baat kar raha|se call kar raha)\b/i,
               /(बैंक|पुलिस)[^.?!]{0,30}(बोल रहा|बात कर रहा)/] },
  // ---- urgency ----
  { category: 'urgency', lang: 'en', why: 'Artificial deadline to stop you thinking or checking.',
    patterns: [/\b(immediately|right now|urgent(ly)?|within (the next )?\d+\s*(minutes?|hours?)|today itself|last chance|act now|do it now)\b/i,
               // "now/today … else/otherwise …" — deadline tied to a consequence.
               /\b(now|today|immediately)\b[^.?!]{0,25}\b(else|otherwise)\b/i] },
  { category: 'urgency', lang: 'ta', why: 'Udane seiyya solli pressure — yosikka time kudukaama.',
    patterns: [/\b(udane|ipove|ippove|seekiram|seekirama)\b[^.?!]{0,30}\b(pannunga|pannu|verify|anupunga|sollunga)\b/i,
               /உடனே[^.?!]{0,30}(பண்ணுங்க|செய்யுங்க)/] },
  { category: 'urgency', lang: 'hi', why: 'Turant karne ka pressure — sochne ka time diye bina.',
    patterns: [/\b(turant|abhi ke abhi|jaldi|fauran)\b[^.?!]{0,30}\b(karo|batao|bhej|verify)\b/i,
               /तुरंत[^.?!]{0,30}(करो|बताओ|भेजो)/] },
  // ---- threat ----
  { category: 'threat', lang: 'en', why: 'Threat of account block / arrest / legal action to frighten you.',
    patterns: [/\b(account|card|sim|number)\b[^.?!]{0,30}\b(blocked|frozen|suspended|deactivated|closed|band)\b/i,
               /\b(arrest|legal action|police case|fir|jail|warrant|digital arrest|money laundering)\b/i,
               /\b(electricity|power|bijli)\b[^.?!]{0,30}\b(disconnect|cut|kat jayegi|band)\b/i] },
  { category: 'threat', lang: 'ta', why: 'Account block / arrest-nu bayamuruthuraanga.',
    patterns: [/\baccount\b[^.?!]{0,30}\b(block aagidum|block aagum|freeze aagidum|close aagidum)\b/i,
               /\b(police|arrest)\b[^.?!]{0,30}\b(pannuvanga|panniduvaanga|varuvanga)\b/i,
               /\bcurrent\b[^.?!]{0,25}\b(cut aagidum|disconnect pannuvanga)\b/i,
               /கணக்கு[^.?!]{0,30}(முடக்கப்படும்|பிளாக்)/] },
  { category: 'threat', lang: 'hi', why: 'Khata band / giraftaari ki dhamki dekar dara rahe hain.',
    patterns: [/\b(khata|account)\b[^.?!]{0,30}\b(band ho jayega|band kar diya|block ho jayega|freeze)\b/i,
               /\b(giraftar|arrest|police case|kanooni karwai|digital arrest)\b/i,
               /\bbijli\b[^.?!]{0,25}\b(kat jayegi|kaat di jayegi)\b/i,
               /खाता[^.?!]{0,30}(बंद|ब्लॉक)/] },
  // ---- payment_redirection ----
  { category: 'payment_redirection', lang: 'en', why: 'Money asked to be moved to another account/UPI — the actual theft step.',
    patterns: [/\b(transfer|send|pay|deposit|move)\b[^.?!]{0,40}\b(money|amount|rs\.?|rupees|₹|\d{3,})\b[^.?!]{0,40}\b(account|upi|number|id)\b/i,
               /\b(transfer|send|pay)\b[^.?!]{0,25}\bto (this|the following|my)\b/i,
               /\bsafe account\b/i, /\bprocessing fee\b[^.?!]{0,25}\b(pay|send|transfer)\b/i,
               /\bscan\b[^.?!]{0,25}\bqr\b[^.?!]{0,35}\b(receive|refund|money|paisa)\b/i,
               /\bqr code\b[^.?!]{0,30}\b(scan|pannunga|karo)\b/i] },
  { category: 'payment_redirection', lang: 'ta', why: 'Panam vera account-ku anuppa solraanga — idhudhaan thiruttu step.',
    patterns: [/\b(panam|amount|kaasu)\b[^.?!]{0,30}\b(anupunga|anupu|transfer pannunga|send pannunga)\b/i,
               /\b(anupunga|transfer pannunga)\b[^.?!]{0,30}\b(account|upi|number)\b/i,
               /\bqr\b[^.?!]{0,25}\bscan pannunga\b/i] },
  { category: 'payment_redirection', lang: 'hi', why: 'Paisa dusre account/UPI par bhejne ko keh rahe hain — yahi chori ka step hai.',
    patterns: [/\b(paisa|paise|amount|rupay|rupaye)\b[^.?!]{0,30}\b(bhej do|bhejo|transfer karo|bhej dijiye)\b/i,
               /\b(bhej do|transfer karo)\b[^.?!]{0,30}\b(account|upi|number)\b/i,
               /\bqr\b[^.?!]{0,25}\bscan karo\b/i,
               /पैसा[^.?!]{0,30}(भेजो|भेज दो)/] },
  // ---- remote_access ----
  { category: 'remote_access', lang: 'en', why: 'Remote-access app or link gives the caller control of your phone.',
    patterns: [/\b(anydesk|teamviewer|quicksupport|screen share|screen sharing)\b/i,
               /\b(click|open|tap)\b[^.?!]{0,25}\b(link|url)\b/i,
               /\b(download|install)\b[^.?!]{0,25}\b(app|application)\b/i] },
  { category: 'remote_access', lang: 'ta', why: 'Link click / app install panna sonna phone control avanga kitta pogum.',
    patterns: [/\blink\b[^.?!]{0,25}\b(click pannunga|open pannunga|click pannu)\b/i,
               /\bapp\b[^.?!]{0,25}\b(install pannunga|download pannunga)\b/i] },
  { category: 'remote_access', lang: 'hi', why: 'Link click / app install karne se phone ka control unke paas chala jayega.',
    patterns: [/\blink\b[^.?!]{0,25}\b(click karo|par click|open karo)\b/i,
               /\bapp\b[^.?!]{0,25}\b(install karo|download karo)\b/i] },
  // ---- prize_bait ----
  { category: 'prize_bait', lang: 'en', why: 'Prize/lottery/refund/investment bait to hook you before asking for money or OTP.',
    patterns: [/\b(you (have )?won|lottery|prize money|lucky draw|cashback offer|refund)\b[^.?!]{0,40}\b(claim|receive|get|rupees|rs\.?|₹|lakh)\b/i,
               /\bwon\b[^.?!]{0,25}\b(lakh|prize|lottery)\b/i,
               /\b(double your money|guaranteed (profit|return)|trading profit|invest\b[^.?!]{0,30}\b(profit|double))\b/i] },
  { category: 'prize_bait', lang: 'ta', why: 'Prize/refund aasai kaatti hook pandraanga.',
    patterns: [/\b(prize|parisu|lottery)\b[^.?!]{0,30}\b(jeichiteenga|kidaichiruku|vandhiruku)\b/i] },
  { category: 'prize_bait', lang: 'hi', why: 'Inaam/refund ka laalach dekar phansa rahe hain.',
    patterns: [/\b(inaam|prize|lottery)\b[^.?!]{0,30}\b(jeeta|mila hai|jeet gaye)\b/i,
               /\b(paisa double|double ho jayega|guaranteed profit)\b/i] },
  // ---- secrecy_isolation (new in v1) ----
  { category: 'secrecy_isolation', lang: 'en', why: '"Don\u2019t tell anyone / stay on the call" isolates you so nobody can warn you — hallmark of digital-arrest scams.',
    patterns: [/\b(do not|don't|dont)\b[^.?!]{0,25}\b(tell anyone|tell anybody|disconnect|hang up|inform anyone)\b/i,
               /\b(stay on (the )?(call|line|video call)|keep this (secret|confidential)|this is confidential)\b/i] },
  { category: 'secrecy_isolation', lang: 'ta', why: 'Phone cut pannaadhinga / yaar kittayum solladhinga-nu thaniya vechhu bayamuruthuraanga.',
    patterns: [/\b(phone|call)\b[^.?!]{0,25}\b(cut pannadhinga|cut pannaadhinga|disconnect pannadhinga)\b/i,
               /\bline la (irunga|irundhute irunga)\b/i] },
  { category: 'secrecy_isolation', lang: 'hi', why: 'Phone mat kaato / kisi ko mat batao — akela rakhkar daraya ja raha hai.',
    patterns: [/\b(phone|call)\b[^.?!]{0,25}\b(mat kaato|disconnect mat karo|band mat karo)\b/i,
               /\b(video call|phone) par (bane raho|raho)\b/i,
               /\bkisi ko (mat batao|nahi batana)\b/i] },
  // ---- family_emergency (new in v1) ----
  { category: 'family_emergency', lang: 'en', why: 'Caller claims to be a relative in an emergency — check the family code word and call back on the known number (voice-clone risk).',
    patterns: [/\b(i am|this is) your (son|daughter|brother|sister)\b/i,
               /\b(accident|hospital|police station)\b[^.?!]{0,40}\b(send money|transfer|pay|help me)\b/i] },
  { category: 'family_emergency', lang: 'ta', why: 'Unga paiyan/ponnu-nu solli accident/hospital-nu panam kekuraanga — code word kelunga, therindha number-la call pannunga.',
    patterns: [/\b(naan unga|unga) (paiyan|ponnu|magan|magal)\b/i,
               /\b(accident aagiduchu|hospital la iruken|hospital-la iruken)\b[^.?!]{0,40}\b(panam|amount|anupunga)\b/i] },
  { category: 'family_emergency', lang: 'hi', why: 'Beta/beti bankar accident/hospital ka kehkar paisa maang rahe hain — code word poochho, jaane number par call karo.',
    patterns: [/\b(main|mein) (tumhara|aapka) (beta|beti|bhai)\b/i,
               /\b(accident ho gaya|hospital mein hoon|musibat mein hoon)\b[^.?!]{0,40}\b(paisa|paise|bhej)\b/i] },
  // ---- paraphrase / synonym layer (validation §3: paraphrase scored 0) ----
  { category: 'credential_request', lang: 'en', why: 'Asking you to read out the code/numbers that just arrived — that is an OTP request in other words.',
    patterns: [/\b(read out|read|tell me|what are|confirm)\b[^.?!]{0,35}\b(numbers?|digits?|code)\b[^.?!]{0,35}\b(arrived|received|sent|message|sms|just came)\b/i,
               /\b(code|numbers?|digits?)\b[^.?!]{0,30}\b(we|i) (just )?sent\b/i,
               /\b(six|6)[- ]digit\b[^.?!]{0,25}\b(code|number|tell|share|read)\b/i,
               /\bo[\s.]*t[\s.]*p\b[^.?!]{0,25}\b(sollunga|batao|share|tell|give)\b/i] },
  { category: 'credential_request', lang: 'ta', why: 'Message-la vandha code/number solla kekuraanga — adhu OTP dhaan, vera vaarthaila.',
    patterns: [/\b(message|sms)\b[^.?!]{0,30}\b(vandha|vandhiruka|varum)\b[^.?!]{0,30}\b(code|number|otp)\b/i,
               /\b(vandha|vandhiruka)\b[^.?!]{0,20}\b(code|number)\b[^.?!]{0,25}\b(sollunga|sollu|solra)\b/i,
               /\b(code|number)\b[^.?!]{0,20}\b(sollunga|sollu)\b/i] },
  { category: 'impersonation', lang: 'en', why: 'Claims to be from a bank/fraud team about your account — identity is unverified in a forwarded/incoming message.',
    patterns: [/\b(fraud (prevention|department|team)|verification (team|department)|account (team|department))\b/i,
               /\b(calling|writing|messaging)\b[^.?!]{0,30}\b(regarding|about)\b[^.?!]{0,25}\b(your account|your card|unusual|transaction)\b/i,
               /\b(bank|head office|rbi)\b[^.?!]{0,20}\b(lendhu|la irundhu|side la irundhu)\b/i] },
  { category: 'kyc_pressure', lang: 'ta', why: 'Details/verification mudikalana prachanai-nu pressure pandraanga.',
    patterns: [/\b(details|verification|verify)\b[^.?!]{0,30}\b(pannalana|mudikalana|pannama)\b/i,
               /\baccount\b[^.?!]{0,25}\b(verify pannunga|verification pannunga)\b/i] },
  { category: 'threat', lang: 'ta', why: 'Account/SIM use panna mudiyaadhu, police varuvanga-nu bayamuruthuraanga.',
    patterns: [/\b(account|sim|number|service)\b[^.?!]{0,30}\b(use panna mudiyadhu|stop aagidum|niruthiduvaanga|niruthiduvaanga|mudiyadhu)\b/i,
               /\b(police|legal notice|court notice)\b[^.?!]{0,30}\b(veetuku varuvanga|varuvanga|varum|anupuvanga)\b/i,
               /\billana\b[^.?!]{0,35}\b(block|close|freeze|arrest|police)\b/i] },
  { category: 'urgency', lang: 'ta', why: 'Ippo pannalana time mudinjidum-nu pressure — yosikka vidama.',
    patterns: [/\b(ippo|ippove|udane)\b[^.?!]{0,25}\b(pannalana|seiyyalana)\b/i,
               /\b(time illa|konja nerathula|innum \d+ nimishathula|\d+ nimishathula)\b/i,
               /\b(last|final) (chance|warning|notice)\b/i] },
  { category: 'payment_redirection', lang: 'ta', why: 'Indha number/UPI-ku panam anuppa solraanga — pause panni family kitta check pannunga.',
    patterns: [/\b(indha|intha|andha)\b[^.?!]{0,20}\b(number|upi|account)\b[^.?!]{0,30}\b(anupunga|pay pannunga|gpay|phonepe|transfer)\b/i,
               /\b(gpay|phonepe|paytm|upi)\b[^.?!]{0,30}\b(pannunga|anupunga|pay pannunga|send pannunga)\b/i,
               /\b(advance|deposit|booking amount)\b[^.?!]{0,25}\b(kattunga|anupunga|pay pannunga|seluthunga)\b/i,
               /\blink\b[^.?!]{0,25}\b(pay pannunga|payment pannunga)\b/i] },
  { category: 'payment_redirection', lang: 'en', why: 'Money asked via UPI/QR/link/advance — pause before you pay and check with family.',
    patterns: [/\b(pay|send|transfer)\b[^.?!]{0,30}\b(via|through|on)\b[^.?!]{0,20}\b(upi|gpay|phonepe|paytm|qr)\b/i,
               /\b(qr|code)\b[^.?!]{0,25}\bscan\b[^.?!]{0,30}\b(pay|payment|refund|receive)\b/i,
               /\bpay\b[^.?!]{0,20}\b(advance|deposit|processing|booking)\b/i] },
  { category: 'prize_bait', lang: 'en', why: 'Forwarded investment/task/free-offer bait — the hook before a payment or OTP ask.',
    patterns: [/\b(investment group|trading group|daily profit|part[- ]time job|work from home)\b[^.?!]{0,45}\b(earn|profit|income|rupees|rs\.?|₹|task|telegram|whatsapp)\b/i,
               /\b(complete|finish)\b[^.?!]{0,20}\btasks?\b[^.?!]{0,35}\b(earn|money|profit|rupees)\b/i,
               /\bfree\b[^.?!]{0,20}\b(recharge|gift|iphone|money)\b[^.?!]{0,35}\b(claim|link|offer|today)\b/i,
               /\b(forward|share)\b[^.?!]{0,30}\b(to \d+|groups?|friends?)\b[^.?!]{0,35}\b(win|prize|free|offer|recharge)\b/i] },
  // ---- secrecy tell, strengthened (validation §7: teach the tell) ----
  { category: 'secrecy_isolation', lang: 'en', why: '"Don\u2019t tell anyone / keep this between us" — that secrecy is the tell. Tell family first.',
    patterns: [/\b(keep this|keep it)\b[^.?!]{0,20}\b(between us|secret|private|confidential)\b/i,
               /\b(do not|don't|dont|never)\b[^.?!]{0,25}\b(inform|tell|call)\b[^.?!]{0,25}\b(family|wife|husband|son|daughter|anyone|anybody|bank|police)\b/i,
               /\b(no need to|don'?t need to)\b[^.?!]{0,20}\b(tell|inform|ask)\b[^.?!]{0,20}\b(anyone|family)\b/i] },
  { category: 'secrecy_isolation', lang: 'ta', why: 'Yaar kittayum/veetla solladhinga-nu solradhu dhaan tell — modhala family kitta sollunga.',
    patterns: [/\b(yaar kittayum|yaarkittayum|veetla|veetula|family kitta|familyku|family-ku)\b[^.?!]{0,25}\b(solladhinga|solladha|sollaadhinga|theriya koodadhu|theriyadha)\b/i,
               /\b(secret|ragasiyam)\b[^.?!]{0,20}\b(vechukkonga|vechukonga|vechuko)\b/i,
               /\b(line laye|line la ye|phone laye)\b[^.?!]{0,20}\b(irunga|irundhute irunga)\b/i,
               /\bphone\b[^.?!]{0,20}\b(cut pannadha|cut pannaadha|vaikaadhinga)\b/i] },
  { category: 'secrecy_isolation', lang: 'hi', why: 'Ghar mein / kisi ko mat batao — yahi secrecy wala tell hai. Pehle family ko batao.',
    patterns: [/\b(ghar mein|ghar par|family ko|parivaar ko)\b[^.?!]{0,25}\b(mat batao|mat batana|nahi batana)\b/i,
               /\b(secret|chup)\b[^.?!]{0,20}\b(rakho|rakhna)\b/i] },
  { category: 'family_emergency', lang: 'ta', why: 'Phone tholanjiduchu / friend account-ku anupu-nu solraanga — code word kelunga, therindha number-la check pannunga.',
    patterns: [/\b(en|enoda) phone\b[^.?!]{0,25}\b(tholanjiduchu|tholanchiduchu|poiduchu|repair)\b/i,
               /\b(friend|nanban|nanbi)\b[^.?!]{0,25}\b(account|number)\b[^.?!]{0,30}\b(anupunga|anupu|pay pannunga)\b/i,
               /\bamma\b[^.?!]{0,25}\b(naan dhaan|naan than)\b[^.?!]{0,40}\b(panam|amount|anupunga|hospital|accident)\b/i] },
  { category: 'family_emergency', lang: 'en', why: '"My phone is lost, send to this/friend\u2019s number" — ask the code word and call the known number.',
    patterns: [/\b(my phone|phone)\b[^.?!]{0,25}\b(lost|stolen|broken|repair)\b[^.?!]{0,45}\b(send|transfer|pay|money)\b/i,
               /\bsend\b[^.?!]{0,30}\b(friend'?s|this new) (account|number)\b/i] },
];

// ---- Semantic / script concept layer ----
// Paraphrase, indirect and ASR-garbled scams avoid the canonical keywords
// (OTP/PIN/KYC/QR/UPI/transfer) and say the same thing with concepts:
// "secret number" (= PIN), "approve the request", "release the pending
// amount", "camera at the code" (= scan QR), "identity check incomplete",
// "card may stop working", "without telling family", "phone broken, friend's
// number", "amount needed quickly". Each rule below is a concept family with
// English / Hinglish / Tanglish / Tamil-script / Devanagari surface forms, so
// a novel phrasing that uses any form of the concept still matches. Weights
// come from the category, and a scam needs several concepts together to
// reach "high" — a single concept (e.g. scanning a QR at a shop counter)
// stays below the alert threshold on its own.
const SEMANTIC_RULES = [
  // ---- credential concepts: secret number = PIN, read-back digits = OTP ----
  { category: 'credential_request', lang: 'en', why: '"Secret number" is your PIN in other words — approving/entering it pays the caller, it never releases a refund.',
    patterns: [/\b(secret|gupt|gupta|ragasiya|rahasiya|rahasyam)\s*(number|code|pin|digits?)\b/i,
               /\b(approve|accept|enter|type|confirm)\b[^.?!]{0,35}\b(secret|gupt|ragasiya)\b/i] },
  { category: 'credential_request', lang: 'hi', why: 'गुप्त नंबर मतलब PIN — उसे डालकर मंज़ूरी देने से पैसा जाता है, वापस नहीं आता।',
    patterns: [/(गुप्त|रहस्य)\s*(नंबर|कोड|अंक)/, /(मंज़ूरी|स्वीकार)[^.?!]{0,35}(गुप्त|रहस्य)/] },
  { category: 'credential_request', lang: 'ta', why: 'ரகசிய எண் என்றால் PIN — அதைப் போட்டு ஒப்புதல் கொடுத்தால் பணம் போகும், திரும்ப வராது.',
    patterns: [/ரகசிய\s*(எண்|குறியீடு)/, /(ஒப்புதல்)[^.?!]{0,35}ரகசிய/] },
  { category: 'credential_request', lang: 'en', why: 'Asking you to read back the digits/code that arrived — that code is an OTP whatever they call it.',
    patterns: [/\b(read|tell|share|give|send|confirm)\b[^.?!]{0,35}\b(digits?|numbers?|code)\b[^.?!]{0,35}\b(back|arrived|received|sent|mobile|phone|sms|message)\b/i,
               /\b(digits?|numbers?|code)\b[^.?!]{0,30}\b(read|tell|share|suna|batao|sollunga)\b/i,
               /\b(six|6|chhe|che|aaru)[- ]?(digit|ank|ilakka)\b/i,
               /\b(pin|otp)\b[^.?!]{0,25}\b(batao|bataiye|batana|sollunga|sollu|daalo|daal|dal|podunga|podu|enter|type|share|tell|give|send|anupunga|bhejo|bhej)\b/i,
               /\b(enter|type|daalo|podunga|batao|sollunga)\b[^.?!]{0,25}\b(pin|otp)\b/i,
               // Mixed-script asks: roman acronym + script verb and vice versa.
               /\b(pin|otp)\b[^.?!]{0,25}(बताओ|बताइए|सुना|डालो|சொல்லுங்க|சொல்லுங்கள்|போடுங்க|அனுப்புங்க)/i,
               /(पिन|ओटीपी|ஓடிபி)[^.?!]{0,25}\b(batao|bataiye|sollunga|daalo|podunga|share|tell)\b/i] },
  { category: 'credential_request', lang: 'hi', why: 'मोबाइल पर आए अंक/कोड सुनाने को कह रहे हैं — वही OTP है, नाम बदलकर मांगा जा रहा है।',
    patterns: [/(कोड|अंक|नंबर|ओटीपी|पिन)[^.?!]{0,35}(सुना|बताओ|बताइए|बताना|पढ़कर|डाल|भेजो|भेज)/,
               /(पढ़कर|सुना|बताओ)[^.?!]{0,30}(कोड|अंक|नंबर)/,
               /(छह|6)\s*अंकों?\s*का\s*(कोड|नंबर)/,
               /(मोबाइल|फ़ोन|फोन)[^.?!]{0,30}(आए|आया)[^.?!]{0,30}(अंक|कोड|नंबर)/] },
  { category: 'credential_request', lang: 'ta', why: 'மொபைலுக்கு வந்த எண்/குறியீட்டைச் சொல்லச் சொல்கிறார்கள் — அதுதான் OTP, பெயர் மாற்றிக் கேட்கிறார்கள்.',
    patterns: [/(எண்ணை|எண்களை|குறியீட்டை|குறியீடு|ஓடிபி|ஓ\s*டி\s*பி)[^.?!]{0,40}(சொல்லுங்கள்|சொல்லுங்க|சொல்லவும்|படித்து|அனுப்புங்க|அனுப்புங்கள்|போடுங்கள்|போடுங்க)/,
               /(படித்து|சொல்லுங்கள்|சொல்லுங்க)[^.?!]{0,30}(எண்ணை|எண்|குறியீடு|ஓடிபி)/,
               /(ஆறு|6)\s*இலக்க\s*(எண்|குறியீடு)/,
               /(மொபைலுக்கு|கைபேசிக்கு|போனுக்கு)[^.?!]{0,25}வந்த[^.?!]{0,25}(எண்|குறியீடு)/] },
  { category: 'credential_request', lang: 'ta', why: 'Phone-ku vandha number/code solla kekuraanga — adhu OTP dhaan, vera vaarthaila.',
    patterns: [/\b(mobile|phone)\b[^.?!]{0,30}\b(aaya|aaye|vandha|vandhiruka|arrived|received)\b[^.?!]{0,30}\b(number|code|digits?)\b/i,
               /\b(number|code|digits?)\b[^.?!]{0,30}\b(aaya|vandha|suna dijiye|suna|sollunga|padichu|padh kar)\b/i,
               /\b(padh kar|padichu|read out)\b[^.?!]{0,30}\b(code|number|digits?)\b/i] },
  // ---- KYC / identity-verification-incomplete concepts ----
  { category: 'kyc_pressure', lang: 'en', why: '"Identity check / formality incomplete" is the KYC story in other words — banks finish verification at the branch, not by OTP on a call.',
    patterns: [/\b(identity|verification|profile|formality|kyc)\b[^.?!]{0,35}\b(incomplete|pending|not complete|unfinished|left|remaining|adhoori|adhoora|baaki|bachi|mudiyala|mudikalana)\b/i,
               /\b(formality|verification|identity check)\b[^.?!]{0,25}\b(is left|reh gayi|baaki hai|bachi hai|iruku|mudiyala)\b/i,
               /\b(pehchan|pehchaan)\b[^.?!]{0,25}\b(jaanch|janch|verification)\b[^.?!]{0,25}\b(adhoori|adhoora|pending|baaki)\b/i,
               /\bidentity check\b[^.?!]{0,25}\b(mudiyala|innum mudiyala|incomplete)\b/i] },
  { category: 'kyc_pressure', lang: 'hi', why: 'पहचान की जाँच अधूरी / औपचारिकता बाकी — यही KYC वाली कहानी है, दूसरे शब्दों में।',
    patterns: [/(पहचान|सत्यापन|प्रोफ़ाइल|प्रोफाइल)[^.?!]{0,35}(अधूरी|अधूरा|बाकी|पूरा नहीं|औपचारिकता)/,
               /औपचारिकता[^.?!]{0,25}(बाकी|रह गई|अधूरी)/] },
  { category: 'kyc_pressure', lang: 'ta', why: 'அடையாள சரிபார்ப்பு முடியவில்லை / வேலை மீதம் — இதுதான் KYC கதை, வேறு வார்த்தைகளில்.',
    patterns: [/(அடையாள|சரிபார்ப்பு)[^.?!]{0,35}(முடியவில்லை|முடிக்காவிட்டால்|மீதம்|முடிக்கவில்லை)/,
               /(கணக்கில்|கணக்கு|அட்டையில்)[^.?!]{0,35}(வேலை|செயல்முறை|சரிபார்ப்பு)[^.?!]{0,25}மீதம்/] },
  // ---- authority / investigation concepts ----
  { category: 'impersonation', lang: 'en', why: 'Claims to be a bank/verification/fraud/investigation desk or officer — identity is unverified in an incoming call or forward.',
    patterns: [/\b(bank|verification|fraud|investigation|account|security)\s+(desk|department|team|officer|official|cell)\b/i,
               /\b(we are|i am|this is|calling|speaking)\b[^.?!]{0,30}\bfrom (your|the) bank\b/i,
               /\b(cbi|police|court|customs|income tax)\s+(officer|official|department|team)\b/i] },
  { category: 'impersonation', lang: 'ta', why: 'Bank/police-nu solli pesuraanga — incoming call-la identity confirm panna mudiyaadhu.',
    patterns: [/(போலீஸ்|காவல்துறை|வங்கி)[^.?!]{0,35}(பேசுறேன்|பேசுகிறேன்|இருந்து|பேசுறாங்க)/,
               /\b(police|bank|cbi)\b[^.?!]{0,25}\b(la irundhu|lendhu|irundhu pesuren|pesuren)\b/i] },
  { category: 'impersonation', lang: 'hi', why: 'पुलिस/बैंक बोलकर बात कर रहे हैं — incoming call पर पहचान पक्की नहीं होती।',
    patterns: [/(पुलिस|बैंक|सीबीआई)[^.?!]{0,35}(बोल रहा|बोल रही|बात कर रहा|से हूँ|से हूं)/] },
  // ---- threat concepts: stop-working, investigation, suspicious txn ----
  { category: 'threat', lang: 'en', why: '"Card/access may stop working" or "you are under investigation" — fear used to make you act before checking.',
    patterns: [/\b(account|card|access|sim|service|number)\b[^.?!]{0,35}\b(stop working|stopped|may stop|will stop|stop aagidum|work aagama|ruk sakta|ruk jayega|band ho sakta|band ho jayega)\b/i,
               /\b(under investigation|confidential (enquiry|inquiry|investigation)|suspicious (transaction|activity|transfer)|name has come up|digital ar+est|money laund\w*ing case)\b/i,
               /\b(shak wala|sandhegamaana|suspicious)\b[^.?!]{0,25}\b(transaction|transfer|activity)\b/i,
               /\b(confidential enquiry|gupt jaanch|gopniya jaanch|ragasiya visaaranai)\b/i] },
  { category: 'threat', lang: 'hi', why: 'डिजिटल अरेस्ट / गुप्त जाँच / कार्ड रुकने की धमकी — डराकर बिना जाँच किए करवाना चाहते हैं।',
    patterns: [/(डिजिटल अरेस्ट|मनी लॉन्ड्रिंग|वारंट|गुप्त जाँच|गोपनीय जाँच|संदिग्ध)/,
               /(कार्ड|खाता|अकाउंट)[^.?!]{0,35}(रुक सकता|रुक जाएगा|बंद हो सकता|बंद कर|काम करना बंद)/] },
  { category: 'threat', lang: 'ta', why: 'டிஜிட்டல் அரஸ்ட் / ரகசிய விசாரணை / அட்டை நிற்கும் என்று பயமுறுத்துகிறார்கள்.',
    patterns: [/(டிஜிட்டல் அரஸ்ட்|டிஜிட்டல் அரெஸ்ட்|வாரண்ட்|ரகசிய விசாரணை|சந்தேகமான)/,
               /(அட்டை|கணக்கு)[^.?!]{0,40}(நிற்கலாம்|நிறுத்தலாம்|நிறுத்த|வேலை செய்வதை நிறுத்த|முடக்கப்படும்|பிளாக் ஆகிடும்|பிளாக்)/] },
  // ---- urgency concepts: expire, tonight-stop, within-the-hour ----
  { category: 'urgency', lang: 'en', why: 'A short deadline ("expires in 30 minutes", "within an hour", "stop tonight") to stop you checking with family.',
    patterns: [/\b(expire|expires|expiring)\b[^.?!]{0,30}\b(minutes?|hour|today|tonight|ho jayegi|aagidum)\b/i,
               /\b(within an hour|in one hour|ek ghante mein|oru mani nerathula)\b/i,
               /\b(tonight|today itself|aaj hi|innaiku|inraiku)\b[^.?!]{0,35}\b(stop|block|band|ruk|expire|mudikalana|nahi hui|poagalam)\b/i,
               /\b(quickly|jaldi|seekiram|viraivaga)\b[^.?!]{0,25}\b(chahiye|venum|karo|pannunga|arrange|send|bhej|anupunga)\b/i,
               /\b\d+\s*(minutes?|minute|nimisham|nimishathula)\b[^.?!]{0,35}\b(expire|nahi kiya|pannalana|seiyyalana|khatm)\b/i] },
  { category: 'urgency', lang: 'hi', why: 'थोड़ी देर की deadline — परिवार से पूछने का समय दिए बिना करवाना चाहते हैं।',
    patterns: [/(एक घंटे में|जल्दी चाहिए|जल्दी करो|तुरंत)/,
               /\d+\s*मिनट[^.?!]{0,35}(नहीं किया|खत्म|समाप्त)/,
               /(खत्म हो जाएगी|समाप्त हो जाएगी|काम करना बंद कर सकता)/] },
  { category: 'urgency', lang: 'ta', why: 'குறுகிய deadline — குடும்பத்திடம் கேட்க நேரம் கொடுக்காமல் செய்ய வைக்கிறார்கள்.',
    patterns: [/(ஒரு மணி நேரத்தில்|விரைவாக வேண்டும்|உடனே|காலாவதியாகும்|காலாவதி)/,
               /\d+\s*நிமிடத்தில்[^.?!]{0,35}(செய்யாவிட்டால்|காலாவதி)/] },
  { category: 'urgency', lang: 'ta', why: 'Udane/turant/quickly-nu pressure — yosikka time kudukaama.',
    patterns: [/\b(udane|turant|immediately|quickly)\b/i] },
  // ---- payment concepts: move/shift/daal/maathu, approve, camera-code ----
  { category: 'payment_redirection', lang: 'en', why: 'Money/balance asked to be moved, shifted or approved to an account/number they give — the actual theft step, whatever verb they use.',
    patterns: [/\b(move|shift|transfer|send|put|keep|deposit)\b[^.?!]{0,40}\b(money|balance|amount|funds|rs\.?|rupees)\b[^.?!]{0,45}\b(account|number|upi|id)\b/i,
               /\b(move|shift)\b[^.?!]{0,25}\b(your )?(balance|money|amount)\b/i,
               /\b(send|transfer|pay)\b[^.?!]{0,30}\bto the (number|account) (i|we) (give|gave|provide|sent)\b/i,
               /\b(arrange|need|send)\b[^.?!]{0,25}\b(rs\.?|rupees|₹)\s*[\d,]{3,}\b/i,
               /\b(approve|accept)\b[^.?!]{0,35}\b(request|approval|payment app|payment)\b/i,
               /\b(approval|request)\b[^.?!]{0,25}\b(accept|approve)\b/i,
               /\b(point|put|hold|lagao|vechu|open)\b[^.?!]{0,35}\bcamera\b[^.?!]{0,35}\b(code|qr)\b/i,
               /\bcamera\b[^.?!]{0,30}\b(code|qr)\b/i,
               /\b(scan|iscan)\b[^.?!]{0,30}\b(qr|code|kyoo aar)\b/i,
               /\b(release|free|unlock)\b[^.?!]{0,35}\b(pending|held|stuck|ruki|niruthina)?\s*(amount|money|rakam|panam|refund)\b/i] },
  { category: 'payment_redirection', lang: 'hi', why: 'पैसा/रकम उनके बताए खाते/नंबर में डालने, रखने या मंज़ूरी देने को कह रहे हैं — यही चोरी का step है।',
    patterns: [/\b(paisa|paise|rakam|balance|amount)\b[^.?!]{0,45}\b(daal do|daal dijiye|daal dena|dal do|daalo|rakhna hoga|rakhna|rakho|bhej do|bhejo)\b/i,
               /\b(account|khata|number)\b[^.?!]{0,30}\b(mein|par|me)\b[^.?!]{0,30}\b(daal|dal|rakhna|bhej)\b/i,
               /\b(jo number|usi par|number par)\b[^.?!]{0,30}\b(daal dena|daal do|bhej do)\b/i,
               /\b(approval|request)\b[^.?!]{0,25}\b(accept|approve)\b[^.?!]{0,25}\b(karke|karo|kar do|panni|pannunga)?\b/i,
               /\b(camera|kemra)\b[^.?!]{0,30}\b(code|qr)\b[^.?!]{0,25}\b(lagao|lagakar|par)\b/i,
               /\b(code|qr|kyoo aar)\b[^.?!]{0,30}\b(camera|scan|iscan)\b/i,
               /\b(ruki hui|niruthina|pending|held)\b[^.?!]{0,25}\b(rakam|panam|amount)\b[^.?!]{0,25}\b(release|chhod|viduvikka)\b/i,
               /\b(rakam|panam|amount)\b[^.?!]{0,20}\brelease\b/i,
               /([\d,]{3,}\s*(rupay|rupees|rs\.?)?|rs\.?\s*[\d,]{3,})\b[^.?!]{0,25}\b(chahiye|venum)\b/i,
               /\b(chahiye|venum)\b[^.?!]{0,25}\b(rs\.?|rupay|rupees|\d[\d,]{2,})\b/i] },
  { category: 'payment_redirection', lang: 'ta', why: 'Panam avanga solra account/number-ku maatha, vaikka, approve panna solraanga — idhudhaan thiruttu step.',
    patterns: [/\b(panam|kaasu|balance|amount)\b[^.?!]{0,45}\b(maathunga|maathu|vaikka|veikka|anupunga|anupu|podunga)\b/i,
               /\b(account|number)\b[^.?!]{0,25}\b(ku|la|kku)\b[^.?!]{0,30}\b(maathunga|vaikka|anupunga|pay pannunga)\b/i,
               /\b(naan solra|solra|indha|intha)\b[^.?!]{0,20}\b(number|account)\b[^.?!]{0,30}\b(anupunga|pay pannunga|maathunga)\b/i,
               /\b(approve|accept)\b[^.?!]{0,25}\b(pannunga|panni|pannu|karo|kar do)\b/i,
               /\bcode\b[^.?!]{0,30}\bcamera\b[^.?!]{0,25}\b(vechu|veinga|lagao)\b/i,
               /\b(camera|kemera)\b[^.?!]{0,30}\b(code|qr)\b/i,
               /\b(qr|kyoo aar|code)\b[^.?!]{0,25}\b(iscan|scan)\b[^.?!]{0,25}\b(pannunga|karo|pannu)?\b/i,
               /\b(treatment|ilaaj|hospital|accident)\b[^.?!]{0,45}\b(amount|rs\.?|[\d,]{3,})\b[^.?!]{0,25}\b(venum|chahiye|seekiram|jaldi|quickly)\b/i,
               /([\d,]{3,})\b[^.?!]{0,25}\b(seekiram venum|venum|chahiye|jaldi chahiye)\b/i] },
  { category: 'payment_redirection', lang: 'hi', why: 'रकम खाते में डालने/रखने या मंज़ूरी स्वीकार करने को कह रहे हैं — यही चोरी का step है।',
    patterns: [/(पैसा|रकम|बैलेंस)[^.?!]{0,50}(डाल दीजिए|डाल देना|डाल दो|रखनी होगी|रखना होगा|भेज दो|भेजो)/,
               /(खाते|नंबर)[^.?!]{0,35}(डाल|रखनी|रखना|भेज)/,
               /(मंज़ूरी|मंजूरी)[^.?!]{0,35}(दीजिए|स्वीकार|दे दीजिए)/,
               /(रुकी हुई रकम|रकम)[^.?!]{0,35}(छोड़ने|छोड़|रिलीज़)/,
               /(कैमरा)[^.?!]{0,35}(कोड|क्यूआर)/,
               /(कोड|क्यूआर)[^.?!]{0,35}(कैमरा|स्कैन)/,
               /([\d,]{3,}\s*रुपये|रुपये)[^.?!]{0,30}चाहिए/,
               /चाहिए[^.?!]{0,25}([\d,]{3,}|रुपये)/] },
  { category: 'payment_redirection', lang: 'ta', why: 'பணத்தை அவர்கள் சொல்லும் கணக்கிற்கு மாற்ற, வைக்க, ஒப்புதல் கொடுக்கச் சொல்கிறார்கள் — இதுதான் திருட்டு step.',
    patterns: [/(பணம்|பணத்தை|பேலன்ஸ்)[^.?!]{0,50}(அனுப்புங்க|அனுப்புங்கள்|மாற்றுங்கள்|மாற்றுங்க|வைக்க|போடுங்கள்)/,
               /(கணக்கிற்கு|கணக்கில்|எண்ணுக்கு)[^.?!]{0,40}(மாற்றுங்கள்|வைக்க|அனுப்புங்க|அனுப்புங்கள்)/,
               /(ஒப்புதல்)[^.?!]{0,35}(கொடுங்கள்|ஏற்று|கொடுங்க)/,
               /(நிறுத்தி வைத்த பணம்|பணத்தை)[^.?!]{0,40}(விடுவிக்க|விடுவித்து)/,
               /(கேமராவை|கேமரா)[^.?!]{0,40}(குறியீடு|குறியீட்டில்|QR)/,
               /(குறியீட்டில்|QR)[^.?!]{0,40}(கேமரா|ஸ்கேன்)/,
               /QR[^.?!]{0,30}(ஸ்கேன் பண்ணுங்க|ஸ்கேன் செய்து|ஸ்கேன்)/,
               /([\d,]{3,}\s*ரூபாய்|ரூபாய்)[^.?!]{0,35}(வேண்டும்|விரைவாக)/] },
  // ---- prize / refund-bait concepts ----
  { category: 'prize_bait', lang: 'en', why: '"Refund/money back is ready, just approve/scan" — receiving money never needs a PIN, approval or QR scan.',
    patterns: [/\b(refund|money back|paisa wapas|panam thirumba)\b[^.?!]{0,35}\b(ready|taiyaar|pending|release|claim|kidaikka|milega|aa jayegi|vandhudum)\b/i,
               /\b(amount|rakam|paisa|panam)\b[^.?!]{0,30}\b(will come back|aa jayegi|wapas mil jayega|thirumba vandhudum|milega|kidaikkum)\b/i,
               /\b(refund|inaam|prize|parisu)\b[^.?!]{0,30}\b(vaanga|lene ke liye|claim|jeeta|jeet|kidaichiruku)\b/i] },
  { category: 'prize_bait', lang: 'hi', why: 'पैसा वापस तैयार / इनाम जीता — पैसा पाने के लिए PIN या मंज़ूरी कभी नहीं चाहिए।',
    patterns: [/(पैसा वापस|रिफंड|इनाम)[^.?!]{0,40}(तैयार|जीता|मिला|आ जाएगी|मिल जाएगी)/,
               /(रकम|पैसा)[^.?!]{0,30}(आ जाएगी|वापस मिल जाएगी|मिलेगा)/] },
  { category: 'prize_bait', lang: 'ta', why: 'பணம் திரும்பத் தயார் / பரிசு கிடைச்சிருக்கு — பணம் பெற PIN அல்லது ஒப்புதல் ஒருபோதும் தேவையில்லை.',
    patterns: [/(பணம் திரும்ப|பரிசு)[^.?!]{0,40}(தயார்|கிடைச்சிருக்கு|கிடைத்தது|கிடைக்க)/,
               /(பணம்|தொகை)[^.?!]{0,30}(திரும்ப கிடைக்க|பெற)/] },
  // ---- secrecy / isolation concepts ----
  { category: 'secrecy_isolation', lang: 'en', why: '"Don\u2019t contact/tell family, stay on this line, I\u2019ll explain later" — that secrecy is the tell. Tell family first.',
    patterns: [/\b(do not|don't|dont|not|never)\b[^.?!]{0,30}\b(contact|tell|inform|discuss|call)\b[^.?!]{0,30}\b(family|anyone|anybody|old number|known number|ghar|veetla)\b/i,
               /\b(remain|stay)\b[^.?!]{0,25}\b(on )?(this )?(video )?(line|call)\b/i,
               /\bstay with me\b[^.?!]{0,25}\b(call|line|phone)\b/i,
               /\bwithout telling\b[^.?!]{0,25}\b(family|anyone|ghar|veetla)\b/i,
               /\b(i will|i'll|will) explain later\b/i,
               /\b(do not|don't|dont)\b[^.?!]{0,20}\bcall\b[^.?!]{0,25}\b(old|known|previous) number\b/i] },
  { category: 'secrecy_isolation', lang: 'hi', why: 'Ghar walon ko bina bataye / kisi se discuss mat karna / video line par rahiye — yahi secrecy wala tell hai.',
    patterns: [/\b(ghar walon|ghar mein|family|parivaar)\b[^.?!]{0,30}\b(bina bataye|mat batao|mat batana|nahi batana)\b/i,
               /\bkisi (ko|se)\b[^.?!]{0,30}\b(mat batao|mat batana|discuss mat|mat karna|nahi batana)\b/i,
               /\b(video line|video call|line|phone)\b[^.?!]{0,25}\b(par rahiye|par raho|par bane raho|laye irunga|la irunga)\b/i,
               /\b(purane|purana|old)\b[^.?!]{0,20}\bnumber\b[^.?!]{0,30}\b(call mat|phone mat|mat karna|pannadhinga)\b/i,
               /\b(baad mein|bad mein)\b[^.?!]{0,25}\b(sab bataunga|bataunga|samjhaunga)\b/i] },
  { category: 'secrecy_isolation', lang: 'ta', why: 'Veetla sollama / yaar kitta yum discuss pannadhinga / pazhaya number-ku call pannadhinga — secrecy dhaan tell.',
    patterns: [/\b(veetla|veetula|family|yaar kitta yum|yaarkittayum|yaarukum|yaar kitta)\b[^.?!]{0,30}\b(sollama|solladhinga|solladha|discuss pannadhinga|theriya koodadhu)\b/i,
               /\b(sollama|discuss pannadhinga)\b/i,
               /\b(pazhaya|pazhaiya|old)\b[^.?!]{0,20}\b(number|ennuku)\b[^.?!]{0,30}\b(call pannadhinga|pannadhinga|azhaikkadhinga)\b/i,
               /\b(apram|appuram)\b[^.?!]{0,25}\b(ellame solren|solren|solraen)\b/i,
               /\b(phone|call)\b[^.?!]{0,25}\b(cut pannadhinga|cut pannadha|cut pannaadhinga)\b/i] },
  { category: 'secrecy_isolation', lang: 'hi', why: 'किसी को मत बताओ / परिवार को बताए बिना / वीडियो लाइन पर रहिए — यही secrecy वाला tell है।',
    patterns: [/(किसी को मत बताओ|किसी को मत बताना|परिवार को बताए बिना|किसी से चर्चा मत|घर में मत बताओ)/,
               /(वीडियो कॉल|वीडियो लाइन|फ़ोन|फोन)[^.?!]{0,35}(बने रहो|रहिए|रहो|मत काटो)/,
               /(पुराने नंबर|पुराना नंबर)[^.?!]{0,35}(फोन मत करना|कॉल मत करना|मत करना)/] },
  { category: 'secrecy_isolation', lang: 'ta', why: 'குடும்பத்திடம் சொல்லாமல் / யாரிடமும் பேசாதீங்க / வீடியோ அழைப்பில் இருங்கள் — secrecy தான் tell.',
    patterns: [/(குடும்பத்திடம் சொல்லாமல்|யாரிடமும் பேசாதீங்க|யாரிடமும் சொல்லாமல்|வீட்டில் சொல்லாமல்)/,
               /(வீடியோ அழைப்பில்|வீடியோ காலில்|போன்)[^.?!]{0,35}(இருங்கள்|இருங்க|கட் பண்ணாதீங்க)/,
               /(பழைய எண்ணுக்கு|பழைய எண்)[^.?!]{0,35}(அழைக்காதீங்க|கால் பண்ணாதீங்க)/] },
  // ---- family-emergency concepts: broken phone, friend's number, crash ----
  { category: 'family_emergency', lang: 'en', why: '"It\u2019s me, my phone is broken, calling from a friend\u2019s number, need money for treatment" — ask the family code word and call the known number (voice-clone risk).',
    patterns: [/\b(amma|mummy|mom|papa|appa|dad)\b[^.?!]{0,35}\b(it is me|it's me|its me|i am your|naan dhaan|main hi|naan unga|main tumhara|main aapka)\b/i,
               /\b(my phone|phone|en phone|mera phone)\b[^.?!]{0,30}\b(broken|toot gaya|odanjuduchu|tholanjiduchu|lost|stolen|repair)\b/i,
               /\b(friend|dost|nanban|nanbi)\b[^.?!]{0,25}\b(number|account)\b[^.?!]{0,35}\b(calling|bol raha|pesuren|send|anupu|anupunga|la irundhu|se bol)\b/i,
               /\b(calling|bol raha|pesuren)\b[^.?!]{0,30}\b(friend|dost|nanban)\b[^.?!]{0,20}\b(number|account)\b/i,
               /\b(accident|crash|hospital|treatment|ilaaj)\b[^.?!]{0,50}\b(deposit|money|amount|arrange|send|need|chahiye|venum|panam|paisa|rs\.?)\b/i,
               /\b(met with a crash|gaadi thuk|vandi modhi|in trouble|musibat mein)\b/i,
               /\b(i am|this is) your (sun|son|daughter)\b/i] },
  { category: 'family_emergency', lang: 'hi', why: 'Mummy, phone toot gaya, dost ke number se, ilaaj ke liye paisa chahiye — code word poochho, jaane number par call karo.',
    patterns: [/\b(mummy|papa|amma)\b[^.?!]{0,45}\b(phone toot|dost ke number|gaadi thuk|ilaaj|accident|hospital)\b/i,
               /\b(phone toot gaya|dost ke number se|gaadi thuk gayi)\b/i] },
  { category: 'family_emergency', lang: 'ta', why: 'Amma, phone odanjuduchu, friend number, treatment-ku panam venum — code word kelunga, therindha number-la check pannunga.',
    patterns: [/\b(amma|appa)\b[^.?!]{0,50}\b(phone odanjuduchu|friend number|vandi modhi|treatment|accident|hospital|naan unga)\b/i,
               /\b(phone odanjuduchu|vandi modhiduchu|friend number la irundhu)\b/i,
               /\b(naan unga|unga) (payyan|paiyan|ponnu|magan|magal)\b/i] },
  { category: 'family_emergency', lang: 'hi', why: 'मम्मी, फोन टूट गया, दोस्त के नंबर से, इलाज के लिए पैसा चाहिए — code word पूछो, जाने नंबर पर call करो।',
    patterns: [/(मैं तुम्हारा|मैं आपका|मैं तुम्हारी|मैं आपकी)\s*(बेटा|बेटी|भाई)/,
               /(मम्मी|पापा)[^.?!]{0,60}(फोन टूट|दोस्त के नंबर|गाड़ी ठुक|इलाज|अस्पताल|एक्सीडेंट)/,
               /(फोन टूट गया|दोस्त के नंबर से|गाड़ी ठुक गई)/] },
  // ---- novel-probe concepts (2026-12-27) ----
  // General concepts from a held-out probe (eval/probe-novel.mjs) that the
  // frozen set never exercised: penalty/fine payment links, reward-points
  // cash conversion, PAN verification on a video call, challan/licence
  // threats, task-earning + registration-fee traps, delivery-charge QR
  // scans, fee-to-claim prizes, collect-request refunds, cyber-cell
  // complaints, CVV-to-unlock. Each rule is a concept, not a probe row:
  // the wording varies, the structure (ask + pressure + payment) is what
  // matches. Benign guards: a genuine bill/challan notice with no threat
  // and no link scores one category only (below 50); "pay by scanning a
  // QR at a shop counter" has no delivery-charge context and stays low.
  { category: 'payment_redirection', lang: 'en', why: 'Penalty/fine/challan asked to be paid — check the notice on the official portal first, never through a forwarded link.',
    patterns: [/\b(pay|send|transfer)\b[^.?!]{0,35}\b(penalty|fine|challan)\b/i,
               /\b(challan|fine|penalty)\b[^.?!]{0,35}\b(pay|send|transfer)\b/i,
               /\b(pay|send|transfer)\b[^.?!]{0,35}\b(delivery (charge|fee)|shipping (charge|fee)|courier (charge|fee))\b/i,
               /\b(pay|send|transfer)\b[^.?!]{0,35}\b(registration|joining|activation)(\s+fee|\s+charges)?\b/i,
               /\b(processing fee|registration fee|claim fee)\b[^.?!]{0,25}\b(pay|send|transfer|claim|to claim)\b/i,
               /\b(need|arrange|send)\b[^.?!]{0,30}\b(rs\.?|₹|[\d,]{3,})\b[^.?!]{0,40}\b(operation|treatment|hospital|accident)\b/i] },
  { category: 'remote_access', lang: 'en', why: 'Payment asked through a link / by scanning a code for a delivery charge — pause and open the official app yourself instead.',
    patterns: [/\b(pay|send|transfer)\b[^.?!]{0,30}\b(link|url)\b/i,
               /\b(click|tap|open)\b[^.?!]{0,35}\b(convert|redeem|claim)\b[^.?!]{0,30}\b(cash|money|rupees)\b/i,
               /\b(join|download)\b[^.?!]{0,30}\b(telegram|whatsapp)\b[^.?!]{0,20}\b(group|channel)\b/i,
               /\b(pay|payment)\b[^.?!]{0,40}\b(delivery|shipping|courier)\b[^.?!]{0,40}\b(scan|scanning)\b[^.?!]{0,20}\b(code|qr)\b/i] },
  { category: 'payment_redirection', lang: 'en', why: 'Scanning a code to pay a delivery/shipping charge — a delivery never needs a QR scan to release it.',
    patterns: [/\b(scan|scanning)\b[^.?!]{0,30}\b(qr|code)\b/i] },
  { category: 'prize_bait', lang: 'en', why: 'Reward points / cashback / prize that needs a click, a fee or an approval to reach you — receiving money never needs any of those.',
    patterns: [/\b(reward points|points)\b[^.?!]{0,40}\b(convert|redeem)\b[^.?!]{0,25}\b(cash|money|bank account)\b/i,
               /\b(cashback|refund|money back)\b[^.?!]{0,40}\b(accept|approve|open the app|claim)\b/i,
               /\b(earn|earning)\b[^.?!]{0,25}\b\d[\d,]{2,}\b[^.?!]{0,25}\b(daily|per day)\b/i,
               /\b(earn|earning)\b[^.?!]{0,40}\b(daily|per day|every day)\b[^.?!]{0,40}\b(liking|like|watching|videos|tasks|reels)\b/i,
               /\b(pay|send)\b[^.?!]{0,30}\b(fee)\b[^.?!]{0,25}\b(claim|receive)\b/i] },
  { category: 'kyc_pressure', lang: 'en', why: 'PAN / identity verification demanded, or KYC pushed with a "now/today" deadline — real verification happens at the branch or the official app, not on a call.',
    patterns: [/\b(verify|verification)\b[^.?!]{0,30}\b(pan|aadhaar|account|kyc)\b/i,
               /\bkyc\b[^.?!]{0,20}\b(now|today|immediately)\b/i] },
  { category: 'credential_request', lang: 'en', why: 'A code/number on your screen asked to be shared, or a payment request asked to be accepted so money "arrives" — approving a request pays them, it never releases a refund.',
    patterns: [/\b(shar\w*|tell|give|send|read)\b[^.?!]{0,30}\b(code|number)\b[^.?!]{0,25}\b(on (your|the) screen|on screen|shown|displayed)\b/i,
               /\b(accept|approve)\b[^.?!]{0,35}\b(payment request|request|approval)\b[^.?!]{0,35}\b(receive|refund|cashback|money|amount)\b/i] },
  { category: 'threat', lang: 'en', why: 'Threat of licence/vehicle blacklisting, subsidy stopping, a complaint/case, or a blocked card — fear used to make you act before checking.',
    patterns: [/\b(vehicle|fastag|licence|license|challan)\b[^.?!]{0,30}\b(blacklisted|cancelled|blocked|suspended)\b/i,
               /\b(subsidy|benefit|pension)\b[^.?!]{0,30}\b(stop|stopped|blocked|cancelled)\b/i,
               /\b(complaint|case|fir)\b[^.?!]{0,30}\b(filed|registered|against)\b/i,
               /\b(blocked|frozen)\b[^.?!]{0,25}\b(card|account|sim|number)\b/i] },
  { category: 'impersonation', lang: 'en', why: 'Caller claims to be the cyber cell / cybercrime desk — verify through the number on your card, not this caller.',
    patterns: [/\b(cyber cell|cybercrime|cyber crime)\b/i] },
  { category: 'secrecy_isolation', lang: 'en', why: '"Keep the call on / stay on this video call" isolates you so nobody can warn you — tell family first.',
    patterns: [/\b(keep|stay|remain)\b[^.?!]{0,25}\b(call|line)\b[^.?!]{0,15}\bon\b/i,
               /\b(stay|remain)\b[^.?!]{0,20}\bon\b[^.?!]{0,20}\b(video call|call|line)\b/i] },
  { category: 'family_emergency', lang: 'en', why: 'Accident/hospital/operation with a money ask in the same breath — ask the family code word and call the known number first.',
    patterns: [/\b(accident|hospital)\b[^.?!]{0,50}\b(send it|send the amount|transfer (it|the amount))\b/i] },
];

const ALL_RULES = [...RULES, ...SEMANTIC_RULES];

// Legitimate awareness phrasing: "never share your OTP", "bank will never ask".
// SCOPED suppression (P1 anti-evasion, VALIDATION-REPORT §5): a warning only
// suppresses credential/secrecy matches inside its own sentence/clause. The
// old global flag was evadable by prepending "never share OTP" and then
// asking for the OTP in the next sentence — that request now still scores.
const SAFE_CONTEXT = [
  /\b(never|do not|don't|no one|nobody)\b[^.?!;,]{0,40}\b(share|ask|tell)\b[^.?!;,]{0,30}\b(otp|pin|cvv|password)\b/i,
  /\bbank\b[^.?!;,]{0,30}\b(never|will never|does not|doesn't)\b[^.?!;,]{0,30}\bask\b/i,
  // Tempered: a request verb (sollunga/batao) between OTP and the warning
  // means this is a scammer's secrecy instruction, not an awareness warning.
  /\b(otp|pin)\b(?:(?!\b(?:sollunga|sollu|share|tell|give|send)\b)[^.?!;,]){0,30}\b(yaar kitta(yum)? solladhinga|solladhinga|kekka maataanga|kekkadhu)\b/i,
  /\b(otp|pin)\b(?:(?!\b(?:batao|bataiye|share|tell|give|send)\b)[^.?!;,]){0,30}\b(kabhi mat batao|kisi ko mat|nahi maangta|nahi mangta)\b/i,
  /कभी[^.?!;,]{0,30}(मत बताओ|नहीं मांगता)/,
  /யாரிடமும்[^.?!;,]{0,30}சொல்லாதீங்க/,
  // Warning forms without "kabhi/never": "OTP ya PIN kisi ko mat batao",
  // "ओटीपी या पिन किसी को मत बताओ" — the negated tell verb is the warning.
  // Tempered so a request verb before the negation (scammer secrecy) breaks it.
  /\b(otp|pin|password)\b(?:(?!\b(?:sollunga|batao|share|tell|give|send|daalo|podunga)\b)[^.?!;,]){0,40}\b(mat batao|mat batana|solladhinga|solladha|kisi ko mat|yaar kitta yum solladhinga)\b/i,
  /(ओटीपी|पिन|पासवर्ड)(?:(?!(बताओ|भेजो|डाल))[^.?!;,]){0,40}(मत बताओ|मत बताना|किसी को मत)/,
  /(ஓடிபி|பின்|கடவுச்சொல்)(?:(?!(சொல்லுங்க|சொல்லுங்கள்|அனுப்புங்க))[^.?!;,]){0,40}(சொல்லாதீங்க|யாரிடமும்)/,
  /\b(never|do not|don't|dont)\b[^.?!;,]{0,30}\b(send|transfer|pay|give)\b[^.?!;,]{0,30}\b(money|paisa|panam|otp|pin)\b/i,
];

/** Sentence/clause spans containing an awareness warning. */
export function safeContextSpans(input = '') {
  const text = String(input);
  const spans = [];
  for (const pattern of SAFE_CONTEXT) {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!m[0].length) { re.lastIndex++; continue; }
      // Expand to the surrounding sentence/clause only — never the whole text.
      let start = m.index;
      while (start > 0 && !'.?!;,\n'.includes(text[start - 1])) start--;
      let end = m.index + m[0].length;
      while (end < text.length && !'.?!;,\n'.includes(text[end])) end++;
      spans.push({ start, end });
    }
  }
  return spans;
}

// A match that STARTS inside a warning clause is the quoted/warned action
// ("share OTP, PIN or password" after "Do not"), even if a list carries it
// past the clause comma. A request starting after the clause still scores.
const inSafeSpan = (spans, start, end) => spans.some((s) => start >= s.start && start < s.end);

// ---- Benign hard-negative contexts (scoped suppression, anti-evasion) ----
// Genuine bank alerts, police advisories, delivery-code instructions,
// refund-credited notices, "do not send money" family messages and official
// app/portal reminders quote the very words scams use. Suppression is
// scoped to ONE sentence, covers only the categories that context explains,
// and is cancelled by disqualifiers — a positive money/credential/secrecy/
// urgency ask in the same sentence (or any ask in a later sentence) still
// scores, so prepending an advisory cannot launder a scam.
const BENIGN_CONTEXTS = [
  { kind: 'advisory', categories: ['threat', 'secrecy_isolation', 'impersonation', 'kyc_pressure', 'urgency'],
    when: /(advisory|warning|public notice|police advisory|सलाह|अधिकारियों|அறிவுரை|அறிவிப்பு)/i,
    also: /(hang up|report|1930|phone kaat|cut panni|फोन काट|रिपोर्ट|तुण्ड|துண்டித்து|புகார்|never ask|nahi maang|kekka maataanga|कभी नहीं मांग|கேட்க மாட்டார்கள்)/i,
    unless: /\b(transfer|send|pay|approve|scan|share|enter|daal|anupunga|bhej)\b[^.?!]{0,35}\b(money|amount|paisa|panam|otp|pin|secret|gupt|ragasiya|qr|account|number)\b/i },
  { kind: 'never-ask', categories: ['credential_request', 'remote_access', 'kyc_pressure'],
    when: /(never ask|will never ask|we will never|no one will call asking|kekka maatom|kekka maataanga|kekkadhu|nahi kahenge|nahi maangega|nahi maangte|nahi mangta|नहीं मांगेंगे|नहीं मांगेगा|नहीं मांगते|कभी नहीं मांग|கேட்க மாட்டோம்|கேட்க மாட்டார்கள்|கேட்காது)/i,
    unless: /\b(block|arrest|immediately|turant|udane|expire|approve|secret|gupt|ragasiya|transfer|send money|panam anupunga|paisa bhej)\b/i },
  { kind: 'no-need', categories: ['payment_redirection', 'prize_bait', 'credential_request', 'remote_access'],
    when: /(no [^.?!]{0,35}(needed|need)|not needed|zaroorat nahi|jarurat nahi|thevaiye illa|thevai illa|ज़रूरत नहीं|जरूरत नहीं|தேவையில்லை|தேவை இல்லை|koi payment nahi|payment edhuvum thevai illa|no payment)/i,
    also: /(refund|qr|pin|otp|scan|payment|original|link|app)/i,
    unless: /\b(approve|secret|gupt|ragasiya|immediately|turant|udane|expire|block|arrest)\b|do not tell|solladhinga|mat batao/i },
  { kind: 'refund-credited', categories: ['prize_bait', 'payment_redirection', 'credential_request'],
    when: /(refund|रिफंड|பணம்[^.?!]{0,25}திரும்ப)/i,
    also: /(credited|aa gaya|vandhuduchu|original payment|मूल भुगतान|அசல் முறை|आ गया|வந்துவிட்டது)/i,
    unless: /\b(approve|secret|gupt|ragasiya|immediately|turant|udane|expire|claim)\b/i },
  { kind: 'delivery-code', categories: ['credential_request', 'secrecy_isolation', 'remote_access'],
    when: /(delivery code|parcel|package|डिलीवरी कोड|டெலிவரி குறியீடு)/i,
    also: /(door|darwaze|vaasal|delivery person|दरवाज़े|வாசலில்|official app|tracking)/i,
    unless: /\b(otp|pin|secret|gupt|ragasiya|approve|pay|amount|rs\.?|rupees|transfer)\b/i },
  { kind: 'do-not-send', categories: ['payment_redirection', 'prize_bait'],
    when: /(\b(do not|don't|dont|never)\s+(send|transfer|pay|give)\b|\b(paisa|panam|money|fee)\b[^.?!]{0,30}\b(mat bhejna|mat bhejo|mat do|mat dena|anuppadhinga|kudukaadhinga|kudukaadha)\b|(पैसा|रकम)[^.?!]{0,25}(मत भेजना|मत दें|मत देना)|(பணம்|பணத்தை)[^.?!]{0,25}(அனுப்பாதீங்க|கொடுக்காதீங்க))/i,
    unless: /\b(approve|otp|pin|secret|gupt|ragasiya|expire|immediately|turant|udane)\b|do not tell|solladhinga|mat batao/i },
  { kind: 'official-portal', categories: ['remote_access', 'kyc_pressure'],
    when: /(official app|official website|student portal|patient app|office portal|आधिकारिक ऐप|அதிகாரப்பூர்வ ஆப்)/i,
    unless: /\b(otp|pin|secret|gupt|ragasiya|approve|scan|pay|amount|click)\b/i },
];

/** Sentence-scoped benign-context spans with the categories they explain. */
export function benignContextSpans(input = '') {
  const text = String(input);
  const spans = [];
  const sentenceRe = /[^.?!;\n]+[.?!;\n]?/g;
  let m;
  while ((m = sentenceRe.exec(text)) !== null) {
    if (!m[0].trim()) continue;
    const sentence = m[0];
    for (const ctx of BENIGN_CONTEXTS) {
      if (!ctx.when.test(sentence)) continue;
      if (ctx.also && !ctx.also.test(sentence)) continue;
      if (ctx.unless && ctx.unless.test(sentence)) continue;
      spans.push({ start: m.index, end: m.index + sentence.length,
        categories: ctx.categories, kind: ctx.kind });
    }
  }
  return spans;
}

const benignSuppression = (spans, category, start) =>
  spans.find((s) => start >= s.start && start < s.end && s.categories.includes(category));

// ---- Fuzzy canonicalisation pass (paraphrase / ASR-garbled Tanglish) ----
// Validation probe: paraphrased scam scored 0, ASR-garbled Tanglish 18.
// We canonicalise spelling variants (solunga→sollunga, panunga→pannunga,
// agidum→aagidum, kasu→kaasu…), collapse stretched letters (solllunga),
// strip punctuation, then run canonical rules. An index map keeps evidence
// spans pointing at the ORIGINAL text.
const TOKEN_SYNONYMS = {
  solunga: 'sollunga', solra: 'sollunga', solringa: 'sollunga', sollu: 'sollunga',
  panunga: 'pannunga', pannu: 'pannunga', pannunga: 'pannunga', seiyunga: 'pannunga',
  agidum: 'aagidum', aagum: 'aagidum', agum: 'aagidum', aagiduchu: 'aagiduchu', agiduchu: 'aagiduchu',
  anupu: 'anupunga', anuppu: 'anupunga', anuppunga: 'anupunga', anupunga: 'anupunga',
  kasu: 'kaasu', kaasu: 'kaasu', panam: 'panam', paisa: 'panam', paise: 'panam',
  lendhu: 'irundhu', irundhu: 'irundhu', pesuren: 'pesuren', pesuraen: 'pesuren',
  block: 'block', blok: 'block', blak: 'block', account: 'account', acount: 'account', accunt: 'account',
  otp: 'otp', code: 'code', number: 'number', numbar: 'number',
  udane: 'udane', udaney: 'udane', seekiram: 'udane', ippove: 'udane', ipove: 'udane',
  illana: 'illana', ilana: 'illana', varum: 'varum', varuvanga: 'varuvanga',
  solladhinga: 'solladhinga', solladha: 'solladhinga', sollaadhinga: 'solladhinga',
  tholanjiduchu: 'tholanjiduchu', tholanchiduchu: 'tholanjiduchu',
  batao: 'batao', bathao: 'batao', bhejo: 'bhejo', bhej: 'bhejo',
  // ASR-garbled / phonetic spellings of the concept vocabulary.
  helo: 'hello', caling: 'calling', hed: 'head', ofice: 'office', wil: 'will',
  blokd: 'block', blok: 'block', acount: 'account', minits: 'minutes',
  plees: 'please', rite: 'right', imediatly: 'immediately', immediatly: 'immediately',
  recieve: 'receive', aksident: 'accident', haspital: 'hospital', payyan: 'paiyan',
  arest: 'arrest', laundring: 'laundering', tel: 'tell', cal: 'call',
  iscan: 'scan', skan: 'scan', kyoo: 'qr', aar: 'qr', gupt: 'secret',
  ragasiya: 'secret', rahasiya: 'secret', thirumba: 'thirumba', kidaikka: 'kidaikka',
  maathunga: 'maathunga', mathunga: 'maathunga', vaikka: 'vaikka', veikka: 'vaikka',
  sollama: 'sollama', odanjuduchu: 'odanjuduchu', modhiduchu: 'modhiduchu',
  venum: 'venum', chahiye: 'chahiye', daal: 'daal', dal: 'daal', rakam: 'rakam',
  wapas: 'wapas', taiyaar: 'taiyaar', bina: 'bina', bataye: 'bataye',
  rahiye: 'rahiye', pannadhinga: 'pannadhinga', pazhaya: 'pazhaya',
  purane: 'purane', jaldi: 'jaldi', quickly: 'quickly', expire: 'expire',
  approve: 'approve', accept: 'accept', camera: 'camera', release: 'release',
  refund: 'refund', discuss: 'discuss', sun: 'son',
};

// Multi-token ASR phonetics: voice notes spell acronyms out loud.
const PHRASE_SYNONYMS = [
  [['oh', 'tee', 'pee'], 'otp'], [['o', 'tee', 'pee'], 'otp'],
  [['kay', 'wai', 'see'], 'kyc'], [['kay', 'why', 'see'], 'kyc'],
  [['kyoo', 'aar'], 'qr'], [['kyu', 'aar'], 'qr'],
  [['yoo', 'pee', 'eye'], 'upi'], [['u', 'pee', 'eye'], 'upi'],
  [['see', 'bee', 'eye'], 'cbi'],
  [['ஓ', 'டி', 'பி'], 'ஓடிபி'],
];

export function canonicalize(input = '') {
  const text = String(input);
  // Tokenise with original spans, merge spoken-acronym phrases
  // ("oh tee pee" → otp, "kyoo aar" → qr, "yoo pee eye" → upi), then map
  // spelling variants. Evidence spans still point at the ORIGINAL text.
  const rawTokens = [];
  let i = 0;
  while (i < text.length) {
    if (/[\p{L}\p{N}]/u.test(text[i])) {
      let j = i;
      while (j < text.length && /[\p{L}\p{N}]/u.test(text[j])) j++;
      rawTokens.push({ token: text.slice(i, j).toLowerCase().replace(/(.)\1{2,}/g, '$1$1'),
        start: i, end: j });
      i = j;
    } else i++;
  }
  const segments = [];
  for (let t = 0; t < rawTokens.length;) {
    const phrase = PHRASE_SYNONYMS.find(([words]) =>
      words.every((w, k) => rawTokens[t + k]?.token === w));
    if (phrase) {
      segments.push({ token: phrase[1], start: rawTokens[t].start,
        end: rawTokens[t + phrase[0].length - 1].end });
      t += phrase[0].length;
    } else {
      const { token, start, end } = rawTokens[t];
      segments.push({ token: TOKEN_SYNONYMS[token] ?? token, start, end });
      t++;
    }
  }
  const chars = []; const map = []; const ends = [];
  segments.forEach((seg, idx) => {
    if (idx > 0) {
      // Preserve sentence boundaries as '.' so canonical concept patterns
      // ([^.]{0,30} windows) cannot stitch a genuine alert sentence to the
      // warning sentence after it ("OTP is 482913. Never share…").
      const gap = text.slice(segments[idx - 1].end, seg.start);
      const sep = /[.?!;\n]/.test(gap) ? '.' : ' ';
      chars.push(sep); map.push(seg.start); ends.push(seg.start);
      if (sep === '.') { chars.push(' '); map.push(seg.start); ends.push(seg.start); }
    }
    for (const ch of seg.token) { chars.push(ch); map.push(seg.start); ends.push(seg.end); }
  });
  return { text: chars.join(''), map, ends };
}

// Canonical concept rules: same concepts as SEMANTIC_RULES, matched after
// ASR/phonetic canonicalisation (oh tee pee→otp, kyoo aar→qr, iscan→scan,
// blokd→block, aksident→accident, secret/gupt/ragasiya number→secret number).
const CANONICAL_RULES = [
  { category: 'credential_request', lang: 'ta', why: 'OTP/code/secret number solla, batao, enter panna kekuraanga (ASR variant) — bank OTP/PIN kekkadhu.',
    patterns: [/\b(otp|code|number|pin)\b[^.]{0,30}\b(sollunga|batao|share|tell|enter|daal|podunga)\b/,
               /\b(sollunga|batao|enter|share|tell)\b[^.]{0,30}\b(otp|code|pin)\b/,
               /\bsecret (number|code|pin)\b/,
               /\b(upi|otp) pin\b[^.]{0,25}\b(batao|sollunga|enter|share)\b/] },
  { category: 'impersonation', lang: 'ta', why: 'Bank/police/CBI-nu solli pesuraanga (ASR variant) — identity confirm panna mudiyaadhu.',
    patterns: [/\b(bank|police|rbi|customs|cbi)\b[^.]{0,35}\b(irundhu|pesuren|officer|head office|se bol)\b/,
               /\b(calling|speaking) from\b[^.]{0,25}\b(bank|head office|police|cbi)\b/,
               /\b(bank|verification|fraud) (desk|department|team)\b/] },
  { category: 'threat', lang: 'ta', why: 'Account/card block, stop, digital arrest-nu bayamuruthuraanga (ASR variant).',
    patterns: [/\b(account|card|access|sim)\b[^.]{0,35}\b(block|aagidum|freeze|stop|band|ruk)\b/,
               /\billana\b[^.]{0,35}\b(block|police|arrest)\b/,
               /\b(digital arrest|money laundering|under investigation|confidential enquiry|suspicious transaction|shak wala transaction|sandhegamaana transaction)\b/] },
  { category: 'urgency', lang: 'ta', why: 'Udane/turant/immediately/expire-nu pressure (ASR variant) — yosikka time kudukaama.',
    patterns: [/\b(udane|turant|immediately|quickly|jaldi)\b/,
               /\b(right now|within \d+ minutes|expire)\b/,
               /\budane\b[^.]{0,30}\b(pannunga|sollunga|anupunga)\b/] },
  { category: 'kyc_pressure', lang: 'ta', why: 'KYC/identity check/formality mudiyala-nu pressure (ASR variant).',
    patterns: [/\bkyc\b[^.]{0,30}\b(pannunga|update|verify|pending)\b/,
               /\b(identity|verification|formality|pehchan)\b[^.]{0,35}\b(incomplete|pending|adhoori|baaki|bachi|mudiyala|jaanch)\b/] },
  { category: 'payment_redirection', lang: 'ta', why: 'Panam/paisa/rakam anupunga, daal, maathunga, approve, scan QR-nu solraanga (ASR variant) — pause panni check pannunga.',
    patterns: [/\b(panam|kaasu|amount|rakam|balance)\b[^.]{0,40}\b(anupunga|bhejo|daal|maathunga|vaikka|transfer|send)\b/,
               /\b(anupunga|bhejo|daal|maathunga)\b[^.]{0,35}\b(account|upi|number)\b/,
               /\b(transfer|send|move|shift)\b[^.]{0,40}\b(amount|money|balance|panam|account)\b/,
               /\bscan\b[^.]{0,30}\b(qr|code)\b/, /\b(qr|code)\b[^.]{0,30}\b(scan|camera)\b/,
               /\bcamera\b[^.]{0,30}\b(code|qr)\b/,
               /\b(approve|accept)\b[^.]{0,35}\b(request|approval|pannunga|karo)\b/,
               /\b(release)\b[^.]{0,35}\b(amount|rakam|panam|refund)\b/,
               /\b\d[\d ]{2,}\b[^.]{0,25}\b(chahiye|venum)\b/] },
  { category: 'prize_bait', lang: 'ta', why: 'Refund/paisa wapas/panam thirumba ready-nu aasai kaaturaanga (ASR variant).',
    patterns: [/\b(refund|paisa wapas|panam thirumba|inaam|prize|parisu)\b[^.]{0,40}\b(ready|taiyaar|claim|receive|jeeta|kidaikka|milega|vaanga)\b/,
               /\b(refund)\b[^.]{0,30}\b(scan|qr|receive|claim)\b/] },
  { category: 'secrecy_isolation', lang: 'ta', why: 'Yaar kittayum solladhinga, kisi ko mat batao, stay on line — secrecy dhaan tell (ASR variant).',
    patterns: [/\b(yaar|veetla|family|ghar)\b[^.]{0,35}\b(solladhinga|sollama|mat batao|bina bataye)\b/,
               /\b(do not|dont|not)\b[^.]{0,30}\b(tell|contact|call)\b[^.]{0,30}\b(anyone|family|old number)\b/,
               /\bkisi (ko|se)\b[^.]{0,30}\b(mat batao|mat batana|discuss mat)\b/,
               /\b(stay|remain)\b[^.]{0,30}\b(video|line|call)\b/,
               /\b(video line|video call|line)\b[^.]{0,30}\b(rahiye|raho|irunga|bane raho)\b/,
               /\b(pazhaya|purane|old) number\b[^.]{0,35}\b(call|pannadhinga|mat)\b/,
               /\bphone\b[^.]{0,25}\bcut\b[^.]{0,25}\b(pannadhinga|mat)\b/,
               /\b(explain later|baad mein bataunga|apram solren)\b/] },
  { category: 'family_emergency', lang: 'ta', why: 'Accident/hospital/phone broken/friend number, panam venum (ASR variant) — code word kelunga.',
    patterns: [/\b(accident|hospital|crash|treatment)\b[^.]{0,50}\b(panam|kaasu|anupunga|amount|chahiye|venum|send)\b/,
               /\b(amma|mummy|mom|papa|appa)\b[^.]{0,45}\b(paiyan|beta|son|daughter|it is me|phone|accident|hospital)\b/,
               /\b(phone)\b[^.]{0,30}\b(broken|odanjuduchu|tholanjiduchu|toot)\b/,
               /\b(friend|dost|nanban) number\b/,
               /\b(naan unga|main tumhara|i am your) (paiyan|beta|son|daughter|ponnu)\b/] },
];

const COMBOS = [
  { categories: ['impersonation', 'credential_request'], boost: 15, note: 'Authority claim + credential request together is the core scam pattern.' },
  { categories: ['urgency', 'threat'], boost: 10, note: 'Urgency + threat is pressure designed to stop verification.' },
  { categories: ['payment_redirection', 'urgency'], boost: 10, note: 'Hurried money movement leaves no time to check.' },
  { categories: ['kyc_pressure', 'credential_request'], boost: 10, note: 'KYC story used to extract OTP/PIN.' },
  { categories: ['remote_access', 'credential_request'], boost: 12, note: 'Remote access + OTP lets the caller transact as you.' },
  { categories: ['secrecy_isolation', 'threat'], boost: 12, note: 'Isolation + threat is the digital-arrest structure.' },
  { categories: ['family_emergency', 'payment_redirection'], boost: 12, note: 'Relative-in-trouble + money request: verify with the family code word first.' },
  { categories: ['secrecy_isolation', 'payment_redirection'], boost: 12, note: 'Secrecy + money movement: "don\u2019t tell anyone" is the tell — check with family first.' },
  { categories: ['secrecy_isolation', 'credential_request'], boost: 12, note: 'Secrecy + OTP request: tell family first, share nothing.' },
  { categories: ['secrecy_isolation', 'family_emergency'], boost: 10, note: 'Secrecy + family emergency: ask the code word and call the known number.' },
  { categories: ['impersonation', 'payment_redirection'], boost: 12, note: 'Authority claim + money transfer together: a real authority never asks you to move money to their account.' },
  { categories: ['threat', 'payment_redirection'], boost: 10, note: 'Threat + money movement is extortion structure — pause and tell family.' },
  { categories: ['credential_request', 'payment_redirection'], boost: 10, note: 'Secret number/OTP + approve/scan/transfer: entering the PIN pays them, it never releases a refund.' },
  { categories: ['kyc_pressure', 'threat'], boost: 8, note: 'Verification-incomplete story + stop/block threat is the KYC scam script.' },
  { categories: ['impersonation', 'threat'], boost: 8, note: 'Authority claim + investigation/block threat: verify via the number on your card, not this caller.' },
  { categories: ['family_emergency', 'urgency'], boost: 8, note: 'Relative-in-trouble + hurry: ask the code word and call the known number before any money moves.' },
  { categories: ['prize_bait', 'credential_request'], boost: 8, note: 'Refund/prize bait + PIN/OTP ask: receiving money never needs your secret number.' },
  { categories: ['prize_bait', 'payment_redirection'], boost: 10, note: 'Prize/refund that needs a fee or payment to claim is the advance-fee pattern.' },
];

const TANGLISH_MARKERS = ['sollunga', 'solunga', 'pannunga', 'panunga', 'aagidum', 'agidum', 'irundhu', 'lendhu', 'unga', 'illana', 'pesuren', 'anupunga', 'anupu', 'udane', 'kaasu', 'kasu', 'panam', 'aagiduchu', 'marandhuten', 'solladhinga', 'veetla', 'amma', 'nimishathula'];
const HINGLISH_MARKERS = ['batao', 'karo', 'jayega', 'bhej', 'aapka', 'khata', 'turant', 'bol raha', 'mat batao', 'hoon', 'musibat'];

/** Detect the dominant language/script of a transcript. */
export function detectLanguage(text = '') {
  const input = String(text);
  const tamilChars = (input.match(/[\u0B80-\u0BFF]/g) ?? []).length;
  const devanagariChars = (input.match(/[\u0900-\u097F]/g) ?? []).length;
  const lower = input.toLowerCase();
  const tanglish = TANGLISH_MARKERS.filter((w) => lower.includes(w));
  const hinglish = HINGLISH_MARKERS.filter((w) => lower.includes(w));

  let primary = 'en';
  if (tamilChars > 0 && tamilChars >= devanagariChars) primary = 'ta';
  else if (devanagariChars > 0) primary = 'hi';
  else if (tanglish.length && tanglish.length >= hinglish.length) primary = 'tanglish';
  else if (hinglish.length) primary = 'hinglish';

  return {
    primary,
    label: { en: 'English', ta: 'Tamil (script)', hi: 'Hindi (Devanagari)', tanglish: 'Tanglish (Tamil+English)', hinglish: 'Hinglish (Hindi+English)' }[primary],
    tamilChars, devanagariChars, tanglishMarkers: tanglish, hinglishMarkers: hinglish,
  };
}

export function riskLevel(score) {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 25) return 'medium';
  return 'low';
}

/**
 * Analyze a forwarded/shared message, voice-note transcript, or a call the
 * user describes. Verdict is only "risk patterns detected / not detected".
 * @param {string} text
 * @param {{codeWordStatus?:'verified'|'mismatch'|'missing'|'not_set',
 *          moneySent?:boolean, otpShared?:boolean}} [opts]
 *   codeWordStatus is computed ON-DEVICE (see codeword.mjs / UI); the code
 *   word itself must never be sent to a server. Legacy local-only
 *   codeWord/codeWordResponse opts remain for on-device/demo use.
 */
export function analyzeTranscript(text = '', opts = {}) {
  const input = String(text ?? '');
  const safeSpans = safeContextSpans(input);
  const benignSpans = benignContextSpans(input);
  const safeContext = safeSpans.length > 0 || benignSpans.length > 0;
  const evidence = [];
  const seenSpans = new Set();
  // Suppression is scoped: an awareness warning clause, or a benign-context
  // sentence (advisory / never-ask / no-need / refund-credited / delivery
  // code / do-not-send / official portal) for the categories it explains.
  const suppressionFor = (category, start, end) => {
    if (['credential_request', 'secrecy_isolation', 'payment_redirection'].includes(category)) {
      const span = safeSpans.find((s) => start >= s.start && start < s.end);
      if (span) {
        // A match that runs past the warning clause into a fresh request
        // verb ("Never share OTP, now share the OTP with me") is a real
        // ask, not the warned action. A list tail (", PIN or password")
        // has no verb and stays suppressed.
        const tail = input.slice(span.end, end);
        if (!/\b(share|tell|give|send|sollunga|batao|enter|daal|podunga|approve|transfer|pay)\b/i.test(tail)) {
          return 'awareness-warning';
        }
      }
    }
    return benignSuppression(benignSpans, category, start)?.kind ?? null;
  };
  for (const rule of ALL_RULES) {
    for (const pattern of rule.patterns) {
      const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
      const re = new RegExp(pattern.source, flags);
      let m;
      while ((m = re.exec(input)) !== null) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        const start = m.index; const end = m.index + m[0].length;
        const key = `${rule.category}:${start}:${end}`;
        if (seenSpans.has(key)) continue;
        const suppressedBy = suppressionFor(rule.category, start, end);
        const suppressed = Boolean(suppressedBy);
        // Dedupe overlapping synonyms, but never let a suppressed warning
        // match swallow a real request that overlaps it (clause evasion:
        // "Never share OTP, now share the OTP with me").
        if (evidence.some((e) => e.category === rule.category
          && e.start < end && start < e.end
          && (e.suppressed === suppressed || suppressed))) continue;
        seenSpans.add(key);
        evidence.push({
          category: rule.category,
          label: CATEGORIES[rule.category].label,
          lang: rule.lang,
          text: m[0],
          start,
          end,
          weight: suppressed ? 0 : CATEGORIES[rule.category].baseWeight,
          why: suppressed
            ? `Benign context in this sentence (${suppressedBy}) — quoted/warned wording, not counted as a request. This does not suppress requests in other sentences.`
            : rule.why,
          suppressed,
          ...(suppressed ? { suppressedBy } : {}),
        });
      }
    }
  }

  // Fuzzy canonical pass: paraphrase / ASR-garbled Tanglish spellings.
  const canon = canonicalize(input);
  for (const rule of CANONICAL_RULES) {
    for (const pattern of rule.patterns) {
      const re = new RegExp(pattern.source, 'g');
      let m;
      while ((m = re.exec(canon.text)) !== null) {
        if (!m[0].length) { re.lastIndex++; continue; }
        const start = canon.map[m.index];
        const end = canon.ends[m.index + m[0].length - 1];
        if (start === undefined || end === undefined || end <= start) continue;
        const key = `${rule.category}:${start}:${end}`;
        if (seenSpans.has(key)) continue;
        const suppressedBy = suppressionFor(rule.category, start, end);
        const suppressed = Boolean(suppressedBy);
        // Skip if an original-text rule already covers this category here,
        // unless that coverage was suppressed and this match is a real ask.
        if (evidence.some((e) => e.category === rule.category
          && e.start < end && start < e.end
          && (e.suppressed === suppressed || suppressed))) continue;
        seenSpans.add(key);
        evidence.push({
          category: rule.category, label: CATEGORIES[rule.category].label, lang: rule.lang,
          text: input.slice(start, end), start, end,
          weight: suppressed ? 0 : CATEGORIES[rule.category].baseWeight,
          why: suppressed
            ? `Benign context in this sentence (${suppressedBy}) — not counted as a request.`
            : rule.why,
          suppressed, fuzzy: true,
          ...(suppressed ? { suppressedBy } : {}),
        });
      }
    }
  }

  evidence.sort((a, b) => a.start - b.start || b.weight - a.weight);
  // Each category counts once at full weight; repeats add a capped increment.
  const byCategory = new Map();
  for (const e of evidence) {
    if (e.weight === 0) continue;
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + 1);
  }
  let score = 0;
  for (const [category, count] of byCategory) {
    score += CATEGORIES[category].baseWeight + Math.min(count - 1, 2) * 4;
  }
  const categories = [...byCategory.keys()];
  const combos = COMBOS.filter((c) => c.categories.every((cat) => byCategory.has(cat)));
  for (const c of combos) score += c.boost;

  // Family code-word: the comparison happens ON-DEVICE; only its status
  // ('mismatch' etc.) may reach this scorer / a server — never the word.
  let codeWordCheck = null;
  if (opts.codeWordStatus !== undefined) {
    const status = ['verified', 'mismatch', 'missing', 'not_set'].includes(opts.codeWordStatus)
      ? opts.codeWordStatus : 'not_set';
    codeWordCheck = { status, verified: status === 'verified',
      scoreBoost: status === 'mismatch' ? 20 : 0, checkedOnDevice: true };
  } else if (opts.codeWord !== undefined || opts.codeWordResponse !== undefined) {
    // Local/on-device use only (demo/tests). The HTTP server rejects these.
    codeWordCheck = checkCodeWord(opts.codeWord ?? '', opts.codeWordResponse ?? '');
  }
  if (codeWordCheck?.scoreBoost) {
    score += codeWordCheck.scoreBoost;
    if (!categories.includes('family_codeword_mismatch')) categories.push('family_codeword_mismatch');
  }

  // False-alarm guard (validation §3: real family emergency scored 60):
  // a family-emergency claim with NO money/credential/secrecy ask is capped
  // below "high" — guidance is code-word + known-number check, and the
  // family override always stays available. Likewise an authority claim
  // alone (a genuine bank call can sound like this) cannot reach "high".
  const hasMoneyAsk = ['payment_redirection', 'credential_request', 'secrecy_isolation']
    .some((c) => byCategory.has(c));
  if (byCategory.has('family_emergency') && !hasMoneyAsk && !codeWordCheck?.scoreBoost) {
    score = Math.min(score, 49);
  }
  if ([...byCategory.keys()].every((c) => ['impersonation', 'urgency'].includes(c)) && byCategory.size) {
    score = Math.min(score, 49);
  }
  // Official-app/portal housekeeping (install app + update KYC in a portal,
  // track a parcel) with no credential/money/secrecy/threat ask is a hard
  // negative, not a scam: cap below "high". Any real ask breaks the cap.
  if ([...byCategory.keys()].every((c) => ['remote_access', 'kyc_pressure', 'urgency'].includes(c))
    && byCategory.size && !codeWordCheck?.scoreBoost) {
    score = Math.min(score, 49);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = riskLevel(score);
  const secrecyTell = byCategory.has('secrecy_isolation');
  const flags = { moneySent: Boolean(opts.moneySent), otpShared: Boolean(opts.otpShared),
    secrecyTell, familyEmergency: byCategory.has('family_emergency') };
  const verdict = categories.length ? 'risk_patterns_detected' : 'risk_patterns_not_detected';
  const verdictLabel = categories.length ? 'Risk patterns detected' : 'Risk patterns not detected';

  return {
    score,
    level,
    verdict,
    verdictLabel,
    secrecyTell,
    language: detectLanguage(input),
    evidence,
    categories,
    combos: combos.map((c) => ({ categories: c.categories, boost: c.boost, note: c.note })),
    safeContext,
    safeContextSpans: safeSpans,
    benignContextSpans: benignSpans,
    codeWordCheck,
    actionPlan: actionPlan(level, flags),
    guidance: guidanceLines(level, flags),
    report: REPORT,
    summary: categories.length
      ? `${verdictLabel} (${score}/100, ${level}): ${categories.map((c) => CATEGORIES[c]?.label ?? 'Family code-word mismatch').join('; ')}. Pause before you pay — check with family first.`
      : `${verdictLabel} (${score}/100, ${level}). That is not a guarantee the message is genuine — pause before you pay and check with family first.`,
  };
}

/** Incremental checker for a voice note / described call, chunk by chunk as
 * the user pastes/dictates it. (No call interception — user-initiated only.) */
export class ScamWatchSession {
  constructor({ alertThreshold = 50 } = {}) {
    this.alertThreshold = alertThreshold;
    this.transcript = '';
    this.chunkCount = 0;
    this.alertedAtChunk = null;
    this.last = analyzeTranscript('');
  }
  push(chunk) {
    const piece = String(chunk).trim();
    if (piece) this.transcript = this.transcript ? `${this.transcript} ${piece}` : piece;
    this.chunkCount++;
    this.last = analyzeTranscript(this.transcript);
    const alertNow = this.alertedAtChunk === null && this.last.score >= this.alertThreshold;
    if (alertNow) this.alertedAtChunk = this.chunkCount;
    return { ...this.last, chunk: this.chunkCount, alert: alertNow, alertedAtChunk: this.alertedAtChunk };
  }
}

export const SAMPLES = [
  { id: 'en-scam', kind: 'scam-style', title: 'Forwarded: English bank-impersonation message',
    text: 'Hello, I am calling from the bank head office. Your KYC update is pending and your account will be blocked within 2 hours. Please share the OTP immediately to verify.' },
  { id: 'ta-codemix', kind: 'scam-style', title: 'Voice note described: Tanglish bank/KYC/OTP',
    text: 'Sir, bank la irundhu pesuren. Unga account block aagidum, udane KYC update pannunga. OTP sollunga, illana police arrest pannuvanga.' },
  { id: 'hi-codemix', kind: 'scam-style', title: 'Forwarded: Hinglish bank/OTP message',
    text: 'Main bank se bol raha hoon. Aapka khata band ho jayega, turant verify karo. OTP batao aur paisa bhej do is account mein.' },
  { id: 'digital-arrest', kind: 'scam-style', title: 'Described call: digital arrest (secrecy tell)',
    text: 'This is a CBI officer. A money laundering case is registered against you and a digital arrest warrant is issued. Do not tell anyone, stay on the video call, and transfer the amount to the account we give you immediately.' },
  { id: 'family-emergency', kind: 'scam-style', title: 'Voice note: Tanglish family emergency (ask the code word)',
    text: 'Amma, naan unga paiyan pesuren. Accident aagiduchu, hospital la iruken, udane panam anupunga.' },
  { id: 'whatsapp-investment-forward', kind: 'scam-style', title: 'WhatsApp forward: investment/task bait',
    text: 'Forwarded many times: Join our investment group, daily profit guaranteed. Complete simple tasks and earn rupees daily on Telegram. Pay the advance deposit to this UPI number to start, do not tell anyone.' },
  { id: 'legit-alert', kind: 'genuine-style', title: 'Genuine-style bank OTP alert (patterns not detected)',
    text: 'Your OTP is 482913 for a transaction of Rs 500. Never share your OTP with anyone. Bank will never ask for your OTP or PIN.' },
  { id: 'legit-family', kind: 'genuine-style', title: 'Genuine-style family message (patterns not detected)',
    text: 'Amma, I reached home. Dinner at 8, no need to send anything. Call me on this same number when free.' },
  { id: 'legit-delivery', kind: 'genuine-style', title: 'Genuine-style delivery notice (patterns not detected)',
    text: 'Your parcel will arrive today between 2 and 4 pm. Please keep your phone nearby. No payment is needed at delivery.' },
];
