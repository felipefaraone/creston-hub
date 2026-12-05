import { useRef } from 'react';
import { clampCrop, type Crop } from '../lib/crop.ts';
import { Icon } from './Icon.tsx';

/* Pick the square of a photo to keep, ported from prototype v4.2 `Cropper` (.cropbox, .cropmask,
   .zoomrow). Drag to move; the slider or the two buttons zoom. The circle shows what the house
   will see; the square around it is what is kept. */

export const FRAME = 260;
const MAX_ZOOM = 3;

const zoomButton =
  'relative grid size-tap flex-none place-items-center rounded-box border border-rule bg-paper text-body disabled:opacity-30';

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
  const zoomTo = (z: number) =>
    onChange(clampCrop({ ...crop, zoom: Math.min(MAX_ZOOM, Math.max(1, z)) }, width, height, FRAME));
  return (
    <>
      <div
        role="img"
        aria-label="Your photo, as the house will see it"
        className="relative mx-auto touch-none overflow-hidden rounded-[14px] bg-[#111] select-none"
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
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
          style={{
            width: width * scale,
            height: height * scale,
            transform: `translate(calc(-50% + ${crop.x}px), calc(-50% + ${crop.y}px))`,
          }}
        />
        {/* Everything outside the circle is dimmed; a thin white ring marks its edge. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'radial-gradient(circle at center, transparent 49%, rgba(15,17,21,.62) 50%)',
          }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-px rounded-full"
          style={{ boxShadow: 'inset 0 0 0 2px rgba(255,255,255,.85)' }}
        />
      </div>
      <div className="mx-auto mt-[14px] flex items-center gap-[10px]" style={{ maxWidth: FRAME }}>
        <button
          type="button"
          aria-label="Zoom out"
          className={zoomButton}
          disabled={crop.zoom <= 1}
          onClick={() => zoomTo(crop.zoom - 0.25)}
        >
          <Icon n="minus" size={16} />
        </button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={Math.min(MAX_ZOOM, crop.zoom)}
          aria-label="Zoom"
          className="min-w-0 flex-1 accent-[var(--color-ink)]"
          onChange={(e) => zoomTo(Number(e.target.value))}
        />
        <button
          type="button"
          aria-label="Zoom in"
          className={zoomButton}
          disabled={crop.zoom >= MAX_ZOOM}
          onClick={() => zoomTo(crop.zoom + 0.25)}
        >
          <Icon n="plus" size={16} />
        </button>
      </div>
    </>
  );
}
