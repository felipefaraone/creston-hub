import { describe, expect, it } from 'vitest';
import { clampCrop, sourceRect } from './crop.ts';

describe('crop', () => {
  it('at zoom 1 keeps the middle square of a landscape photo', () => {
    expect(sourceRect({ zoom: 1, x: 0, y: 0 }, 4000, 3000, 300)).toEqual({ sx: 500, sy: 0, side: 3000 });
  });
  it('zooming in keeps a smaller square around the middle', () => {
    expect(sourceRect({ zoom: 2, x: 0, y: 0 }, 4000, 3000, 300)).toEqual({ sx: 1250, sy: 750, side: 1500 });
  });
  it('dragging moves the square, and never past the edge of the photo', () => {
    const left = sourceRect({ zoom: 1, x: 9999, y: 0 }, 4000, 3000, 300);
    expect(left.sx).toBe(0);
    const right = sourceRect({ zoom: 1, x: -9999, y: 0 }, 4000, 3000, 300);
    expect(right.sx + right.side).toBe(4000);
  });
  it('zoom stays between 1 and 4', () => {
    expect(clampCrop({ zoom: 0.2, x: 0, y: 0 }, 100, 100, 100).zoom).toBe(1);
    expect(clampCrop({ zoom: 9, x: 0, y: 0 }, 100, 100, 100).zoom).toBe(4);
  });
});
