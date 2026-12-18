'use client';

/** File names we treat as photos even when the phone gives no file type (common on Android and Windows). */
export const PHOTO_NAME = /\.(jpe?g|jfif|pjpeg|pjp|png|webp|gif|avif|bmp|heic|heif)$/i;

/** True when a picked file looks like a photo: an image type, a photo file name, or no type at all. */
export const looksLikePhoto = (f: File) => f.type.startsWith('image/') || PHOTO_NAME.test(f.name) || f.type === '';

/** Largest file the `moments` bucket accepts. */
const MAX_UPLOAD = 5 * 1024 * 1024;

type Decoded = { source: CanvasImageSource; width: number; height: number; done: () => void };
type Header = { kind: 'jpeg' | 'png' | 'heic' | 'other'; width?: number; height?: number };

/**
 * Reads the start of the file: what it really is (whatever its name says) and, for JPEG and PNG,
 * its upright size (EXIF orientation applied). Never throws.
 */
async function readHeader(file: Blob): Promise<Header> {
  let b: Uint8Array;
  try {
    b = new Uint8Array(await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer());
  } catch {
    return { kind: 'other' };
  }
  const u16 = (i: number, le = false) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  const u32 = (i: number, le = false) => (le ? (u16(i + 2, true) << 16) + u16(i, true) : (u16(i) << 16) + u16(i + 2));

  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { kind: 'png', width: u32(16), height: u32(20) };
  }
  if (b.length > 12 && /^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(String.fromCharCode(...Array.from(b.slice(4, 12))))) {
    return { kind: 'heic' };
  }
  if (!(b[0] === 0xff && b[1] === 0xd8)) return { kind: 'other' };

  // JPEG: walk the segments for the EXIF orientation and the frame size.
  let orientation = 1;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = u16(i + 2);
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      // "Exif\0\0" then a TIFF header; tag 0x0112 is the orientation.
      try {
        const t = i + 10;
        const le = b[t] === 0x49;
        const ifd = t + u32(t + 4, le);
        const n = u16(ifd, le);
        for (let k = 0; k < n; k++) {
          const e = ifd + 2 + k * 12;
          if (u16(e, le) === 0x0112) orientation = u16(e + 8, le);
        }
      } catch {
        /* keep 1 */
      }
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const h = u16(i + 5);
      const w = u16(i + 7);
      return orientation >= 5 && orientation <= 8 ? { kind: 'jpeg', width: h, height: w } : { kind: 'jpeg', width: w, height: h };
    }
    i += 2 + len;
  }
  return { kind: 'jpeg' };
}

const bitmap = (b: ImageBitmap): Decoded => ({ source: b, width: b.width, height: b.height, done: () => b.close?.() });

/** Reads the photo with the first method this browser can manage. */
async function decode(file: Blob, head: Header, maxSide: number): Promise<Decoded> {
  // 0. Big phone photos (50–200 MP) are too large to hold in memory on many phones, so ask the
  //    browser to shrink them while reading. Only the width is given so the shape is kept either way
  //    round the orientation turns out.
  const long = Math.max(head.width ?? 0, head.height ?? 0);
  const target = maxSide * 2;
  if (long > target && head.width && head.height) {
    const resizeWidth = Math.max(1, Math.round(Math.min(head.width, head.height) * (target / long)));
    try {
      return bitmap(
        await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth, resizeQuality: 'high' } as ImageBitmapOptions)
      );
    } catch {
      /* next */
    }
  }
  // 1. createImageBitmap, turned upright from the EXIF orientation.
  try {
    return bitmap(await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions));
  } catch {
    /* next */
  }
  // 2. Without options (older Safari refuses them).
  try {
    return bitmap(await createImageBitmap(file));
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
  return new Promise((res) => {
    try {
      canvas.toBlob((blob) => res(blob && blob.size > 0 ? { blob, width, height } : null), 'image/jpeg', quality);
    } catch {
      res(null);
    }
  });
}

/**
 * Shrinks a photo to at most `maxSide` px on its longest side as a JPEG (phone photos are huge),
 * and reports its size. Big photos are shrunk while they're read; three other ways to read it and
 * smaller sizes are tried if the phone runs out of room. When nothing can redraw it but it is a real
 * JPEG or PNG under 5 MB, the original file is sent as it is. Throws `Error('heic')` for HEIC photos
 * the browser can't read, or `Error('decode')`.
 */
export async function shrinkPhoto(file: File, maxSide = 1600, quality = 0.85): Promise<{ blob: Blob; width: number; height: number }> {
  const head = await readHeader(file);
  try {
    const d = await decode(file, head, maxSide);
    try {
      for (const side of [maxSide, 1200, 800]) {
        const out = await encode(d, side, quality);
        if (out) return out;
      }
    } finally {
      d.done();
    }
  } catch {
    /* fall through to the original file */
  }
  if ((head.kind === 'jpeg' || head.kind === 'png') && head.width && head.height && file.size <= MAX_UPLOAD) {
    return { blob: new Blob([file], { type: head.kind === 'png' ? 'image/png' : 'image/jpeg' }), width: head.width, height: head.height };
  }
  throw new Error(head.kind === 'heic' ? 'heic' : 'decode');
}
