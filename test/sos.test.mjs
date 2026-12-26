// Offline / low-signal SOS — Round 3 improvement 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyAccuracy, accuracyLabel, validLocation, makeSos, enqueueSos, flushSosQueue, SosLog } from '../src/sos.mjs';

test('classifyAccuracy: bands at the documented thresholds', () => {
  assert.equal(classifyAccuracy(10), 'high');
  assert.equal(classifyAccuracy(50), 'high');
  assert.equal(classifyAccuracy(51), 'medium');
  assert.equal(classifyAccuracy(150), 'medium');
  assert.equal(classifyAccuracy(151), 'low');
  assert.equal(classifyAccuracy(900), 'low');
  assert.equal(classifyAccuracy(null), 'unknown');
  assert.equal(classifyAccuracy(undefined), 'unknown');
  assert.equal(classifyAccuracy(-5), 'unknown');
  assert.equal(classifyAccuracy(NaN), 'unknown');
  assert.equal(accuracyLabel('high'), 'High accuracy');
  assert.equal(accuracyLabel('bogus'), 'Location unknown');
});

test('validLocation: rejects missing/out-of-range coordinates and accuracy', () => {
  assert.match(validLocation(null), /location is required/);
  assert.match(validLocation({ latitude: 200, longitude: 79.1 }), /latitude/);
  assert.match(validLocation({ latitude: 12.5, longitude: 200 }), /longitude/);
  assert.match(validLocation({ latitude: 12.5, longitude: 79.1, accuracy: -1 }), /accuracy/);
  assert.match(validLocation({ latitude: 12.5, longitude: 79.1, accuracy: 100001 }), /accuracy/);
  assert.equal(validLocation({ latitude: 12.5, longitude: 79.1 }), null);
});

test('makeSos: metadata only, accuracy band attached, never stores message text', () => {
  const good = makeSos({ location: { latitude: 12.5, longitude: 79.1, accuracy: 40, fixAt: '2026-12-26T10:00:00.000Z' } });
  assert.equal(good.location.accuracyBand, 'high');
  assert.equal(good.status, 'queued');
  assert.equal(good.attempts, 0);
  assert.equal(good.messageText, undefined);
  assert.throws(() => makeSos({}), /location is required/);
  assert.throws(() => makeSos({ location: { latitude: 200, longitude: 79.1 } }), /latitude/);
});

test('enqueueSos + flushSosQueue: failures stay queued with attempts; success drains', async () => {
  const queue = [];
  enqueueSos(queue, makeSos({ location: { latitude: 12.5, longitude: 79.1, accuracy: 40 } }));
  enqueueSos(queue, makeSos({ location: { latitude: 12.6, longitude: 79.2, accuracy: 400 } }));
  assert.equal(queue.length, 2);
  // Dedupes by id.
  enqueueSos(queue, queue[0]);
  assert.equal(queue.length, 2);

  const sent = [];
  let remaining = await flushSosQueue(queue, async () => false);
  assert.equal(remaining.length, 2);
  assert.equal(remaining[0].attempts, 1);
  assert.equal(remaining[0].status, 'queued');

  remaining = await flushSosQueue(remaining, async (record) => { sent.push(record); return true; });
  assert.equal(remaining.length, 0);
  assert.equal(sent[0].location.accuracyBand, 'high');
  assert.equal(sent[1].location.accuracyBand, 'low');
  assert.equal(sent[0].status, 'sent');
});

test('SosLog: append/list round-trip, metadata only', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-sos-'));
  const log = new SosLog(join(dir, 'sos.jsonl'));
  const sos = makeSos({ location: { latitude: 12.5, longitude: 79.1, accuracy: 40 } });
  await log.append(sos);
  const list = await log.list(10);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, sos.id);
  assert.equal(list[0].location.latitude, 12.5);
  const raw = await readFile(join(dir, 'sos.jsonl'), 'utf8');
  assert.doesNotMatch(raw, /OTP|messageText/);
  void writeFile;
});
