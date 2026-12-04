/* Photos for broken reports. The phone's photo is redrawn as a plain JPEG at most 1600px across
   before it is sent: smaller to send, and the redraw drops everything the camera wrote into the
   file, including where it was taken (doc 05). */

const MAX = 1600;

export async function shrinkPhoto(file: File): Promise<Blob> {
  // Upright as the camera meant it, whatever the browser's default.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))),
      'image/jpeg',
      0.82,
    ),
  );
}
