import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verifyGoogleIdToken } from './googleAuth.js';

const CLIENT_ID = 'mixsocial-worker-test.apps.googleusercontent.com';
const NOW = 1_800_000_000;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'worker-test-key', alg: 'RS256', use: 'sig' };

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function credential(overrides = {}) {
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: jwk.kid });
  const payload = encode({
    iss: 'accounts.google.com',
    aud: CLIENT_ID,
    sub: 'worker-google-user',
    email: 'worker@example.com',
    email_verified: true,
    name: 'Worker Person',
    iat: NOW - 30,
    exp: NOW + 3600,
    ...overrides,
  });
  const unsigned = `${header}.${payload}`;
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url')}`;
}

const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
  headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' },
});

test('verifies Google tokens with the Workers Web Crypto implementation', async () => {
  const profile = await verifyGoogleIdToken(credential(), CLIENT_ID, { fetchImpl, now: NOW });
  assert.equal(profile.sub, 'worker-google-user');
  assert.equal(profile.email, 'worker@example.com');
  assert.equal(profile.name, 'Worker Person');
});

test('rejects an unverified Google email', async () => {
  await assert.rejects(
    verifyGoogleIdToken(credential({ email_verified: false }), CLIENT_ID, { fetchImpl, now: NOW }),
    /not verified/
  );
});
