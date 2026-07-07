// Password hashing for Cloudflare Workers.
//
// New passwords use PBKDF2 via Web Crypto (native, fast, no CPU-limit issues).
// Legacy passwords migrated from the old Express app are bcrypt ($2a/$2b) — we
// verify those with bcryptjs so existing users can still log in. On their next
// password change / reset they'll be upgraded to PBKDF2.
import bcrypt from 'bcryptjs';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function hashPassword(plain) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const keyMaterial = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(plain), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial, HASH_BYTES * 8
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(plain, stored) {
  if (!stored || typeof stored !== 'string') return false;

  // Legacy bcrypt hash
  if (stored.startsWith('$2')) {
    try { return bcrypt.compareSync(plain, stored); } catch { return false; }
  }

  // PBKDF2 hash: pbkdf2$<iters>$<saltB64>$<hashB64>
  if (stored.startsWith('pbkdf2$')) {
    try {
      const [, iterStr, saltB64, hashB64] = stored.split('$');
      const iterations = parseInt(iterStr, 10);
      const salt = fromB64(saltB64);
      const expected = fromB64(hashB64);
      const keyMaterial = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(plain), 'PBKDF2', false, ['deriveBits']
      );
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
        keyMaterial, expected.length * 8
      );
      const actual = new Uint8Array(bits);
      // constant-time compare
      if (actual.length !== expected.length) return false;
      let diff = 0;
      for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
      return diff === 0;
    } catch { return false; }
  }

  return false;
}
