import type { AffineMatrix } from '../core/types';

/**
 * Affine-matrix helpers. We keep our own tiny implementation (rather than
 * leaning on PIXI.Matrix) so the math layer is backend-neutral and trivially
 * testable. Convention matches PIXI.Matrix and CanvasKit exactly.
 */

export const IDENTITY: AffineMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** Right-multiply: result = m1 * m2 (apply m2 first, then m1). */
export function multiply(m1: AffineMatrix, m2: AffineMatrix): AffineMatrix {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    tx: m1.a * m2.tx + m1.c * m2.ty + m1.tx,
    ty: m1.b * m2.tx + m1.d * m2.ty + m1.ty,
  };
}

/** Build an affine from the decomposed TRS+pivot used by Pixi nodes. */
export function compose(
  x: number,
  y: number,
  pivotX: number,
  pivotY: number,
  rotation: number,
  scaleX: number,
  scaleY: number,
  skewX = 0,
  skewY = 0,
): AffineMatrix {
  // Matches PIXI.Transform.updateLocalTransform ordering.
  const sr = Math.sin(rotation);
  const cr = Math.cos(rotation);
  const cy = Math.cos(skewY);
  const sy = Math.sin(skewY);
  const nsx = -Math.sin(skewX);
  const cx = Math.cos(skewX);

  const a = cr * scaleX;
  const b = sr * scaleX;
  const c = -sr * scaleY;
  const d = cr * scaleY;

  const la = cy * a + sy * c;
  const lb = cy * b + sy * d;
  const lc = nsx * a + cx * c;
  const ld = nsx * b + cx * d;

  return {
    a: la,
    b: lb,
    c: lc,
    d: ld,
    tx: x - (pivotX * la + pivotY * lc),
    ty: y - (pivotX * lb + pivotY * ld),
  };
}

/** Apply matrix to a point. */
export function apply(m: AffineMatrix, px: number, py: number): { x: number; y: number } {
  return { x: m.a * px + m.c * py + m.tx, y: m.b * px + m.d * py + m.ty };
}

/** Invert an affine matrix. Returns null when non-invertible (det ≈ 0). */
export function invert(m: AffineMatrix): AffineMatrix | null {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-12) return null;
  const id = 1 / det;
  return {
    a: m.d * id,
    b: -m.b * id,
    c: -m.c * id,
    d: m.a * id,
    tx: (m.c * m.ty - m.d * m.tx) * id,
    ty: (m.b * m.tx - m.a * m.ty) * id,
  };
}

/** Expand our 6-value affine into CanvasKit's row-major 3x3 (length-9 array). */
export function toCanvasKit3x3(m: AffineMatrix): number[] {
  // CanvasKit expects [scaleX skewX transX, skewY scaleY transY, p0 p1 p2].
  return [m.a, m.c, m.tx, m.b, m.d, m.ty, 0, 0, 1];
}
