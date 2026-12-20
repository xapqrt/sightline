/**
 * Horizon straighten geometry — pure, DOM-free, shared by the renderer and the tests.
 *
 * Sign convention (matches composition.ts):
 *   `detectedTilt` is the horizon's tilt in the image, positive when the horizon
 *   descends to the right. `FrameCandidate.tiltDeg = −detectedTilt` is the angle the
 *   image must be rotated by to level it, and that value is what `edit.straighten`
 *   holds and what the renderer passes to ctx.rotate(rad) (positive = clockwise in
 *   canvas/screen coordinates, y down).
 *
 * Rotating a crop by θ opens blank corners unless the sampled region is shrunk
 * (magnified) by `zoom = cos θ + max(w/h, h/w) · sin θ`, which is the smallest
 * zoom for which the rotated crop still covers the whole output rectangle.
 */

export const STRAIGHTEN_MAX_DEG = 20;

export interface StraightenTransform {
  active: boolean;
  deg: number; // clamped degrees actually applied (0 when inactive)
  rad: number; // radians
  zoom: number; // magnification that hides the rotated corners (>= 1)
  scaleX: number; // output px per source px, horizontal (includes zoom)
  scaleY: number; // output px per source px, vertical (includes zoom)
}

/** Minimum magnification so a crop rotated by `deg` still fills the output rect. */
export function straightenZoom(deg: number, cropW: number, cropH: number): number {
  const rad = (Math.abs(deg) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ratio = Math.max(cropW / cropH, cropH / cropW);
  return c + ratio * s;
}

/**
 * Transform the renderer needs to draw `source` so that the crop
 * (cropW × cropH source px, top-left cx/cy) comes out straightened into an
 * imgW × imgH canvas with no blank corners.
 */
export function computeStraighten(
  cropW: number,
  cropH: number,
  imgW: number,
  imgH: number,
  deg: number
): StraightenTransform {
  const clamped = Math.max(-STRAIGHTEN_MAX_DEG, Math.min(STRAIGHTEN_MAX_DEG, Number.isFinite(deg) ? deg : 0));
  const active = Math.abs(clamped) > 0.05;
  const zoom = active ? straightenZoom(clamped, cropW, cropH) : 1;
  return {
    active,
    deg: active ? clamped : 0,
    rad: active ? (clamped * Math.PI) / 180 : 0,
    zoom,
    scaleX: (imgW / cropW) * zoom,
    scaleY: (imgH / cropH) * zoom,
  };
}
