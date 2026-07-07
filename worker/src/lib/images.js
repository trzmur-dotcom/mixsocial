// Validate an uploaded image by its magic bytes (defence against MIME spoofing).
// Works on a Uint8Array held in memory.
const SIGNATURES = {
  'image/jpeg': (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
  'image/png':  (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47
                    && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A,
  'image/webp': (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
  'image/gif':  (b) => ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a',
};

function ascii(b, start, end) {
  let s = '';
  for (let i = start; i < end && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

export function validateImageBytes(bytes, mimetype) {
  const check = SIGNATURES[mimetype];
  if (!check || !bytes || bytes.length < 12) return false;
  try { return check(bytes); } catch { return false; }
}

// Convert bytes → data: URI stored in the DB.
export function bytesToDataUrl(bytes, mimetype) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:${mimetype};base64,${btoa(binary)}`;
}
