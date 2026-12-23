// Privacy helpers (P0, VALIDATION-REPORT §5).
// Anything that is ever stored or shown to a protector goes through
// redactSensitive() first. History stores no message text at all (see
// history.mjs); this is defence-in-depth for alert mocks and logs.

/**
 * Redact OTPs, phone numbers, account/card numbers, UPI ids and emails.
 * Order matters: long digit runs (account/card) before phone, phone
 * before short OTP codes, so a 16-digit card is never half-redacted.
 */
export function redactSensitive(value = '') {
  let s = String(value ?? '');
  // Email + UPI-style ids (name@bank / name@okhdfcbank)
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g, '[redacted-id]');
  // Indian mobile: optional +91 / 91 / 0 prefix, 10 digits starting 6–9.
  // Digit lookarounds stop this eating the first 10 digits of a card number.
  s = s.replace(/(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[redacted-phone]');
  // Account / card numbers: 9–19 digits, optionally grouped by space/dash
  s = s.replace(/(?<!\d)(?:\d[ -]?){8,18}\d(?!\d)/g, '[redacted-account]');
  // OTP / verification codes: 4–8 digits near an OTP/code keyword…
  s = s.replace(/\b(otp|one[- ]time password|verification code|code|pin|cvv)\b(\D{0,12})\d{4,8}\b/gi,
    '$1$2[redacted-otp]');
  // …and any remaining standalone 6-digit code (typical OTP length).
  // Amounts like 500000 are also caught — acceptable: redaction errs safe
  // for storage/alerts; the user still sees their own original on-device.
  s = s.replace(/\b\d{6}\b/g, '[redacted-otp]');
  return s;
}

/** True if the text appears to contain an OTP/phone/account secret. */
export function containsSensitive(value = '') {
  return redactSensitive(value) !== String(value ?? '');
}
