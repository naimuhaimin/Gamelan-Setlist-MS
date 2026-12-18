'use client';

/**
 * Shrinks a photo to at most `maxSide` px on its longest side as a JPEG (phone photos are huge),
 * and reports its size. Throws when the browser can't read the photo (for example HEIC on some
 * browsers), so the caller can say so instead of uploading a file the bucket would refuse.
 */
export async function shrinkPhoto(file: File, maxSide = 1600, quality = 0.85): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#000'; // transparent PNGs get a dark background instead of turning black-on-black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('encode');
  return { blob, width, height };
}
