// Freeze / report guidance for India. Advisory only — RakshaVaani cannot
// freeze an account or file a report for you; it tells you exactly who to
// call, in what order. The first hour ("golden hour") matters most for
// getting money frozen before it is layered away.

export const REPORT = {
  helpline: '1930',
  helplineLabel: 'National Cyber Crime Helpline (India, 24x7)',
  portal: 'https://cybercrime.gov.in',
  portalLabel: 'National Cyber Crime Reporting Portal',
};

const step = (id, priority, title, detail, contact) =>
  ({ id, priority, title, detail, ...(contact ? { contact } : {}) });

/**
 * Structured action plan.
 * @param {'low'|'medium'|'high'|'critical'} level
 * @param {{moneySent?:boolean, otpShared?:boolean}} [flags]
 * @returns {Array<{id:string,priority:number,title:string,detail:string,contact?:string}>}
 */
export function actionPlan(level = 'low', { moneySent = false, otpShared = false, secrecyTell = false, familyEmergency = false } = {}) {
  const steps = [];
  const serious = level === 'high' || level === 'critical';

  if (moneySent) {
    steps.push(step('freeze-bank', 1, 'Freeze first: call your bank now',
      'Call the official number on your card/passbook (or visit the branch). Say "fraud transaction — freeze my account, UPI and cards" and ask for the transaction/UTR reference. Do this before anything else.'));
    steps.push(step('call-1930', 1, 'Call 1930 immediately (golden hour)',
      'The National Cyber Crime Helpline can alert banks to freeze the destination account. The sooner you call after the transfer, the better the chance of recovery.',
      REPORT.helpline));
    steps.push(step('report-portal', 2, 'File the report on cybercrime.gov.in',
      'Report under "Financial Fraud" with the UTR/transaction ID, amount, date/time, caller number and screenshots. Save the acknowledgement number.',
      REPORT.portal));
    steps.push(step('preserve-evidence', 2, 'Preserve evidence',
      'Screenshot the transaction, caller number, SMS/WhatsApp messages and any links. Note the exact time and what was said. Do not delete anything.'));
  }

  if (otpShared) {
    steps.push(step('change-credentials', 1, 'Change PINs and passwords now',
      'Change your UPI PIN, ATM PIN, net-banking and email passwords from a safe device. Turn on transaction alerts and check recent transactions.'));
    if (!moneySent) {
      steps.push(step('freeze-bank', 1, 'Ask your bank to freeze / watch the account',
        'Call the official number on your card, tell them an OTP/PIN was shared with a suspected scammer, and ask them to freeze or flag the account and cards.'));
      steps.push(step('call-1930', 2, 'Report it on 1930',
        'Even if no money has left yet, report the attempt so the number/account can be flagged.',
        REPORT.helpline));
    }
  }

  if (secrecyTell && !moneySent) {
    steps.push(step('secrecy-tell', 1, 'They said "don\u2019t tell anyone" \u2014 that secrecy is the tell',
      'Pause before you pay and tell a family member first. Genuine banks/officials never forbid you from checking with family.'));
  }
  if (familyEmergency && !moneySent) {
    steps.push(step('family-override', 1, 'Check with family first (override always available)',
      'Ask the family code word, then call the relative on their known number. A real emergency survives a two-minute check; never let urgency or a warning block a real family check.'));
  }
  if (serious && !moneySent && !otpShared) {
    steps.push(step('hang-up', 1, 'Pause before you pay \u2014 stop and check',
      'Do not share OTP/PIN, do not transfer money, do not click links, do not install apps. Hang up / stop replying and check with family first. A real bank/official will let you call back.'));
    steps.push(step('verify-official', 1, 'Verify on the official number only',
      'Call your bank on the number printed on your card/passbook — never a number the caller gave you. For a "relative in trouble", call that relative on their known number and ask the family code word.'));
    steps.push(step('call-1930', 3, 'If money left or OTP was shared, call 1930',
      'Call immediately and also report at cybercrime.gov.in.', REPORT.helpline));
  }

  if (level === 'medium' && !moneySent && !otpShared) {
    steps.push(step('verify-official', 1, 'Verify before acting',
      'Hang up and check through an official channel (number on your card / known family number) before doing anything the caller asked.'));
    steps.push(step('no-pressure', 2, 'Do not act under time pressure',
      'Urgency is the scammer\u2019s tool. A genuine bank or official can wait while you verify.'));
  }

  if (level === 'low' && !moneySent && !otpShared) {
    steps.push(step('stay-alert', 3, 'Risk patterns not detected \u2014 still pause before you pay',
      'Not detected does not prove a message is genuine. Never share OTP, UPI PIN, CVV or password. Check with family first, and set a family code word so a voice-clone "emergency" can be checked in seconds.'));
  }

  steps.push(step('tell-family', 3, 'Check with family first',
    'Tell parents/relatives about this message/call pattern and agree a family code word in person. Most vishing succeeds on the least-prepared person in the house.'));

  // De-duplicate by id (freeze/1930 can be added by two branches), keep order.
  const seen = new Set();
  return steps
    .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .sort((a, b) => a.priority - b.priority);
}

/** Flat guidance lines (back-compatible with the prototype's `guidance`). */
export function guidanceLines(level, flags = {}) {
  const lines = actionPlan(level, flags).map((s) => `${s.title} — ${s.detail}`);
  if (level === 'critical' || level === 'high' || flags.moneySent) {
    lines.push('TA: Phone cut pannunga. Bank official number-ku neengale call panni verify pannunga. Panam poirundha udane 1930-ku call pannunga.');
    lines.push('HI: Phone kaat do. Bank ke official number par khud call karke verify karo. Paisa gaya hai to turant 1930 par call karo.');
  }
  return lines;
}
