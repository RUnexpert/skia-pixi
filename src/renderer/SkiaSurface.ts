import type {
  CanvasKit,
  Canvas as SkCanvas,
  Surface as SkSurface,
  Paint as SkPaint,
  Path as SkPath,
  Image as SkImage,
} from 'canvaskit-wasm';
import type { ISurface2D } from '../core/surface';
import type { AffineMatrix, ImageData, Rect, VectorShape } from '../core/types';
import { toCanvasKit3x3 } from '../utils/matrix';

/**
 * On-screen Skia surface backed by a CanvasKit raster surface bound to an
 * HTMLCanvasElement.
 *
 * Memory ownership:
 *  - Paints are created lazily and reused across draws; freed in dispose().
 *  - SkPath / SkImage objects are created per draw and deleted immediately
 *    after use to avoid leaking into the wasm heap (CanvasKit objects are NOT
 *    garbage collected).
 *  - Decoded SkImages are cached by identity so repeated sprite draws of the
 *    same source don't re-decode every frame (see imageCache).
 */
export class SkiaSurface implements ISurface2D {
  readonly width: number;
  readonly height: number;

  private readonly ck: CanvasKit;
  private readonly surface: SkSurface;
  private readonly canvas: SkCanvas;

  private readonly fillPaint: SkPaint;
  private readonly strokePaint: SkPaint;

  /** Cache of uploaded images keyed by the source ImageData object. */
  private readonly imageCache = new WeakMap<ImageData, SkImage>();

  private disposed = false;

  constructor(ck: CanvasKit, canvasEl: HTMLCanvasElement) {
    this.ck = ck;
    this.width = canvasEl.width;
    this.height = canvasEl.height;

    const surface = ck.MakeSWCanvasSurface(canvasEl);
    if (surface === null) {
      throw new Error('CanvasKit: failed to create software surface for canvas');
    }
    this.surface = surface;
    this.canvas = surface.getCanvas();

    this.fillPaint = new ck.Paint();
    this.fillPaint.setAntiAlias(true);
    this.fillPaint.setStyle(ck.PaintStyle.Fill);

    this.strokePaint = new ck.Paint();
    this.strokePaint.setAntiAlias(true);
    this.strokePaint.setStyle(ck.PaintStyle.Stroke);
  }

  save(): void {
    this.canvas.save();
  }

  restore(): void {
    this.canvas.restore();
  }

  concat(m: AffineMatrix): void {
    this.canvas.concat(toCanvasKit3x3(m));
  }

  clear(bg: { r: number; g: number; b: number; a: number }): void {
    this.canvas.clear(this.ck.Color4f(bg.r, bg.g, bg.b, bg.a));
  }

  drawShape(shape: VectorShape): void {
    const path = this.buildPath(shape);
    try {
      if (shape.fill !== null) {
        const { r, g, b, a } = shape.fill.color;
        this.fillPaint.setColor(this.ck.Color4f(r, g, b, a));
        this.canvas.drawPath(path, this.fillPaint);
      }
      if (shape.stroke !== null) {
        const s = shape.stroke;
        this.strokePaint.setColor(this.ck.Color4f(s.color.r, s.color.g, s.color.b, s.color.a));
        this.strokePaint.setStrokeWidth(s.width);
        this.strokePaint.setStrokeCap(this.toCap(s.cap));
        this.strokePaint.setStrokeJoin(this.toJoin(s.join));
        this.canvas.drawPath(path, this.strokePaint);
      }
    } finally {
      path.delete();
    }
  }

  drawImage(image: ImageData, dst: Rect, alpha: number): void {
    const skImage = this.getImage(image);
    const src = this.ck.XYWHRect(0, 0, image.width, image.height);
    const dstRect = this.ck.XYWHRect(dst.x, dst.y, dst.width, dst.height);

    const paint = new this.ck.Paint();
    paint.setAntiAlias(true);
    // Apply node worldAlpha as a uniform image alpha via color filter is overkill;
    // CanvasKit supports per-draw alpha through setAlphaf on the paint.
    paint.setAlphaf(alpha);
    try {
      this.canvas.drawImageRect(skImage, src, dstRect, paint, false);
    } finally {
      paint.delete();
    }
  }

  flush(): void {
    this.surface.flush();
  }

  /** Free every wasm-side object this surface owns. Call when tearing down. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.fillPaint.delete();
    this.strokePaint.delete();
    // WeakMap values must be released explicitly; iterate via tracked set.
    for (const img of this.trackedImages) img.delete();
    this.trackedImages.clear();
    this.surface.delete();
  }

  // --- internals -----------------------------------------------------------

  private readonly trackedImages = new Set<SkImage>();

  private getImage(image: ImageData): SkImage {
    const cached = this.imageCache.get(image);
    if (cached !== undefined) return cached;

    // Decode from the original encoded PNG bytes — Skia handles PNG natively
    // and this preserves the source encoding for crisp results.
    const decoded = this.ck.MakeImageFromEncoded(image.encoded);
    if (decoded === null) {
      throw new Error('CanvasKit: failed to decode sprite image bytes');
    }
    this.imageCache.set(image, decoded);
    this.trackedImages.add(decoded);
    return decoded;
  }

  private buildPath(shape: VectorShape): SkPath {
    const path = new this.ck.Path();
    for (const cmd of shape.commands) {
      switch (cmd.type) {
        case 'moveTo':
          path.moveTo(cmd.x, cmd.y);
          break;
        case 'lineTo':
          path.lineTo(cmd.x, cmd.y);
          break;
        case 'bezierTo':
          path.cubicTo(cmd.cp1x, cmd.cp1y, cmd.cp2x, cmd.cp2y, cmd.x, cmd.y);
          break;
        case 'close':
          path.close();
          break;
      }
    }
    return path;
  }

  private toCap(cap: VectorShape['stroke'] extends null ? never : 'butt' | 'round' | 'square') {
    switch (cap) {
      case 'round':
        return this.ck.StrokeCap.Round;
      case 'square':
        return this.ck.StrokeCap.Square;
      default:
        return this.ck.StrokeCap.Butt;
    }
  }

  private toJoin(join: 'miter' | 'round' | 'bevel') {
    switch (join) {
      case 'round':
        return this.ck.StrokeJoin.Round;
      case 'bevel':
        return this.ck.StrokeJoin.Bevel;
      default:
        return this.ck.StrokeJoin.Miter;
    }
  }
}
