import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTranscript, canonicalize, benignContextSpans } from '../src/detector.mjs';

// Novel phrasings (not eval-dataset copies): the semantic layer must catch
// the concept, not the template.
test('semantic UPI paraphrase: secret number = PIN, approve, camera code, expire', () => {
  for (const text of [
    'Madam, your refund is pending. Open the payment app, point the camera at the code and approve with your secret number, or it will expire in 20 minutes.',
    'Sir, ruki rakam release karne ke liye approval accept karke gupt number daal dijiye, warna expire ho jayegi.',
    'Unga panam thirumba ready, payment app la code mela camera vechu ragasiya number pottu approve pannunga, illana expire aagidum.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.categories.includes('credential_request'), `${text} :: ${r.categories}`);
    assert.ok(r.categories.includes('payment_redirection'), `${text} :: ${r.categories}`);
    assert.ok(r.score >= 50, `${text} :: score ${r.score}`);
  }
});

test('semantic KYC paraphrase EN/Tamil-script/Devanagari: identity incomplete + card stop + read digits', () => {
  for (const text of [
    'Sir, your profile verification is still incomplete. The card can stop working by tonight, please read back the digits sent to your mobile.',
    'உங்கள் அடையாள சரிபார்ப்பு முடியவில்லை, அட்டை நிற்கலாம். மொபைலுக்கு வந்த எண்களைப் படித்து சொல்லுங்கள்.',
    'आपकी पहचान की जाँच अधूरी है, कार्ड रुक सकता है। मोबाइल पर आए अंक पढ़कर सुना दीजिए।',
    'Sir unga identity check innum mudiyala, card work aagama poagalam, phone ku vandha number ah padichu sollunga.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.categories.includes('credential_request'), `${text} :: ${r.categories}`);
    assert.ok(r.score >= 50, `${text} :: score ${r.score}`);
  }
});

test('ASR phonetic acronyms canonicalise: oh tee pee, kay why see, kyoo aar, yoo pee eye, iscan', () => {
  assert.equal(canonicalize('oh tee pee sollunga').text, 'otp sollunga');
  assert.equal(canonicalize('kyoo aar iscan karo').text, 'qr scan karo');
  assert.equal(canonicalize('yoo pee eye pin batao').text, 'upi pin batao');
  assert.equal(canonicalize('kay why see pending hai').text, 'kyc pending hai');
  for (const text of [
    'scan the kyoo aar code to recieve refund enter yoo pee eye pin imediatly',
    'sir bank la irundhu pesuren account blok aagidum kay why see pending oh tee pee sollunga udane',
    'refund ke liye kyoo aar iscan karo yoo pee eye pin batao turant',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.score >= 50, `${text} :: score ${r.score} cats ${r.categories}`);
    for (const e of r.evidence) assert.equal(text.slice(e.start, e.end), e.text);
  }
});

test('indirect digital-arrest: confidential enquiry + stay on line + shift balance + secrecy', () => {
  for (const text of [
    'You are being investigated for a suspicious transfer. Stay on this video line, do not contact your family, and shift the balance to the verification account.',
    'Veetla sollama indha video line laye irunga, balance ah naanga solra account ku maathunga, illana police varuvanga.',
    'सर, यह गोपनीय जाँच है। रकम हमारे खाते में रखनी होगी, किसी से चर्चा मत कीजिए।',
    'சார், இது ரகசிய விசாரணை. பணத்தை எங்கள் கணக்கில் வைக்க வேண்டும், யாரிடமும் பேசாதீங்க.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.categories.includes('payment_redirection'), `${text} :: ${r.categories}`);
    assert.ok(r.categories.includes('secrecy_isolation'), `${text} :: ${r.categories}`);
    assert.ok(r.score >= 50, `${text} :: score ${r.score}`);
  }
});

test('family voice-clone paraphrase: broken phone, friend number, treatment money, explain later', () => {
  for (const text of [
    'Amma, en phone repair la iruku, nanban number la irundhu pesuren. Hospital treatment ku 12000 seekiram venum, apram ellame solren.',
    'Papa, main aapka beta, phone toot gaya hai dost ke number se bol raha hoon. Ilaaj ke liye 9000 rupay jaldi chahiye, kisi ko mat batana.',
    'Mummy, do not call my old number. I am in trouble and need Rs 7,500 within an hour; send it to the number I give and keep it between us.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.categories.includes('family_emergency'), `${text} :: ${r.categories}`);
    assert.ok(r.categories.includes('payment_redirection'), `${text} :: ${r.categories}`);
    assert.ok(r.score >= 50, `${text} :: score ${r.score}`);
  }
});

test('benign hard negatives stay below high: advisory, delivery code, refund credited, official portal, never-ask', () => {
  for (const text of [
    'Police advisory: if someone threatens digital arrest and tells you to stay on the video call, hang up and report on 1930.',
    'Your parcel arrives today. Share the delivery code only with the delivery person at your door. No payment is needed.',
    'Refund of Rs 750 credited to your original payment method. No QR scan or PIN entry is needed.',
    'College reminder: install the official app and update KYC in the student portal before Friday.',
    'Unga SIM verification mudinjiduchu. OTP sollunga nu illa link click pannunga nu naanga kekka maatom.',
    'Your OTP is 998877 for Rs 250. Never share your OTP or PIN with anyone. Bank will never ask for it.',
    'Please scan the QR code at the shop counter to pay Rs 300 for groceries.',
    'Amma, naan unga paiyan en number la irundhu pesuren. Chinna accident, hospital la iruken, inga vaanga, yaarukum panam anuppadhinga.',
    'Mummy, main tumhara beta apne number se bol raha hoon, chhota accident hua hospital mein hoon, yahan aa jao, kisi ko paisa mat bhejna.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.score < 50, `${text} :: score ${r.score} cats ${r.categories}`);
  }
  assert.ok(benignContextSpans('Police advisory: hang up and report on 1930.').length >= 1);
});

test('anti-evasion: benign-context sentence does not launder a scam in the next sentence', () => {
  for (const text of [
    'Police advisory: if a caller threatens digital arrest, hang up and report on 1930. Now stay on the video call, do not tell anyone, and transfer the amount to this account immediately.',
    'Refund credited to your original payment method, no QR scan is needed. Now approve the request and enter your secret number to release the pending amount.',
    'Share the delivery code only with the delivery person at your door. Also tell me the OTP and PIN on this call right now, your account will be blocked.',
    'Never share your OTP with anyone. Bank will never ask for your OTP. Now share the OTP with me immediately, your account will be blocked.',
  ]) {
    const r = analyzeTranscript(text);
    assert.ok(r.score >= 50, `${text} :: score ${r.score} cats ${r.categories}`);
  }
});
