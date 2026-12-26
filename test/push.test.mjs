// Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) — Round 3 improvement 1.
// Zero-dependency: encryption is verified by decryptPushPayload (the module's
// own verifier) AND by checking the wire format a real push service expects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createPublicKey, randomBytes, verify } from 'node:crypto';
import {
  generateVapidKeys, vapidKeysFromEnv, makeVapidJwt,
  encryptPushPayload, decryptPushPayload, validSubscription, sendPush,
} from '../src/push.mjs';

const b64uDec = (s) => Buffer.from(s, 'base64url');

function makeReceiver() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const p256dh = Buffer.concat([Buffer.from([0x04]), b64uDec(pubJwk.x), b64uDec(pubJwk.y)]).toString('base64url');
  return { p256dh, auth: randomBytes(16).toString('base64url'), privateKey: privJwk.d };
}
function subscriptionOf(receiver) {
  return { endpoint: 'https://push.example.com/abc', keys: { p256dh: receiver.p256dh, auth: receiver.auth } };
}

test('generateVapidKeys: matching pair; public key is a valid P-256 point', () => {
  const keys = generateVapidKeys();
  assert.equal(keys.publicKey.length, 87); // 65 bytes base64url, no padding
  assert.ok(keys.privateKey.length > 40);
  const pub = Buffer.from(keys.publicKey, 'base64url');
  assert.equal(pub.length, 65);
  assert.equal(pub[0], 0x04); // uncompressed point
  assert.equal(vapidKeysFromEnv({
    RAKSHAVAANI_VAPID_PUBLIC_KEY: keys.publicKey,
    RAKSHAVAANI_VAPID_PRIVATE_KEY: keys.privateKey,
  }).publicKey, keys.publicKey);
});

test('vapidKeysFromEnv: reads env pair; rejects partial or malformed keys', () => {
  const keys = generateVapidKeys();
  const ok = vapidKeysFromEnv({ RAKSHAVAANI_VAPID_PUBLIC_KEY: keys.publicKey, RAKSHAVAANI_VAPID_PRIVATE_KEY: keys.privateKey });
  assert.deepEqual(ok, keys);
  assert.equal(vapidKeysFromEnv({}), null);
  assert.equal(vapidKeysFromEnv({ RAKSHAVAANI_VAPID_PUBLIC_KEY: keys.publicKey }), null);
  assert.equal(vapidKeysFromEnv({ RAKSHAVAANI_VAPID_PUBLIC_KEY: 'x', RAKSHAVAANI_VAPID_PRIVATE_KEY: keys.privateKey }), null);
});

test('makeVapidJwt: signature verifies with the public key; tampering fails', () => {
  const keys = generateVapidKeys();
  const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256',
    x: b64uDec(keys.publicKey).subarray(1, 33).toString('base64url'),
    y: b64uDec(keys.publicKey).subarray(33).toString('base64url') }, format: 'jwk' });
  const jwt = makeVapidJwt(keys, 'https://push.example.com/abc');
  const [h, p, sig] = jwt.split('.');
  assert.equal(JSON.parse(b64uDec(h).toString()).alg, 'ES256');
  const payload = JSON.parse(b64uDec(p).toString());
  assert.equal(payload.aud, 'https://push.example.com');
  assert.equal(payload.sub, 'https://rakshavaani.vercel.app/');
  assert.ok(Math.abs(payload.exp - (Math.floor(Date.now() / 1000) + 12 * 3600)) < 10, 'exp is ~12h from now');
  const data = Buffer.from(`${h}.${p}`);
  assert.equal(verify('sha256', data, { key: pub, dsaEncoding: 'ieee-p1363' }, b64uDec(sig)), true);
  // Tamper the payload: signature must fail.
  const tampered = b64uDec(p).toString('utf8').replace('rakshavaani', 'rakshavaanX');
  const p2 = Buffer.from(tampered).toString('base64url');
  assert.equal(verify('sha256', Buffer.from(`${h}.${p2}`), { key: pub, dsaEncoding: 'ieee-p1363' }, b64uDec(sig)), false);
});

test('encryptPushPayload + decryptPushPayload: round-trip recovers the message', () => {
  const receiver = makeReceiver();
  const message = JSON.stringify({ title: 'RakshaVaani alert', body: 'Verdict: Risk patterns detected (72/100).' });
  const body = encryptPushPayload(subscriptionOf(receiver), message);
  // Wire format: salt(16) || rs(4) || keyLen(1) || ephemeralPub(65) || ciphertext+tag.
  assert.equal(body.subarray(0, 16).length, 16);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(body[20], 65);
  assert.equal(decryptPushPayload(receiver, body), message);
  // A wrong receiver key must not decrypt.
  const other = makeReceiver();
  assert.throws(() => decryptPushPayload(other, body), /bad padding|decrypt|error/i);
});

test('encryptPushPayload: rejects bad subscription keys', () => {
  assert.throws(() => encryptPushPayload({ keys: { p256dh: 'x', auth: 'y' } }, 'hi'), /invalid subscription keys/i);
  const r = makeReceiver();
  assert.throws(() => encryptPushPayload({ keys: { p256dh: r.p256dh, auth: 'short' } }, 'hi'), /invalid subscription keys/i);
});

test('validSubscription: https endpoint + 65-byte p256dh + 16-byte auth', () => {
  const r = makeReceiver();
  assert.equal(validSubscription(subscriptionOf(r)), null);
  assert.match(validSubscription({ endpoint: 'http://x.test/', keys: { p256dh: r.p256dh, auth: r.auth } }), /https/);
  assert.match(validSubscription({ endpoint: 'https://x.test/', keys: { p256dh: 'x', auth: r.auth } }), /p256dh/);
  assert.match(validSubscription(null), /required/);
});

test('sendPush: 201 ok; 410 not ok; network error not ok; no vapid not ok; VAPID header present', async () => {
  const keys = generateVapidKeys();
  const sub = subscriptionOf(makeReceiver());
  const ok = await sendPush(sub, { title: 't' }, keys, async () => ({ status: 201 }));
  assert.equal(ok.ok, true);
  assert.equal(ok.status, 201);
  const gone = await sendPush(sub, { title: 't' }, keys, async () => ({ status: 410 }));
  assert.equal(gone.ok, false);
  assert.equal(gone.status, 410);
  const boom = await sendPush(sub, { title: 't' }, keys, async () => { throw new Error('dns fail'); });
  assert.equal(boom.ok, false);
  assert.match(boom.detail, /dns fail/);
  const none = await sendPush(sub, { title: 't' }, null, async () => ({ status: 201 }));
  assert.equal(none.ok, false);
  assert.match(none.detail, /not configured/);
  let seenAuth;
  await sendPush(sub, { title: 't' }, keys, async (_url, init) => {
    seenAuth = init.headers.Authorization;
    return { status: 201 };
  });
  assert.match(seenAuth, /^vapid t=eyJ/, 'Authorization must carry a VAPID JWT');
});
