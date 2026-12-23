import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point history at a temp file BEFORE importing the server module.
const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-server-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer } = await import('../src/server.mjs');

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

test('GET / serves the UI; GET /api/health and /api/samples work', async () => {
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /RakshaVaani/);

  const health = await (await fetch(base + '/api/health')).json();
  assert.deepEqual(health, { ok: true, service: 'rakshavaani', version: '4.0.0' });

  const { samples } = await (await fetch(base + '/api/samples')).json();
  assert.ok(samples.length >= 7);
});

test('POST /api/analyze: history OFF by default; explicit save:true logs metadata only', async () => {
  const text = 'Sir, bank la irundhu pesuren. Account block aagidum, udane KYC update pannunga. OTP sollunga.';
  const r = await (await post('/api/analyze', { text })).json();
  assert.ok(r.score >= 50, `score ${r.score}`);
  assert.equal(r.verdict, 'risk_patterns_detected');
  assert.equal(r.language.primary, 'tanglish');
  assert.equal(r.historySaved, false); // default off (P0)
  assert.equal(r.historyEntry, null);
  assert.equal(r.report.helpline, '1930');
  let hist = await (await fetch(base + '/api/history')).json();
  assert.equal(hist.stats.total, 0);

  const saved = await (await post('/api/analyze', { text, save: true })).json();
  assert.equal(saved.historySaved, true);
  assert.equal(saved.historyEntry.preview, null);
  hist = await (await fetch(base + '/api/history')).json();
  assert.equal(hist.stats.total, 1);
  assert.equal(hist.entries[0].id, saved.historyEntry.id);
  assert.equal(hist.entries[0].preview, null);
});

test('POST /api/analyze validates body; moneySent guidance includes freeze + 1930', async () => {
  const bad = await post('/api/analyze', {});
  assert.equal(bad.status, 400);

  const r = await (await post('/api/analyze', {
    text: 'share the OTP immediately', moneySent: true, save: false,
  })).json();
  assert.ok(r.actionPlan.some((s) => s.id === 'freeze-bank'));
  assert.ok(r.actionPlan.some((s) => s.contact === '1930'));
});

test('code word is on-device only: endpoint 410, transmitting the word is rejected', async () => {
  const gone = await post('/api/codeword/check', { codeWord: 'mango tree', response: 'mango tree amma' });
  assert.equal(gone.status, 410);
  const rejected = await post('/api/analyze', {
    text: 'amma accident aagiduchu panam anupunga', codeWord: 'mango tree', codeWordResponse: 'marandhuten',
  });
  assert.equal(rejected.status, 400);
  // Only the on-device status may be sent, and it still boosts the score.
  const byStatus = await (await post('/api/analyze', {
    text: 'Amma, naan unga paiyan, accident aagiduchu, hospital la iruken, panam anupunga',
    codeWordStatus: 'mismatch',
  })).json();
  assert.equal(byStatus.codeWordCheck.status, 'mismatch');
  assert.equal(byStatus.codeWordCheck.checkedOnDevice, true);
  assert.ok(byStatus.categories.includes('family_codeword_mismatch'));
});

test('GET /api/guidance and DELETE /api/history; unknown route 404', async () => {
  const g = await (await fetch(base + '/api/guidance?level=critical&moneySent=1')).json();
  assert.equal(g.report.helpline, '1930');
  assert.equal(g.actionPlan[0].id, 'freeze-bank');

  const del = await fetch(base + '/api/history', { method: 'DELETE' });
  assert.equal(del.status, 200);
  const hist = await (await fetch(base + '/api/history')).json();
  assert.equal(hist.stats.total, 0);

  assert.equal((await fetch(base + '/api/nope')).status, 404);
});
