// WhatsApp-forward checker + family alert loop — MOCK / design prototype.
//
// Wedge (VALIDATION-REPORT §1): the user *voluntarily forwards* a suspicious
// WhatsApp message or voice note (or uses share-to-check / paste) BEFORE
// paying. RakshaVaani cannot and does not read WhatsApp chats (end-to-end
// encrypted) and does not intercept calls. This module simulates that flow
// end-to-end so the UX, verdict wording and protector alert can be tested
// before a real WhatsApp BSP integration exists:
//
//   forward → verdict (risk patterns detected / not detected)
//           → pre-payment circuit-breaker ("pause before you pay")
//           → family alert loop: protector is alerted (mock), can
//             acknowledge "I called them" / "payment paused"
//
// Privacy: the mock alert never contains the message text — only verdict,
// pattern categories and time. Real deployment needs protector opt-in,
// utility/service templates, and DPDP consent (see README).
import { randomUUID } from 'node:crypto';
import { analyzeTranscript } from './detector.mjs';
import { redactSensitive } from './privacy.mjs';

export const ALERT_THRESHOLD = 50;

/** Decide whether a protector alert should fire. Consent is mandatory. */
export function decideFamilyAlert(analysis, { consentToAlert = false, threshold = ALERT_THRESHOLD } = {}) {
  if (!consentToAlert) {
    return { shouldAlert: false, status: 'not_sent_no_consent',
      reason: 'Protector alert needs the protected person\u2019s consent first. No alert sent.' };
  }
  const secrecyPayment = analysis.categories.includes('secrecy_isolation')
    && (analysis.categories.includes('payment_redirection')
      || analysis.categories.includes('credential_request')
      || analysis.categories.includes('family_emergency'));
  if (analysis.score >= threshold || secrecyPayment) {
    return { shouldAlert: true, status: 'mock_sent',
      reason: secrecyPayment && analysis.score < threshold
        ? 'Secrecy tell + money/credential request: alerting protector even below the score threshold.'
        : `Score ${analysis.score}/100 is at/above the alert threshold (${threshold}).` };
  }
  return { shouldAlert: false, status: 'not_sent_below_threshold',
    reason: `Score ${analysis.score}/100 is below the alert threshold (${threshold}); no protector alert. Risk patterns not detected is not a guarantee — pause before you pay.` };
}

/** The exact (mock) message a protector would receive. No message text. */
export function buildProtectorAlert({ analysis, protectedLabel = 'your family member', protectorLabel = 'Protector', at = new Date() }) {
  const patterns = analysis.categories.length
    ? analysis.categories.join(', ') : 'none';
  return {
    id: randomUUID(),
    channel: 'mock_whatsapp',
    to: redactSensitive(protectorLabel),
    at: at.toISOString(),
    text: redactSensitive(
      `RakshaVaani alert: ${protectedLabel} just checked a forwarded message. `
      + `Verdict: ${analysis.verdictLabel} (${analysis.score}/100, ${analysis.level}). `
      + `Patterns: ${patterns}. Please call them now and ask them to pause before paying `
      + `or sharing any OTP/PIN. If money already left, call 1930 immediately.`),
    actions: [
      { id: 'called_them', label: 'I called them' },
      { id: 'payment_paused', label: 'Payment paused' },
      { id: 'false_alarm', label: 'False alarm — known person' },
    ],
    containsMessageText: false,
  };
}

/**
 * Simulate one WhatsApp-forward / voice-note / share-to-check check.
 * @param {{text:string, source?:'whatsapp_forward'|'voice_note_transcript'|'share_to_check'|'paste',
 *   protectedLabel?:string, protectorLabel?:string, consentToAlert?:boolean,
 *   moneySent?:boolean, otpShared?:boolean, codeWordStatus?:string}} input
 */
export function simulateForwardCheck(input = {}) {
  const source = ['whatsapp_forward', 'voice_note_transcript', 'share_to_check', 'paste']
    .includes(input.source) ? input.source : 'whatsapp_forward';
  const analysis = analyzeTranscript(String(input.text ?? ''), {
    moneySent: Boolean(input.moneySent),
    otpShared: Boolean(input.otpShared),
    codeWordStatus: input.codeWordStatus,
  });
  const decision = decideFamilyAlert(analysis, { consentToAlert: Boolean(input.consentToAlert) });
  const alert = decision.shouldAlert
    ? buildProtectorAlert({ analysis, protectedLabel: input.protectedLabel, protectorLabel: input.protectorLabel })
    : null;

  return {
    mock: true,
    disclaimer: 'Mock only: no real WhatsApp message was read or sent. In the product, the user forwards the message voluntarily; RakshaVaani never reads WhatsApp chats or intercepts calls.',
    source,
    flow: [
      { step: 1, id: 'forward_received', label: source === 'voice_note_transcript'
          ? 'Voice note forwarded / described by the user' : 'Message forwarded / shared to check by the user' },
      { step: 2, id: 'verdict', label: `Verdict: ${analysis.verdictLabel} (${analysis.score}/100)` },
      { step: 3, id: 'circuit_breaker', label: 'Pre-payment circuit-breaker: pause before you pay, check with family first' },
      { step: 4, id: 'family_alert', label: decision.shouldAlert
          ? 'Family alert loop: protector alerted (mock) — they call the protected person'
          : `Family alert loop: no alert (${decision.status})` },
      { step: 5, id: 'recovery', label: 'If money/OTP already went: freeze → 1930 → cybercrime.gov.in' },
    ],
    verdict: analysis.verdict,
    verdictLabel: analysis.verdictLabel,
    score: analysis.score,
    level: analysis.level,
    categories: analysis.categories,
    secrecyTell: analysis.secrecyTell,
    circuitBreaker: {
      pauseBeforePay: analysis.score >= 25 || analysis.secrecyTell,
      message: analysis.secrecyTell
        ? 'They said "don\u2019t tell anyone" — that secrecy is the tell. Tell family first, pause before you pay.'
        : 'Pause before you pay. Check with family first; verify on the official/known number.',
    },
    familyAlert: { ...decision, alert },
    analysis,
  };
}
