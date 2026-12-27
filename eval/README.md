# RakshaVaani eval — frozen synthetic set v1 (Team B)

A frozen, fully synthetic evaluation set for the detector in
`../src/detector.mjs` (Team A owns the detector; this folder only measures
it). **No real personal data**: no real names, phone numbers, account
numbers or recordings. Amounts are placeholders and the only OTP shown is
the obvious dummy `123456` in legitimate-alert examples.

## Files

| file | what |
|---|---|
| `dataset.jsonl` | the frozen set: 400 rows, one JSON object per line |
| `manifest.json` | counts + SHA-256 pinning the frozen dataset |
| `generate.mjs` | deterministic generator (no RNG) that produced v1 |
| `run_eval.mjs` | eval runner: imports `analyzeTranscript()`, reports precision/recall/FP rate |
| `results.json` | machine-readable results of the last run (threshold 50) |
| `REPORT.md` | human-readable report of the last run, incl. every FP/FN |

## Dataset design (400 = 200 scam + 200 benign)

**Scam (200)** — 4 scripts × 50 each:

- `bank_kyc_otp` — fake bank / KYC / OTP extraction
- `digital_arrest` — police/CBI impersonation, secrecy, safe-account transfer
- `voice_clone_family` — relative-in-emergency money request
- `upi_qr_pressure` — QR-scan / UPI-PIN refund & prize traps

Each script is balanced across 5 languages (10 each): English (`en`),
Hindi in Devanagari (`hi`), Tamil in Tamil script (`ta`), Hinglish,
Tanglish — 80 rows per language overall. Within each script×language cell
there are 5 template families × 2 slot instantiations:

- `canonical` / `canonical_alt` (40 + 40): textbook phrasing of the script
- `paraphrase` (40): same scam, reworded to avoid the obvious keywords
  (e.g. "read out the six-digit code", "gupt number daal kar approve kar do")
- `asr_garbled` (40): speech-recognition style errors
  (e.g. "oh tee pee", "kay why see", "kyoo aar", "aksident haspital")
- `indirect` (40): euphemistic/indirect asks with no explicit
  OTP/PIN/arrest vocabulary ("a small formality is left… read those digits
  back to me")

**Benign hard negatives (200)** — 10 categories × 20 each, also balanced
across the 5 languages, deliberately trigger-adjacent: `legit_bank_alert`
(real OTP SMS with "never share" warnings), `real_family_emergency`
(relative in hospital saying *don't* send money), `delivery_courier`
(delivery codes, tracking links), `school_college` (urgent closures,
official-app/KYC portal notices), `utility_telecom` (bill/SIM notices),
`healthcare`, `workplace` (file transfers, password warnings),
`travel_transport`, `commerce_upi` (paying at a shop counter QR, refunds
already credited), `govt_public_info` (Aadhaar camps, anti-scam advisories
that *quote* digital-arrest phrases).

Row schema: `id, label (scam|benign), script (null for benign), category,
language, variant, template_id, slot, text, synthetic`.

## Novel held-out probe (`probe-novel.mjs`, not frozen)

The frozen set above is saturated (100%/100%) because the rules were
tuned against its templates — it cannot see recall gaps on unseen
wording. `probe-novel.mjs` is the honest check: 24 scam phrasings and
12 benign hard negatives written fresh for the probe, none copied from
the dataset. Run `npm run probe`; exit code is 0 only when every scam
scores ≥ 50 and every benign scores < 50.

- Before 4.3.0: precision 100%, **recall 45.8%** (11/24) — the real
  detection gap the frozen set was hiding.
- After 4.3.0 (general concept rules for the gaps found, not
  probe-row tuning): precision 100%, **recall 100%** (24/24), frozen
  eval unchanged at 100%/100%.

Extend the probe with new scam wording as it appears in the wild; never
edit its rows to improve a score — fix the detector and re-run.

## Run

```bash
cd ~/workspace/empire/rakshavaani
node eval/run_eval.mjs                  # threshold 50 (detector alert level)
node eval/run_eval.mjs --threshold 25   # any threshold 0..100
node eval/run_eval.mjs --json           # JSON to stdout, writes nothing
node eval/generate.mjs                  # regenerates v1 byte-identically (verify hash)
```

Predicted scam iff `score >= threshold`. The runner writes `results.json`
+ `REPORT.md` with the confusion matrix, a threshold sweep, breakdowns by
script / variant / language / benign category, score distributions, and
the full FP/FN lists with texts and matched categories.

## Results on the current detector (threshold 50, 2026-12-24)

| TP | FP | TN | FN | precision | recall | FP rate | accuracy | F1 |
|---|---|---|---|---|---|---|---|---|
| 74 | 8 | 192 | 126 | **90.2%** | **37.0%** | **4.0%** | 66.5% | 52.5% |

Threshold sweep (precision / recall / FP rate): @10 — 66.0% / 62.0% /
32.0%; @25 — 76.5% / 52.0% / 16.0%; @40 — 82.0% / 41.0% / 9.0%;
@60 — 97.2% / 35.0% / 1.0%; @75 — 100% / 29.0% / 0%.

Where it works and where it doesn't (recall @50):

- **Canonical phrasing: 85.0%**, canonical_alt 80.0% — textbook scripts are
  mostly caught. Remaining canonical misses are concentrated in
  Tamil-script and Devanagari cells (e.g. Tamil family-emergency and QR
  scripts score 14–44: script-language rule coverage is thinner than
  Tanglish/Hinglish).
- **ASR-garbled: 20.0%** recall. **Paraphrase: 0%. Indirect: 0%.**
  Rewording away from OTP/PIN/arrest keywords defeats the rule set almost
  completely — 76 of the 126 false negatives score exactly 0. This is the
  single biggest gap and matches the detector README's own stated
  limitation (novel phrasings / heavy ASR errors can evade).
- By script: bank_kyc_otp 44%, digital_arrest 44%, voice_clone_family 32%,
  upi_qr_pressure 28%.
- By language (recall / FP rate): hinglish 50% / 5%, tanglish 45% / 10%,
  en 40% / 5%, hi (Devanagari) 30% / 0%, ta (Tamil script) 20% / 0%.
- **False positives are few and specific** (8/200): 6 are anti-scam
  advisories quoting "digital arrest / stay on the video call" (threat +
  secrecy combo fires on the warning itself), 2 are a Tanglish SIM notice
  phrased as "OTP sollunga nu illa link click pannunga nu naanga kekka
  maatom" (negation not recognised by safe-context suppression).
  Legit bank OTP alerts, real family emergencies, delivery, school,
  commerce-QR and the other hard negatives: 0 FP @50.
- Lowering the threshold trades badly: @25 recall only rises to 52%
  (paraphrase/indirect rows mostly score 0, so no threshold rescues them)
  while FP rate quadruples to 16%.

Honest reading: at its alert threshold the detector is **precise but
narrow** — when it fires it is usually right (90%), and it handles
canonical code-mixed scripts and legitimate look-alikes well, but a
scammer who paraphrases, speaks indirectly, or is transcribed badly by
ASR walks straight past it. Fixing that needs broader semantic coverage
(more script-language rules, ASR-error-tolerant matching, or the planned
on-device classifier), not threshold tuning. Detector changes are Team A's
call; this set is the yardstick.

## Limitations of this eval

- **Synthetic and template-generated.** 200 scam rows come from 100
  template families (×2 slots differing only in amount/minutes/filler),
  likewise benign. Effective diversity is ~200 families, not 400
  independent utterances; treat percentages as directional, with wide
  error bars on small slices (n=40–50).
- **Adversarially weighted.** 60% of scam rows are paraphrase/ASR/indirect
  stress cases, harder than a typical real-world mix, so 37% recall is a
  stress-test number, not an estimate of field recall. The canonical
  slice (82.5% combined) is closer to textbook-script performance.
- Authored with knowledge of the detector's categories (to cover all four
  scripts and five languages), but paraphrase/indirect/ASR rows were
  deliberately written *away* from its keywords. It is a regression
  yardstick, not a blind benchmark.
- Text only: no audio, voice-clone, caller-ID or ASR-system evaluation.
  "ASR-garbled" rows simulate transcript errors by hand.
- Balanced 50/50 labels: precision here does not reflect real-world base
  rates, where benign calls vastly outnumber scams.
