/**
 * Shared, backend-agnostic value types.
 *
 * The whole adapter is written against these types and the {@link ISurface2D}
 * interface (see ./surface.ts). Neither the Pixi traversal code nor the
 * Graphics/Sprite renderers know whether they are drawing to a live Skia
 * canvas or to the PDF emitter — that is the core of the modular design and
 * what lets us guarantee "same scene on screen and in the PDF".
 */

/** A 2D affine matrix in column-vector convention: [a b c d tx ty].
 *  Maps (x, y) -> (a*x + c*y + tx, b*x + d*y + ty). Identical convention to
 *  both `PIXI.Matrix` and CanvasKit's 3x3 (we expand to 3x3 at the boundary). */
export interface AffineMatrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

/** RGBA in 0..1 range (Skia-native). Alpha is premultiplied by the node's
 *  worldAlpha before reaching a surface. */
export interface RGBA {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** Fill paint description, backend-neutral. */
export interface FillStyle {
  readonly color: RGBA;
}

/** Stroke paint description, backend-neutral. */
export interface StrokeStyle {
  readonly color: RGBA;
  readonly width: number;
  readonly cap: LineCap;
  readonly join: LineJoin;
}

export type LineCap = 'butt' | 'round' | 'square';
export type LineJoin = 'miter' | 'round' | 'bevel';

/**
 * A resolution-independent description of a vector path, built once from Pixi
 * geometry and replayed against any surface. Using an explicit command list
 * (instead of a backend Path object) is what makes the path renderable as
 * *vector* output in the PDF backend.
 */
export type PathCommand =
  | { readonly type: 'moveTo'; readonly x: number; readonly y: number }
  | { readonly type: 'lineTo'; readonly x: number; readonly y: number }
  | {
      readonly type: 'bezierTo';
      readonly cp1x: number;
      readonly cp1y: number;
      readonly cp2x: number;
      readonly cp2y: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: 'close' };

/** A drawable, possibly filled and/or stroked, vector path. */
export interface VectorShape {
  readonly commands: readonly PathCommand[];
  readonly fill: FillStyle | null;
  readonly stroke: StrokeStyle | null;
}

/** Decoded RGBA image payload, ready to be uploaded to a backend. */
export interface ImageData {
  readonly width: number;
  readonly height: number;
  /** Tightly packed RGBA8888, length === width * height * 4. */
  readonly pixels: Uint8Array;
  /** Original encoded bytes (PNG). Kept so the PDF backend can embed the
   *  *original* compressed bitmap rather than re-encoding raw pixels. */
  readonly encoded: Uint8Array;
}

/** Destination rectangle in surface (already-transformed) space. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
