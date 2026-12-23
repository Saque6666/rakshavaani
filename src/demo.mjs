// CLI demo: simulate WhatsApp forwards / voice notes being checked before
// payment, the family alert loop (mock), and the on-device code-word check.
// No call interception, no reading WhatsApp chats. Run: npm run demo
import { SAMPLES } from './detector.mjs';
import { simulateForwardCheck } from './forward-check.mjs';
import { checkCodeWord } from './codeword.mjs';

for (const sample of SAMPLES) {
  const r = simulateForwardCheck({
    text: sample.text,
    source: sample.id === 'family-emergency' || sample.id === 'ta-codemix'
      ? 'voice_note_transcript' : 'whatsapp_forward',
    protectedLabel: 'Amma',
    protectorLabel: 'Son (protector)',
    consentToAlert: true,
  });
  console.log(`\n=== ${sample.title} ===`);
  for (const f of r.flow) console.log(`  ${f.step}. ${f.label}`);
  console.log(`  → ${r.analysis.summary}`);
  for (const e of r.analysis.evidence) {
    if (!e.suppressed) console.log(`    • [${e.category}/${e.lang}] "${e.text}" (+${e.weight}) — ${e.why}`);
  }
  console.log(`  → Circuit-breaker: ${r.circuitBreaker.message}`);
  console.log(r.familyAlert.alert
    ? `  → Mock protector alert: ${r.familyAlert.alert.text}`
    : `  → No protector alert: ${r.familyAlert.reason}`);
}

console.log('\n=== Family code-word check (on-device only; word never transmitted) ===');
console.log('  correct:', checkCodeWord('mango tree', 'Amma, code word is mango tree').status);
console.log('  wrong:  ', checkCodeWord('mango tree', 'Amma, marandhuten, panam anupunga').status);
const boosted = simulateForwardCheck({
  text: SAMPLES.find((s) => s.id === 'family-emergency').text,
  source: 'voice_note_transcript', consentToAlert: true,
  protectedLabel: 'Amma', protectorLabel: 'Son (protector)',
  codeWordStatus: 'mismatch', // status only — computed on-device
});
console.log(`  family-emergency + code-word mismatch (status only) → score=${boosted.score} verdict=${boosted.verdict}`);
