import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTranscript, detectLanguage, ScamWatchSession, SAMPLES } from '../src/detector.mjs';

const byId = (id) => SAMPLES.find((s) => s.id === id);

test('English bank-impersonation scam: critical, evidence spans exact, 1930 guidance', () => {
  const s = byId('en-scam');
  const r = analyzeTranscript(s.text);
  assert.ok(r.score >= 75, `score ${r.score}`);
  assert.equal(r.level, 'critical');
  for (const cat of ['impersonation', 'kyc_pressure', 'threat', 'credential_request']) {
    assert.ok(r.categories.includes(cat), `missing ${cat}: ${r.categories}`);
  }
  for (const e of r.evidence) assert.equal(s.text.slice(e.start, e.end), e.text);
  assert.equal(r.report.helpline, '1930');
  assert.ok(r.guidance.some((g) => /1930/.test(g)));
  assert.ok(r.actionPlan.length >= 2);
});

test('Tanglish scam detected, language=tanglish', () => {
  const r = analyzeTranscript(byId('ta-codemix').text);
  assert.ok(r.score >= 50, `score ${r.score} cats ${r.categories}`);
  assert.ok(r.categories.includes('credential_request'));
  assert.ok(r.evidence.some((e) => e.lang === 'ta'));
  assert.equal(r.language.primary, 'tanglish');
});

test('Hinglish scam incl. payment redirection, language=hinglish', () => {
  const r = analyzeTranscript(byId('hi-codemix').text);
  assert.ok(r.score >= 75, `score ${r.score} cats ${r.categories}`);
  assert.ok(r.categories.includes('payment_redirection'));
  assert.ok(r.categories.includes('credential_request'));
  assert.equal(r.language.primary, 'hinglish');
});

test('Tamil script and Devanagari patterns match + language detection', () => {
  const ta = analyzeTranscript('உங்க கணக்கு முடக்கப்படும், உடனே பண்ணுங்க, ஓடிபி சொல்லுங்க');
  assert.ok(ta.categories.includes('threat'), ta.categories.join(','));
  assert.equal(ta.language.primary, 'ta');
  const hi = analyzeTranscript('आपका खाता बंद हो जाएगा, तुरंत बताओ, ओटीपी बताओ');
  assert.ok(hi.categories.includes('threat'), hi.categories.join(','));
  assert.equal(hi.language.primary, 'hi');
  assert.equal(detectLanguage('Hello, meeting at college tomorrow').primary, 'en');
});

test('digital-arrest: secrecy_isolation + threat combo fires', () => {
  const r = analyzeTranscript(byId('digital-arrest').text);
  assert.ok(r.categories.includes('secrecy_isolation'), r.categories.join(','));
  assert.ok(r.categories.includes('threat'));
  assert.ok(r.combos.some((c) => c.categories.includes('secrecy_isolation')));
  assert.equal(r.level, 'critical');
});

test('family-emergency Tanglish fires; wrong code word boosts score', () => {
  const text = byId('family-emergency').text;
  const plain = analyzeTranscript(text);
  assert.ok(plain.categories.includes('family_emergency'), plain.categories.join(','));
  const wrong = analyzeTranscript(text, { codeWord: 'mango tree', codeWordResponse: 'marandhuten' });
  assert.equal(wrong.codeWordCheck.status, 'mismatch');
  assert.ok(wrong.score > plain.score, `${wrong.score} > ${plain.score}`);
  assert.ok(wrong.categories.includes('family_codeword_mismatch'));
  const right = analyzeTranscript(text, { codeWord: 'mango tree', codeWordResponse: 'code word mango tree' });
  assert.equal(right.codeWordCheck.status, 'verified');
  assert.equal(right.score, plain.score); // verified never lowers scam-pattern score
});

test('legitimate bank OTP alert: risk patterns not detected (scoped warning suppression)', () => {
  const r = analyzeTranscript(byId('legit-alert').text);
  assert.equal(r.safeContext, true);
  assert.ok(r.score < 25, `score ${r.score}`);
  assert.equal(r.level, 'low');
});

test('benign conversation stays low with no evidence', () => {
  const r = analyzeTranscript('Hi, are we meeting at college tomorrow? Bring the project report and call me when you reach.');
  assert.equal(r.level, 'low');
  assert.equal(r.evidence.length, 0);
});

test('remote-access + prize/investment + QR trap categories fire', () => {
  const r = analyzeTranscript('You have won a lottery prize of 25 lakh, claim now. Install AnyDesk app and click the link we sent.');
  for (const cat of ['prize_bait', 'remote_access']) assert.ok(r.categories.includes(cat), cat);
  const qr = analyzeTranscript('Refund lene ke liye QR code scan karo, paisa bhej do account mein.');
  assert.ok(qr.categories.includes('payment_redirection'), qr.categories.join(','));
});

test('repetition alone cannot inflate score past one category', () => {
  const r = analyzeTranscript('urgent urgent urgent urgent urgent immediately right now');
  assert.ok(r.score < 50, `score ${r.score}`);
});

test('incremental voice-note checker alerts as chunks are added; benign never alerts', () => {
  const session = new ScamWatchSession({ alertThreshold: 50 });
  const results = [
    'Hello sir, I am calling from the bank head office',
    'your KYC update is pending, account will be blocked within 2 hours',
    'please share the OTP immediately',
  ].map((c) => session.push(c));
  assert.ok(results.some((r) => r.alert));
  assert.ok(session.alertedAtChunk <= 3);
  assert.equal(results.at(-1).level, 'critical');

  const benign = new ScamWatchSession();
  for (const c of ['hello amma', 'I reached college', 'will call in the evening']) {
    assert.equal(benign.push(c).alert, false);
  }
});

test('empty / whitespace / undefined input is low risk, no crash', () => {
  for (const input of ['', '   ', undefined]) {
    const r = analyzeTranscript(input);
    assert.equal(r.score, 0);
    assert.equal(r.level, 'low');
    assert.ok(Array.isArray(r.actionPlan));
  }
});
