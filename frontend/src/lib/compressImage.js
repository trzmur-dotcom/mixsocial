// Compress/resize an image File in the browser before upload.
// The backend stores images as base64 in D1, whose rows max out at ~2MB, so we
// keep the encoded output comfortably small while preserving good quality.
//
// Returns a Promise<File> (JPEG) — or the original file if it's already tiny
// and it's not an image we can process.
export async function compressImage(file, {
  maxDimension = 1280,   // longest edge in px
  targetBytes = 1_000_000, // aim for ≤ ~1MB
  minQuality = 0.5,
} = {}) {
  if (!file || !file.type?.startsWith('image/')) return file;
  // GIFs would lose animation if re-encoded — leave small ones alone.
  if (file.type === 'image/gif') return file;

  const bitmap = await loadBitmap(file);
  const { width, height } = fit(bitmap.width, bitmap.height, maxDimension);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (bitmap.close) bitmap.close();

  let quality = 0.85;
  let blob = await toBlob(canvas, quality);
  // Step quality down until under target (or we hit the floor)
  while (blob && blob.size > targetBytes && quality > minQuality) {
    quality -= 0.1;
    blob = await toBlob(canvas, quality);
  }
  if (!blob) return file;

  const name = (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

function fit(w, h, max) {
  if (w <= max && h <= max) return { width: w, height: h };
  const scale = w > h ? max / w : max / h;
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

function toBlob(canvas, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
}

async function loadBitmap(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file); } catch {}
  }
  // Fallback via <img>
  return await new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}
