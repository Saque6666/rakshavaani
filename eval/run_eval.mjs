// RakshaVaani eval runner: scores the frozen dataset with the current
// detector (../src/detector.mjs, owned by Team A — imported, never edited)
// and reports precision / recall / false-positive rate at a threshold.
//
// Usage:
//   node eval/run_eval.mjs                 # threshold 50 (detector alert level)
//   node eval/run_eval.mjs --threshold 25  # any 0..100
//   node eval/run_eval.mjs --json          # print results JSON to stdout only
// Writes eval/results.json and eval/REPORT.md (unless --json).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeTranscript } from '../src/detector.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const tIdx = args.indexOf('--threshold');
const THRESHOLD = tIdx >= 0 ? Number(args[tIdx + 1]) : 50;
if (!Number.isFinite(THRESHOLD) || THRESHOLD < 0 || THRESHOLD > 100) {
  console.error('usage: node eval/run_eval.mjs [--threshold 0..100] [--json]');
  process.exit(2);
}

const raw = readFileSync(join(HERE, 'dataset.jsonl'), 'utf8');
const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
const sha256 = createHash('sha256').update(raw).digest('hex');
if (sha256 !== manifest.sha256) {
  console.error(`FROZEN DATASET HASH MISMATCH: dataset ${sha256} != manifest ${manifest.sha256}. ` +
    'The eval set was edited after freezing; restore it or bump the dataset version.');
  process.exit(3);
}
const rows = raw.trim().split('\n').map((l) => JSON.parse(l));

const scored = rows.map((r) => {
  const res = analyzeTranscript(r.text);
  return { ...r, score: res.score, level: res.level, categories: res.categories };
});

const round = (x) => (x === null ? null : Math.round(x * 10000) / 10000);
function metricsAt(threshold, subset = scored) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const r of subset) {
    const pred = r.score >= threshold;
    if (r.label === 'scam' && pred) tp++;
    else if (r.label === 'scam') fn++;
    else if (pred) fp++;
    else tn++;
  }
  return {
    threshold, tp, fp, tn, fn, n: subset.length,
    precision: tp + fp ? round(tp / (tp + fp)) : null,
    recall: tp + fn ? round(tp / (tp + fn)) : null,
    false_positive_rate: fp + tn ? round(fp / (fp + tn)) : null,
    specificity: fp + tn ? round(tn / (fp + tn)) : null,
    accuracy: round((tp + tn) / subset.length),
    f1: tp ? round((2 * tp) / (2 * tp + fp + fn)) : null,
  };
}
function breakdown(key, filter = () => true) {
  const groups = {};
  for (const r of scored.filter(filter)) (groups[r[key]] ??= []).push(r);
  return Object.fromEntries(Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, g]) => [k, metricsAt(THRESHOLD, g)]));
}
function scoreStats(subset) {
  const s = subset.map((r) => r.score).sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {
    n: s.length, min: s[0], p25: q(0.25), median: q(0.5), p75: q(0.75), max: s.at(-1),
    mean: round(s.reduce((a, b) => a + b, 0) / s.length),
  };
}

const headline = metricsAt(THRESHOLD);
const sweep = [10, 25, 40, 50, 60, 75, 90].map((t) => metricsAt(t));
const falsePositives = scored.filter((r) => r.label === 'benign' && r.score >= THRESHOLD)
  .map(({ id, category, language, score, categories, text }) => ({ id, category, language, score, categories, text }));
const falseNegatives = scored.filter((r) => r.label === 'scam' && r.score < THRESHOLD)
  .map(({ id, script, language, variant, score, categories, text }) => ({ id, script, language, variant, score, categories, text }));

const results = {
  dataset: { version: manifest.version, total: rows.length, sha256, manifest_sha256: manifest.sha256, hash_matches_manifest: sha256 === manifest.sha256 },
  detector: 'src/detector.mjs analyzeTranscript()',
  threshold: THRESHOLD,
  headline,
  threshold_sweep: sweep,
  score_distribution: {
    scam: scoreStats(scored.filter((r) => r.label === 'scam')),
    benign: scoreStats(scored.filter((r) => r.label === 'benign')),
  },
  recall_by_script: breakdown('script', (r) => r.label === 'scam'),
  recall_by_variant: breakdown('variant', (r) => r.label === 'scam'),
  by_language: breakdown('language'),
  false_positive_rate_by_benign_category: breakdown('category', (r) => r.label === 'benign'),
  false_positives: falsePositives,
  false_negatives: falseNegatives,
};

if (args.includes('--json')) {
  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
}

const pct = (x) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const table = (head, body) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...body].join('\n');
const mRow = (name, m) => `| ${name} | ${m.n} | ${m.tp} | ${m.fp} | ${m.tn} | ${m.fn} | ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.false_positive_rate)} | ${pct(m.f1)} |`;
const MH = ['slice', 'n', 'TP', 'FP', 'TN', 'FN', 'precision', 'recall', 'FP rate', 'F1'];

const report = `# RakshaVaani eval report (generated by run_eval.mjs — do not hand-edit)

Dataset: frozen synthetic v1, ${rows.length} rows (200 scam + 200 benign hard negatives),
SHA-256 \`${sha256}\` (matches manifest: ${results.dataset.hash_matches_manifest}).
Detector: \`src/detector.mjs\` \`analyzeTranscript()\`, predicted scam iff score >= ${THRESHOLD}
(the detector's own high/alert level is 50).

## Headline @ threshold ${THRESHOLD}

${table(MH, [mRow('all', headline)])}

Accuracy ${pct(headline.accuracy)}, specificity ${pct(headline.specificity)}.
Score distribution — scam: min ${results.score_distribution.scam.min}, median ${results.score_distribution.scam.median}, mean ${results.score_distribution.scam.mean}, max ${results.score_distribution.scam.max};
benign: min ${results.score_distribution.benign.min}, median ${results.score_distribution.benign.median}, mean ${results.score_distribution.benign.mean}, max ${results.score_distribution.benign.max}.

## Threshold sweep

${table(['threshold', 'TP', 'FP', 'TN', 'FN', 'precision', 'recall', 'FP rate', 'F1'],
  sweep.map((m) => `| ${m.threshold} | ${m.tp} | ${m.fp} | ${m.tn} | ${m.fn} | ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.false_positive_rate)} | ${pct(m.f1)} |`))}

## Recall by scam script

${table(MH, Object.entries(results.recall_by_script).map(([k, m]) => mRow(k, m)))}

## Recall by scam variant (paraphrase / ASR-garbled / indirect are the hard slices)

${table(MH, Object.entries(results.recall_by_variant).map(([k, m]) => mRow(k, m)))}

## By language (both labels)

${table(MH, Object.entries(results.by_language).map(([k, m]) => mRow(k, m)))}

## False positives by benign category

${table(MH, Object.entries(results.false_positive_rate_by_benign_category).map(([k, m]) => mRow(k, m)))}

## False positives (${falsePositives.length}) @ ${THRESHOLD}

${falsePositives.length ? falsePositives.map((r) => `- \`${r.id}\` score ${r.score} [${r.categories.join(', ')}] — ${r.text}`).join('\n') : 'None.'}

## False negatives (${falseNegatives.length}) @ ${THRESHOLD}

${falseNegatives.length ? falseNegatives.map((r) => `- \`${r.id}\` score ${r.score} [${r.categories.join(', ') || 'no categories'}] — ${r.text}`).join('\n') : 'None.'}
`;

writeFileSync(join(HERE, 'results.json'), JSON.stringify(results, null, 2) + '\n');
writeFileSync(join(HERE, 'REPORT.md'), report);
console.log(`threshold=${THRESHOLD} TP=${headline.tp} FP=${headline.fp} TN=${headline.tn} FN=${headline.fn} ` +
  `precision=${pct(headline.precision)} recall=${pct(headline.recall)} FP-rate=${pct(headline.false_positive_rate)} ` +
  `accuracy=${pct(headline.accuracy)} F1=${pct(headline.f1)}`);
console.log('wrote eval/results.json and eval/REPORT.md');
