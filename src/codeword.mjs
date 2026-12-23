// Family code-word check.
//
// A family agrees one secret word/phrase in person (never over chat or a call
// that could be recorded). When a caller claims to be a relative in trouble —
// the classic AI voice-clone / "amma, accident aagiduchu, panam anupunga"
// emergency — you ask: "What is our family code word?" A real relative knows
// it; a scammer with a cloned voice does not.
//
// ON-DEVICE ONLY (P0, VALIDATION-REPORT §5): this comparison runs on the
// user's device. The code word is never transmitted to a server and never
// stored in plaintext anywhere — the UI stores only a salted SHA-256 hash
// in localStorage, shows it masked, and sends at most the resulting status
// ('verified'/'mismatch'/...) to the scorer. The HTTP server rejects any
// request that tries to send the word itself.

export function normalizePhrase(value = '') {
  return String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FORGOT = [
  /\b(forgot|don'?t remember|do not remember)\b/i,
  /\b(marandhuten|marandhutten|nyabagam illa|theriyala)\b/i, // Tanglish: "I forgot / don't remember / don't know"
  /\b(bhool gaya|bhool gayi|yaad nahi|nahi pata)\b/i, // Hinglish
  /மறந்துட்டேன்|ஞாபகம் இல்லை/,
  /भूल गया|भूल गई|याद नहीं/,
];

/**
 * @param {string} expected  the family's agreed code word/phrase
 * @param {string} response  what the caller said when asked
 * @returns {{status:'not_set'|'missing'|'verified'|'mismatch', verified:boolean,
 *            scoreBoost:number, guidance:string[]}}
 */
export function checkCodeWord(expected = '', response = '') {
  const want = normalizePhrase(expected);
  const got = normalizePhrase(response);

  if (!want) {
    return {
      status: 'not_set', verified: false, scoreBoost: 0,
      guidance: [
        'No family code word is set. Agree one in person with your family today — a word only you would know, never shared over chat.',
        'TA: Kudumbathoda oru secret code word nerla pesi fix pannunga.',
        'HI: Parivaar ke saath aamne-saamne ek secret code word tay karo.',
      ],
    };
  }
  if (!got) {
    return {
      status: 'missing', verified: false, scoreBoost: 0,
      guidance: [
        'Ask the caller: "What is our family code word?" Do not send money or share OTP until they answer correctly.',
        'TA: "Namma family code word enna?" nu kelunga. Sariya sollaama panam anupaadhinga.',
        'HI: "Hamara family code word kya hai?" poochho. Sahi jawaab bina paisa mat bhejo.',
      ],
    };
  }
  // Whole-phrase match inside a longer answer ("amma, code word is mango tree").
  const verified = ` ${got} `.includes(` ${want} `);
  if (verified) {
    return {
      status: 'verified', verified: true, scoreBoost: 0,
      guidance: [
        'Code word matched. Still call the relative back on their known number before sending any money — a code word is one check, not the only check.',
      ],
    };
  }
  const forgot = FORGOT.some((re) => re.test(String(response)));
  return {
    status: 'mismatch', verified: false, scoreBoost: 20,
    guidance: [
      forgot
        ? 'Caller could not recall the code word. A real relative in an emergency may panic — but so will a scammer. Treat as unverified: hang up and call the relative on their known number.'
        : 'Code word did NOT match. Treat the caller as an impersonator until proven otherwise: hang up and call the relative on their known number.',
      'Do not send money, do not share OTP/PIN. If money already left, call 1930 immediately.',
      'TA: Code word thappu. Phone cut panni, therindha number-la neengale call panni verify pannunga.',
      'HI: Code word galat hai. Phone kaat kar jaane-pehchaane number par khud call karke verify karo.',
    ],
  };
}
