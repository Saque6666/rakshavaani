// Web Push delivery (RFC 8291 aes128gcm + RFC 8292 VAPID) — zero dependencies.
// Lets a protector's device receive a real verdict-only push notification
// when a family alert fires, instead of the old practice simulation.
//
// No credentials are stored here: VAPID keys come from the environment
// (RAKSHAVAANI_VAPID_PUBLIC_KEY / RAKSHAVAANI_VAPID_PRIVATE_KEY, base64url
// raw bytes). Without them the push channel honestly reports
// `not_configured` and the app falls back to in-app alerts + SMS-from-phone.
import { createECDH, createCipheriv, createDecipheriv, createHmac, createPrivateKey,
  createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

// RFC 8291 §3.4: PRK = HKDF-Extract(salt, ECDH || auth); CEK/nonce are single-block
// HKDF-Expand(PRK, info || 0x01). Implemented with raw HMAC on purpose: Node's
// hkdfSync always does extract+expand in one call, which is NOT the same as
// Extract alone, and a self-consistent-but-wrong derivation would decrypt in
// our own tests yet fail at a real browser push service.
function hkdfExtract(salt, ikm) {
  return createHmac('sha256', salt).update(ikm).digest();
}
function hkdfExpand(prk, info, length) {
  return createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([0x01])])).digest().subarray(0, length);
}
function deriveKeys(sharedSecret, auth, salt) {
  const ikm = Buffer.concat([sharedSecret, auth]);
  const prk = hkdfExtract(salt, ikm);
  const cek = hkdfExpand(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm'), Buffer.from([0])]), 16);
  const nonce = hkdfExpand(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce'), Buffer.from([0])]), 12);
  return { cek, nonce };
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const unb64url = (s) => Buffer.from(String(s), 'base64url');

/** Generate a fresh VAPID (P-256) keypair. Print the two env values. */
export function generateVapidKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const pubRaw = Buffer.concat([Buffer.from([0x04]), unb64url(pubJwk.x), unb64url(pubJwk.y)]);
  return { publicKey: b64url(pubRaw), privateKey: privJwk.d };
}

export function vapidKeysFromEnv(env = process.env) {
  const pub = env.RAKSHAVAANI_VAPID_PUBLIC_KEY;
  const priv = env.RAKSHAVAANI_VAPID_PRIVATE_KEY;
  if (!pub || !priv) return null;
  try {
    const pubRaw = unb64url(pub);
    const privRaw = unb64url(priv);
    if (pubRaw.length !== 65 || pubRaw[0] !== 0x04 || privRaw.length !== 32) return null;
    return { publicKey: pub, privateKey: priv };
  } catch { return null; }
}

function ecKeyFromRaw({ publicKey, privateKey }) {
  const pubRaw = unb64url(publicKey);
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: b64url(pubRaw.subarray(1, 33)),
    y: b64url(pubRaw.subarray(33, 65)),
  };
  if (privateKey) jwk.d = privateKey;
  return privateKey
    ? createPrivateKey({ key: jwk, format: 'jwk' })
    : createPublicKey({ key: jwk, format: 'jwk' });
}

/** VAPID JWT (ES256, ieee-p1363 signature) for `endpoint`'s origin. */
export function makeVapidJwt(vapid, endpoint, { now = Date.now } = {}) {
  const aud = new URL(endpoint).origin;
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64url(JSON.stringify({
    aud, exp: Math.floor(now() / 1000) + 12 * 60 * 60,
    sub: 'https://rakshavaani.vercel.app/',
  }));
  const data = `${header}.${payload}`;
  const key = ecKeyFromRaw(vapid);
  const sig = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64url(sig)}`;
}

/**
 * RFC 8291 aes128gcm encryption of `plaintext` for a push subscription.
 * Returns the full HTTP body: salt || rs || keyLen || ephemeralPub || ciphertext+tag.
 */
export function encryptPushPayload(subscription, plaintext, { salt, ephemeral } = {}) {
  const p256dh = unb64url(subscription.keys.p256dh);
  const auth = unb64url(subscription.keys.auth);
  if (p256dh.length !== 65 || auth.length !== 16) {
    throw new Error('invalid subscription keys');
  }
  const saltBuf = salt ?? randomBytes(16);
  const ecdh = ephemeral ?? createECDH('prime256v1');
  if (!ephemeral) ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(p256dh);
  const { cek, nonce } = deriveKeys(sharedSecret, auth, saltBuf);
  const pub = ecdh.getPublicKey();
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const plain = Buffer.concat([Buffer.from(plaintext, 'utf8'), Buffer.from([0x02])]);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096, 0);
  return Buffer.concat([saltBuf, rs, Buffer.from([pub.length]), pub, ciphertext]);
}

/** Test/verification helper: decrypt a body produced by encryptPushPayload. */
export function decryptPushPayload(subscriptionKeys, body) {
  const p256dh = unb64url(subscriptionKeys.p256dh);
  const auth = unb64url(subscriptionKeys.auth);
  const salt = body.subarray(0, 16);
  const keyLen = body[20];
  const ephemeralPub = body.subarray(21, 21 + keyLen);
  const ciphertext = body.subarray(21 + keyLen);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(unb64url(subscriptionKeys.privateKey));
  const sharedSecret = ecdh.computeSecret(ephemeralPub);
  const { cek, nonce } = deriveKeys(sharedSecret, auth, salt);
  const tag = ciphertext.subarray(ciphertext.length - 16);
  const data = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  if (plain[plain.length - 1] !== 0x02) throw new Error('bad padding delimiter');
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

export function validSubscription(sub) {
  if (!sub || typeof sub !== 'object') return 'subscription is required';
  if (typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint)) {
    return 'subscription.endpoint must be an https URL';
  }
  if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') {
    return 'subscription.keys.p256dh and .auth are required';
  }
  try {
    if (unb64url(sub.keys.p256dh).length !== 65) return 'subscription.keys.p256dh must be 65 bytes';
    if (unb64url(sub.keys.auth).length !== 16) return 'subscription.keys.auth must be 16 bytes';
  } catch { return 'subscription keys must be base64url'; }
  return null;
}

/**
 * Send one real Web Push message. Returns { ok, status, detail }.
 * `fetchImpl` is injectable for tests; defaults to global fetch.
 */
export async function sendPush(subscription, payload, vapid, fetchImpl = fetch) {
  const bad = validSubscription(subscription);
  if (bad) return { ok: false, status: 0, detail: bad };
  if (!vapid) return { ok: false, status: 0, detail: 'push not configured on this deployment' };
  let body;
  try {
    body = encryptPushPayload(subscription, typeof payload === 'string' ? payload : JSON.stringify(payload));
  } catch (err) {
    return { ok: false, status: 0, detail: `encryption failed: ${err.message}` };
  }
  const jwt = makeVapidJwt(vapid, subscription.endpoint);
  let res;
  try {
    res = await fetchImpl(subscription.endpoint, {
      method: 'POST',
      headers: {
        'TTL': '86400',
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        'Authorization': `vapid t=${jwt}, k=${vapid.publicKey}`,
      },
      body,
    });
  } catch (err) {
    return { ok: false, status: 0, detail: `push service unreachable: ${err.message}` };
  }
  return { ok: res.status >= 200 && res.status < 300, status: res.status,
    detail: res.status === 201 ? 'delivered to push service' : `push service replied ${res.status}` };
}
