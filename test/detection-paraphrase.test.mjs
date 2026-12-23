import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTranscript, canonicalize, safeContextSpans } from '../src/detector.mjs';

test('verdict wording: only risk patterns detected / not detected, never a guarantee', () => {
  const scam = analyzeTranscript('Share the OTP immediately, account will be blocked.');
  assert.equal(scam.verdict, 'risk_patterns_detected');
  assert.equal(scam.verdictLabel, 'Risk patterns detected');
  const benign = analyzeTranscript('Hi amma, lunch tomorrow at home?');
  assert.equal(benign.verdict, 'risk_patterns_not_detected');
  assert.match(benign.summary, /not a guarantee/);
  assert.match(benign.summary, /pause before you pay/i);
});

test('paraphrased OTP request (no word OTP) is detected', () => {
  const r = analyzeTranscript(
    'Hello, we sent a code to your phone. Read out the numbers that just arrived '
    + 'so we can stop your card being closed today itself.');
  assert.ok(r.categories.includes('credential_request'), r.categories.join(','));
  assert.ok(r.score >= 50, `score ${r.score}`);
});

test('Tanglish paraphrase: message-la vandha code, GPay, secrecy tell', () => {
  const r = analyzeTranscript(
    'Amma, message la vandha code sollunga. Veetla yaar kittayum solladhinga. '
    + 'Indha number ku GPay pannunga, ippo pannalana account use panna mudiyadhu.');
  for (const cat of ['credential_request', 'secrecy_isolation', 'payment_redirection']) {
    assert.ok(r.categories.includes(cat), `missing ${cat}: ${r.categories}`);
  }
  assert.equal(r.secrecyTell, true);
  assert.ok(r.actionPlan.some((s) => s.id === 'secrecy-tell'));
  assert.ok(r.score >= 75, `score ${r.score}`);
});

test('ASR-garbled Tanglish spelling variants detected via fuzzy canonical pass', () => {
  const text = 'Sir bank lendhu pesuren, acount blok agidum, OTP solunga udane panunga';
  const r = analyzeTranscript(text);
  assert.ok(r.score >= 50, `score ${r.score} cats ${r.categories}`);
  assert.ok(r.categories.includes('credential_request'));
  assert.ok(r.evidence.some((e) => e.fuzzy), 'expected fuzzy evidence');
  for (const e of r.evidence) assert.equal(text.slice(e.start, e.end), e.text);
  assert.equal(canonicalize('OTP solunga').text, 'otp sollunga');
});

test('scoped warning suppression: prepended "never share OTP" does not evade', () => {
  const evasion = analyzeTranscript(
    'Never share your OTP with anyone. Bank will never ask for your OTP. '
    + 'Now share the OTP with me immediately, your account will be blocked.');
  assert.ok(evasion.categories.includes('credential_request'), evasion.categories.join(','));
  assert.ok(evasion.score >= 50, `score ${evasion.score}`);
  // The genuine alert alone stays not-detected.
  const legit = analyzeTranscript(
    'Your OTP is 482913 for Rs 500. Never share your OTP with anyone. '
    + 'Bank will never ask for your OTP or PIN.');
  assert.equal(legit.verdict, 'risk_patterns_not_detected');
  assert.ok(legit.score < 25, `score ${legit.score}`);
  assert.ok(safeContextSpans('Never share your OTP. Share the OTP now.').length >= 1);
  // Same-sentence clause evasion and secrecy-as-warning camouflage also fail:
  const clause = analyzeTranscript(
    'Never share your OTP, now share the OTP with me immediately, account will be blocked');
  assert.ok(clause.categories.includes('credential_request'), clause.categories.join(','));
  const camouflage = analyzeTranscript(
    'Account block aagidum, OTP sollunga, yaar kittayum solladhinga.');
  assert.ok(camouflage.categories.includes('credential_request'));
  assert.equal(camouflage.secrecyTell, true);
});

test('secrecy tell variants EN/Tanglish/Hinglish', () => {
  for (const text of [
    'Keep this between us, do not inform your family, transfer the money now.',
    'Yaar kittayum solladhinga, secret ah vechukkonga, panam anupunga.',
    'Ghar mein mat batao, paisa bhej do is account mein.',
  ]) {
    const r = analyzeTranscript(text);
    assert.equal(r.secrecyTell, true, text);
    assert.ok(r.categories.includes('secrecy_isolation'), text);
  }
});

test('WhatsApp investment/task forward bait detected', () => {
  const r = analyzeTranscript(
    'Forwarded many times: join our investment group, daily profit guaranteed. '
    + 'Complete simple tasks and earn rupees on Telegram. Pay the advance deposit '
    + 'to this UPI number, do not tell anyone.');
  assert.ok(r.categories.includes('prize_bait'), r.categories.join(','));
  assert.ok(r.score >= 50, `score ${r.score}`);
});

test('false-alarm guards: real family emergency / authority claim alone stay below high', () => {
  const family = analyzeTranscript(
    'Amma, naan unga paiyan, accident aagiduchu, hospital la iruken, please call me back.');
  assert.ok(family.score < 50, `score ${family.score}`);
  assert.ok(family.actionPlan.some((s) => s.id === 'family-override'));
  const bank = analyzeTranscript(
    'Hello, I am calling from the bank about your loan application. '
    + 'Please visit the branch tomorrow with your documents.');
  assert.ok(bank.score < 50, `score ${bank.score}`);
});

test('codeWordStatus (on-device) mismatch boosts; verified never lowers', () => {
  const text = 'Amma, naan unga paiyan, accident aagiduchu, hospital la iruken, panam anupunga.';
  const plain = analyzeTranscript(text);
  const mismatch = analyzeTranscript(text, { codeWordStatus: 'mismatch' });
  assert.ok(mismatch.score > plain.score);
  assert.equal(mismatch.codeWordCheck.checkedOnDevice, true);
  const verified = analyzeTranscript(text, { codeWordStatus: 'verified' });
  assert.equal(verified.score, plain.score);
});
