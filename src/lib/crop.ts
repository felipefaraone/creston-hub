/* The square a member picks from her photo (M5). The cropper shows the photo filling a square
   frame; she drags it and zooms. This turns the frame into the part of the photo to keep. */

export type Crop = { zoom: number; x: number; y: number };

/** Zoom 1 fits the shorter side to the frame. x and y move the photo, in frame pixels. */
export function clampCrop(c: Crop, w: number, h: number, frame: number): Crop {
  const zoom = Math.min(4, Math.max(1, c.zoom));
  const scale = (frame / Math.min(w, h)) * zoom;
  const maxX = Math.max(0, (w * scale - frame) / 2);
  const maxY = Math.max(0, (h * scale - frame) / 2);
  return { zoom, x: Math.min(maxX, Math.max(-maxX, c.x)), y: Math.min(maxY, Math.max(-maxY, c.y)) };
}

/** The part of the photo inside the frame, in photo pixels. */
export function sourceRect(c: Crop, w: number, h: number, frame: number) {
  const k = clampCrop(c, w, h, frame);
  const scale = (frame / Math.min(w, h)) * k.zoom;
  const side = frame / scale;
  return {
    sx: w / 2 - k.x / scale - side / 2,
    sy: h / 2 - k.y / scale - side / 2,
    side,
  };
}

/** A plain 512 pixel square JPEG: nothing the camera wrote survives the redraw (doc 05). */
export async function cropToJpeg(bitmap: ImageBitmap, c: Crop, frame: number, out = 512): Promise<Blob> {
  const { sx, sy, side } = sourceRect(c, bitmap.width, bitmap.height, frame);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))),
      'image/jpeg',
      0.85,
    ),
  );
}
