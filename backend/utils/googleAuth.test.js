const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { verifyGoogleIdToken } = require('./googleAuth');

const CLIENT_ID = 'mixsocial-test.apps.googleusercontent.com';
const NOW = 1_800_000_000;
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function credential(overrides = {}) {
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: jwk.kid });
  const payload = encode({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-user-123',
    email: 'Person@Example.com',
    email_verified: true,
    name: 'Test Person',
    picture: 'https://example.com/avatar.png',
    iat: NOW - 60,
    exp: NOW + 3600,
    ...overrides,
  });
  const unsigned = `${header}.${payload}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
}

const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
  status: 200,
  headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
});

test('accepts a valid Google ID token and returns normalized profile fields', async () => {
  const profile = await verifyGoogleIdToken(credential(), CLIENT_ID, { fetchImpl, now: NOW });
  assert.deepEqual(profile, {
    sub: 'google-user-123',
    email: 'person@example.com',
    name: 'Test Person',
    picture: 'https://example.com/avatar.png',
  });
});

test('rejects a token issued for another OAuth client', async () => {
  await assert.rejects(
    verifyGoogleIdToken(credential({ aud: 'another-client.apps.googleusercontent.com' }), CLIENT_ID, { fetchImpl, now: NOW }),
    /another app/
  );
});

test('rejects an expired token', async () => {
  await assert.rejects(
    verifyGoogleIdToken(credential({ exp: NOW - 1 }), CLIENT_ID, { fetchImpl, now: NOW }),
    /expired/
  );
});
