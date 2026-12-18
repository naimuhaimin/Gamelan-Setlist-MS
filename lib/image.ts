'use client';

/** File names we treat as photos even when the phone gives no file type (common on Android and Windows). */
export const PHOTO_NAME = /\.(jpe?g|jfif|pjpeg|pjp|png|webp|gif|avif|bmp|heic|heif)$/i;

/** True when a picked file looks like a photo: an image type, a photo file name, or no type at all. */
export const looksLikePhoto = (f: File) => f.type.startsWith('image/') || PHOTO_NAME.test(f.name) || f.type === '';

type Decoded = { source: CanvasImageSource; width: number; height: number; done: () => void };

/** Reads the photo with the first method this browser can manage. */
async function decode(file: Blob): Promise<Decoded> {
  // 1. createImageBitmap, turned upright from the EXIF orientation.
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    return { source: b, width: b.width, height: b.height, done: () => b.close?.() };
  } catch {
    /* next */
  }
  // 2. Without options (older Safari refuses them).
  try {
    const b = await createImageBitmap(file);
    return { source: b, width: b.width, height: b.height, done: () => b.close?.() };
  } catch {
    /* next */
  }
  // 3. A plain <img>, which browsers also turn upright and which reads some files the others can't.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('decode'));
      img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode');
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function encode(d: Decoded, maxSide: number, quality: number): Promise<{ blob: Blob; width: number; height: number } | null> {
  const scale = Math.min(1, maxSide / Math.max(d.width, d.height));
  const width = Math.max(1, Math.round(d.width * scale));
  const height = Math.max(1, Math.round(d.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = '#000'; // transparent PNGs get a dark background instead of turning black-on-black
  ctx.fillRect(0, 0, width, height);
  try {
    ctx.drawImage(d.source, 0, 0, width, height);
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((res) => canvas.toBlob((blob) => res(blob && blob.size > 0 ? { blob, width, height } : null), 'image/jpeg', quality));
}

/** "heic" when the file is really a HEIC/HEIF photo (even if it is named .jpg), so the error can say so. */
async function sniff(file: Blob): Promise<'heic' | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const text = String.fromCharCode(...Array.from(head.slice(4, 12)));
    return /^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(text) ? 'heic' : null;
  } catch {
    return null;
  }
}

/**
 * Shrinks a photo to at most `maxSide` px on its longest side as a JPEG (phone photos are huge),
 * and reports its size. Tries three ways to read it and a smaller size if the phone runs out of
 * room. Throws `Error('heic')` for HEIC photos the browser can't read, or `Error('decode')`.
 */
export async function shrinkPhoto(file: File, maxSide = 1600, quality = 0.85): Promise<{ blob: Blob; width: number; height: number }> {
  let d: Decoded;
  try {
    d = await decode(file);
  } catch {
    throw new Error((await sniff(file)) === 'heic' ? 'heic' : 'decode');
  }
  try {
    for (const side of [maxSide, 1200, 800]) {
      const out = await encode(d, side, quality);
      if (out) return out;
    }
    throw new Error('decode');
  } finally {
    d.done();
  }
}
