import type { AffineMatrix, ImageData, Rect, VectorShape } from './types';

/**
 * The single abstraction every renderer draws against.
 *
 * Two concrete implementations exist:
 *   - {@link SkiaSurface}  — wraps a CanvasKit `SkCanvas` (on-screen raster).
 *   - {@link PdfSurface}   — wraps a `jsPDF` document (vector page output).
 *
 * Because the Pixi → scene traversal only ever speaks `ISurface2D`, the exact
 * same draw calls produce the on-screen frame and the exported PDF. This is the
 * mechanism that satisfies the spec requirement: Graphics are emitted as vector
 * paths on *both* surfaces, and Sprites are emitted as bitmaps on both.
 *
 * State model mirrors the HTML5 canvas / Skia stack:
 *   save()    pushes the current transform + clip.
 *   restore() pops it.
 *   concat()  multiplies the current matrix by `m` (local transform).
 *
 * Coordinates passed to drawShape / drawImage are in *local* node space; the
 * surface itself holds the accumulated world transform on its matrix stack.
 */
export interface ISurface2D {
  /** Logical width in CSS pixels (device-independent). */
  readonly width: number;
  /** Logical height in CSS pixels. */
  readonly height: number;

  /** Push current transform/clip state. */
  save(): void;
  /** Pop the last saved state. */
  restore(): void;
  /** Multiply current transform by `m` (right-multiply, local-after-world). */
  concat(m: AffineMatrix): void;

  /** Clear the whole surface to a solid background. */
  clear(background: { r: number; g: number; b: number; a: number }): void;

  /** Draw a vector shape (fill and/or stroke) in current transform space.
   *  MUST remain vector on the PDF backend. */
  drawShape(shape: VectorShape): void;

  /** Draw a bitmap image into `dst` (local space) in current transform space.
   *  MUST be raster on the PDF backend. */
  drawImage(image: ImageData, dst: Rect, alpha: number): void;

  /** Present / flush the frame. No-op for PDF (handled at save()). */
  flush(): void;
}
