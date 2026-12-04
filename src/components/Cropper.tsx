import { useRef } from 'react';
import { clampCrop, type Crop } from '../lib/crop.ts';

/* Pick the square of a photo to keep (M5). Drag to move, the slider to zoom. The circle shows
   what the house will see; the square around it is what is kept. */

export const FRAME = 260;

export function Cropper({
  src,
  width,
  height,
  crop,
  onChange,
}: {
  src: string;
  width: number;
  height: number;
  crop: Crop;
  onChange: (c: Crop) => void;
}) {
  const drag = useRef<{ x: number; y: number; from: Crop } | null>(null);
  const scale = (FRAME / Math.min(width, height)) * crop.zoom;
  return (
    <div className="flex flex-col items-center gap-3">
      <div
        role="img"
        aria-label="Your photo, as the house will see it"
        className="relative touch-none overflow-hidden rounded-[18px] bg-ink select-none"
        style={{ width: FRAME, height: FRAME, cursor: 'grab' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, from: crop };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          onChange(
            clampCrop(
              { zoom: d.from.zoom, x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y },
              width,
              height,
              FRAME,
            ),
          );
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute top-1/2 left-1/2 max-w-none"
          style={{
            width: width * scale,
            height: height * scale,
            transform: `translate(calc(-50% + ${crop.x}px), calc(-50% + ${crop.y}px))`,
          }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{ boxShadow: '0 0 0 999px rgba(0,0,0,0.45)' }}
        />
      </div>
      <label className="flex w-full max-w-[260px] items-center gap-3 text-t4 text-mute">
        Zoom
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={crop.zoom}
          aria-label="Zoom"
          className="flex-1 accent-[var(--color-green)]"
          onChange={(e) =>
            onChange(clampCrop({ ...crop, zoom: Number(e.target.value) }, width, height, FRAME))
          }
        />
      </label>
    </div>
  );
}
