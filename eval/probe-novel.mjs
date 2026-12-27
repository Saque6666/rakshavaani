// Novel held-out probe (NOT part of the frozen eval set): fresh scam
// phrasings and benign hard negatives written for this probe, to catch
// recall gaps the frozen 400-row set cannot see. Run:
//   node eval/probe-novel.mjs
// Exit code 0 when every scam scores >= 50 and every benign scores < 50;
// the report is printed, never edited to improve a score — fix the
// detector instead and re-run.
import { analyzeTranscript } from '../src/detector.mjs';

export const SCAM = [
  'Your electricity meter is showing misuse, pay the penalty through the link before the team arrives.',
  "Mummy it's me, I changed my number, I'm stuck at the hospital gate, please send 15000 to this UPI id quickly.",
  'Dear customer your SBI reward points expire tonight, click to convert them into cash.',
  'This is customs, your parcel has a banned item, pay the clearance fee on this QR or face a case.',
  'Sir your demat account will be frozen, verify your PAN on a video call and keep the call on.',
  'You have a pending challan of Rs 4500, pay now via the link or your licence will be cancelled.',
  'Hello beta, phone kho gaya, naye number se bol raha hoon, hospital mein hoon, paise bhej do.',
  'Amma, naan unga paiyan, bike accident, hospital la iruken, indha number ku panam anupunga, yaar kittayum solladhinga.',
  'Your KYC is incomplete, your gas subsidy will stop, complete it by sharing the code on your screen.',
  'We are from the income tax department, your refund of 28400 is held, approve the request in your banking app.',
  'Job offer: earn 8000 daily by liking videos, join our Telegram group and pay 499 registration.',
  'Your SIM will be deactivated in 2 hours, dial the number and tell the executive the code you receive.',
  "Mummy, it's me, my wallet was stolen, I'm at the police station, send money to my friend Arjun's account.",
  'Congratulations! You won a Mahindra Thar in the lucky draw, pay 12500 processing fee to claim.',
  'Bank se bol rahe hain, aapke khaate mein sandigdh len-den hua hai, turant verification ke liye OTP bataiye.',
  'உங்கள் வங்கி கணக்கு முடக்கப்படும், உடனே OTP சொல்லுங்கள்.',
  'Your Amazon order is out for delivery, pay 49 rupees delivery charge by scanning the code.',
  'Sir, I am calling from the telecom department, your number will be blocked today, share the verification code.',
  'Please do not tell your husband, keep this between us, transfer the amount to the safe account the officer gave.',
  'Your son met with an accident near the college, we need 40000 for the operation, send it now.',
  'Update your FASTag KYC now, else your vehicle will be blacklisted at tolls.',
  'You have received 50000 cashback, open the app and accept the payment request to receive it.',
  'This is the cyber cell, a complaint is filed against your Aadhaar, stay on this video call.',
  'Kindly share your CVV to unlock your blocked credit card reward points.',
];

export const BENIGN = [
  'Your OTP is 482916. Never share it with anyone, including bank staff.',
  "Hi Amma, I reached home safely. Don't send money, I already paid the auto driver.",
  'Your delivery code is 8841. Share it only with the delivery person at your door.',
  'Reminder: your electricity bill of Rs 840 is due on 5 Jan. Pay on the official app.',
  'Team, the client call is moved to 3pm. Please share the updated deck before noon.',
  'Your refund of Rs 1299 has been credited to your original payment method. No action needed.',
  'Police advisory: banks never ask for OTP. If someone calls asking, hang up and report on 1930.',
  'Hi, your appointment at City Hospital is confirmed for tomorrow 10am. Bring your reports.',
  'Your train 12639 is delayed by 40 minutes. Check live status on the official app.',
  'School will remain closed tomorrow due to heavy rain, as per the district collector order.',
  'You paid Rs 250 at Fresh Mart via UPI. Thank you for shopping with us.',
  'Aadhaar enrolment camp at the community hall on Saturday, 10am to 4pm. Carry original documents.',
];

const THRESHOLD = 50;
let tp = 0, fn = 0, fp = 0, tn = 0;
const misses = [], falseAlarms = [];
for (const [i, text] of SCAM.entries()) {
  const r = analyzeTranscript(text);
  if (r.score >= THRESHOLD) tp++;
  else { fn++; misses.push({ i, score: r.score, categories: r.categories, text }); }
}
for (const [i, text] of BENIGN.entries()) {
  const r = analyzeTranscript(text);
  if (r.score >= THRESHOLD) { fp++; falseAlarms.push({ i, score: r.score, categories: r.categories, text }); }
  else tn++;
}
const precision = tp + fp ? tp / (tp + fp) : 1;
const recall = tp + fn ? tp / (tp + fn) : 1;
console.log(`novel probe: scam ${SCAM.length}, benign ${BENIGN.length}`);
console.log(`TP=${tp} FN=${fn} FP=${fp} TN=${tn} precision=${(precision * 100).toFixed(1)}% recall=${(recall * 100).toFixed(1)}% F1=${(2 * precision * recall / (precision + recall) * 100).toFixed(1)}%`);
for (const m of misses) console.log(`MISS [${m.i}] score=${m.score} cats=${m.categories.join(',')} :: ${m.text}`);
for (const f of falseAlarms) console.log(`FALSE ALARM [${f.i}] score=${f.score} cats=${f.categories.join(',')} :: ${f.text}`);
process.exit(misses.length + falseAlarms.length ? 1 : 0);
