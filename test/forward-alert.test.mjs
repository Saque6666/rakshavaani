import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateForwardCheck, decideFamilyAlert } from '../src/forward-check.mjs';
import { analyzeTranscript } from '../src/detector.mjs';

const SCAM = 'Sir, bank la irundhu pesuren. Account block aagidum, OTP sollunga, '
  + 'yaar kittayum solladhinga. My OTP is 482913, call 9876543210.';

test('WhatsApp-forward simulation: flow, verdict, circuit-breaker, mock alert', () => {
  const r = simulateForwardCheck({
    text: SCAM, source: 'whatsapp_forward',
    protectedLabel: 'Amma', protectorLabel: 'Son (protector)', consentToAlert: true,
  });
  assert.equal(r.mock, true);
  assert.equal(r.flow.length, 5);
  assert.equal(r.verdict, 'risk_patterns_detected');
  assert.equal(r.circuitBreaker.pauseBeforePay, true);
  assert.equal(r.familyAlert.shouldAlert, true);
  assert.equal(r.familyAlert.status, 'mock_sent');
  const alert = r.familyAlert.alert;
  assert.equal(alert.channel, 'mock_whatsapp');
  assert.equal(alert.containsMessageText, false);
  assert.match(alert.text, /Risk patterns detected/);
  assert.match(alert.text, /pause before paying/i);
  assert.deepEqual(alert.actions.map((a) => a.id),
    ['called_them', 'payment_paused', 'false_alarm']);
  // Alert must never leak OTP / phone / message text.
  assert.ok(!alert.text.includes('482913'));
  assert.ok(!alert.text.includes('9876543210'));
  assert.ok(!alert.text.includes('bank la irundhu'));
});

test('family alert loop: no consent → no alert, even for a critical score', () => {
  const r = simulateForwardCheck({ text: SCAM, consentToAlert: false });
  assert.ok(r.score >= 75);
  assert.equal(r.familyAlert.shouldAlert, false);
  assert.equal(r.familyAlert.status, 'not_sent_no_consent');
  assert.equal(r.familyAlert.alert, null);
});

test('family alert loop: benign forward → no alert, not-detected wording', () => {
  const r = simulateForwardCheck({
    text: 'Hi amma, college function photos forwarded, see you Sunday.',
    consentToAlert: true,
  });
  assert.equal(r.verdict, 'risk_patterns_not_detected');
  assert.equal(r.familyAlert.status, 'not_sent_below_threshold');
  assert.match(r.familyAlert.reason, /not a guarantee/);
});

test('secrecy tell + money ask alerts protector below score threshold', () => {
  const analysis = analyzeTranscript('Veetla solladhinga, indha number ku panam anupunga.');
  const decision = decideFamilyAlert(analysis, { consentToAlert: true });
  assert.equal(decision.shouldAlert, true, JSON.stringify({ score: analysis.score, cats: analysis.categories }));
});

test('voice-note source and code-word status flow through simulation', () => {
  const r = simulateForwardCheck({
    text: 'Amma, naan unga paiyan, accident aagiduchu, hospital la iruken, panam anupunga.',
    source: 'voice_note_transcript', consentToAlert: true, codeWordStatus: 'mismatch',
    protectedLabel: 'Amma', protectorLabel: 'Daughter (protector)',
  });
  assert.equal(r.source, 'voice_note_transcript');
  assert.match(r.flow[0].label, /Voice note/);
  assert.ok(r.categories.includes('family_codeword_mismatch'));
  assert.equal(r.familyAlert.shouldAlert, true);
});
