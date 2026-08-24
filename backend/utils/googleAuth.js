const crypto = require('crypto');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

let cachedKeys = null;
let keysExpireAt = 0;

function decodeJson(value) {
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid Google credential');
  }
}

async function getGoogleKeys(fetchImpl) {
  if (cachedKeys && Date.now() < keysExpireAt) return cachedKeys;
  const response = await fetchImpl(GOOGLE_JWKS_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('Unable to fetch Google signing keys');
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error('Invalid Google signing keys');
  const maxAge = Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 3600);
  cachedKeys = body.keys;
  keysExpireAt = Date.now() + Math.max(60, maxAge) * 1000;
  return cachedKeys;
}

function verifySignatureAndClaims(jwk, parts, payload, clientId, nowOverride) {
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const validSignature = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    publicKey,
    Buffer.from(parts[2], 'base64url')
  );
  if (!validSignature) throw new Error('Invalid Google credential signature');

  const now = nowOverride ?? Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(clientId)) throw new Error('Google credential was issued for another app');
  if (audiences.length > 1 && payload.azp !== clientId) throw new Error('Invalid Google authorized party');
  if (!GOOGLE_ISSUERS.has(payload.iss)) throw new Error('Invalid Google credential issuer');
  if (!Number.isFinite(payload.exp) || payload.exp <= now) throw new Error('Google credential has expired');
  if (Number.isFinite(payload.iat) && payload.iat > now + 300) throw new Error('Invalid Google credential time');
  if (payload.email_verified !== true && payload.email_verified !== 'true') throw new Error('Google email is not verified');
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) throw new Error('Invalid Google account identifier');
  if (typeof payload.email !== 'string' || payload.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
    throw new Error('Google account has no valid email');
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase().trim(),
    name: typeof payload.name === 'string' ? payload.name.trim() : '',
    picture: typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture : null,
  };
}

async function verifyGoogleIdToken(idToken, clientId, options = {}) {
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 12000) throw new Error('Invalid Google credential');
  if (!clientId) throw new Error('Google sign-in is not configured');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Invalid Google credential');
  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Invalid Google credential');

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('Google verification is unavailable');
  let keys = await getGoogleKeys(fetchImpl);
  let jwk = keys.find((candidate) => candidate.kid === header.kid && candidate.kty === 'RSA');
  if (!jwk) {
    keysExpireAt = 0;
    keys = await getGoogleKeys(fetchImpl);
    jwk = keys.find((candidate) => candidate.kid === header.kid && candidate.kty === 'RSA');
  }
  if (!jwk) throw new Error('Unknown Google signing key');
  return verifySignatureAndClaims(jwk, parts, payload, clientId, options.now);
}

module.exports = { verifyGoogleIdToken };
