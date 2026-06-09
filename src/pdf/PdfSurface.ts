import { jsPDF } from 'jspdf';
import type { ISurface2D } from '../core/surface';
import {
  type AffineMatrix,
  type ImageData,
  type PathCommand,
  type Rect,
  type VectorShape,
} from '../core/types';
import { IDENTITY, multiply, apply } from '../utils/matrix';

/**
 * PDF implementation of {@link ISurface2D}.
 *
 * Design constraints from the spec:
 *   - Graphics MUST be vector. jsPDF emits real PDF path operators
 *     (`lines`, bezier, fill/stroke) so shapes stay resolution-independent.
 *   - Sprites MUST be bitmap. We embed the *original encoded PNG* via
 *     `addImage`, transformed to the sprite's destination quad.
 *
 * jsPDF has no transform stack of its own, so we maintain our own matrix stack
 * and **bake** the current world transform into every coordinate before we hand
 * it to jsPDF. This keeps nested-container transforms exact in the PDF and
 * mirrors the SkiaSurface output 1:1.
 *
 * Units: we construct the document in CSS-pixel units (`unit: 'px'`) so 1 scene
 * unit === 1 PDF unit; no DPI conversion math leaks into the renderers.
 */
export class PdfSurface implements ISurface2D {
  readonly width: number;
  readonly height: number;

  private readonly doc: jsPDF;
  private matrix: AffineMatrix = IDENTITY;
  private readonly stack: AffineMatrix[] = [];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.doc = new jsPDF({
      orientation: width >= height ? 'landscape' : 'portrait',
      unit: 'px',
      format: [width, height],
      hotfixes: ['px_scaling'],
    });
  }

  save(): void {
    this.stack.push(this.matrix);
  }

  restore(): void {
    const prev = this.stack.pop();
    this.matrix = prev ?? IDENTITY;
  }

  concat(m: AffineMatrix): void {
    this.matrix = multiply(this.matrix, m);
  }

  clear(bg: { r: number; g: number; b: number; a: number }): void {
    if (bg.a <= 0) return;
    this.doc.setFillColor(to255(bg.r), to255(bg.g), to255(bg.b));
    this.doc.rect(0, 0, this.width, this.height, 'F');
  }

  drawShape(shape: VectorShape): void {
    // Transform every command point into page space (bake world transform).
    const segments = this.flattenToSegments(shape.commands);
    if (segments.length === 0) return;

    const hasFill = shape.fill !== null;
    const hasStroke = shape.stroke !== null;
    if (!hasFill && !hasStroke) return;

    if (shape.fill !== null) {
      this.doc.setFillColor(
        to255(shape.fill.color.r),
        to255(shape.fill.color.g),
        to255(shape.fill.color.b),
      );
    }
    if (shape.stroke !== null) {
      this.doc.setDrawColor(
        to255(shape.stroke.color.r),
        to255(shape.stroke.color.g),
        to255(shape.stroke.color.b),
      );
      // Stroke width is affected by scale; approximate with the average axis
      // scale of the current matrix so visual weight matches the screen.
      const s = averageScale(this.matrix);
      this.doc.setLineWidth(shape.stroke.width * s);
      this.doc.setLineCap(shape.stroke.cap);
      this.doc.setLineJoin(shape.stroke.join);
    }

    const style = hasFill && hasStroke ? 'FD' : hasFill ? 'F' : 'S';

    // Each subpath becomes a jsPDF path. We use the low-level `lines` API which
    // accepts a start point plus relative line/bezier deltas — true vector ops.
    for (const sub of segments) {
      this.emitSubpath(sub, style);
    }
  }

  drawImage(image: ImageData, dst: Rect, alpha: number): void {
    // Compute the four transformed corners of the destination rect. jsPDF's
    // addImage cannot express an arbitrary affine, but it can place an image at
    // a rotated rectangle via the `rotation` option only for axis cases. To
    // keep arbitrary rotation correct we decompose the current matrix.
    const m = this.matrix;
    const origin = apply(m, dst.x, dst.y);
    const rotationDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    const sx = Math.hypot(m.a, m.b);
    const sy = Math.hypot(m.c, m.d);

    // jsPDF expects a data URL or raw bytes; we pass the original PNG bytes so
    // the bitmap is embedded losslessly (bitmap-only requirement for sprites).
    const gState = new (this.doc as unknown as { GState: GStateCtor }).GState({ opacity: alpha });
    this.doc.setGState(gState);

    this.doc.addImage(
      image.encoded,
      'PNG',
      origin.x,
      origin.y,
      dst.width * sx,
      dst.height * sy,
      undefined,
      'FAST',
      rotationDeg,
    );

    // Reset opacity for following vector draws.
    const reset = new (this.doc as unknown as { GState: GStateCtor }).GState({ opacity: 1 });
    this.doc.setGState(reset);
  }

  flush(): void {
    // No-op: the page is built incrementally; bytes are produced in toBytes().
  }

  /** Produce the final PDF as bytes (for download). */
  toBytes(): Uint8Array {
    return this.doc.output('arraybuffer') as unknown as Uint8Array;
  }

  /** Produce the final PDF as a Blob URL alternative (used by exporter). */
  toBlob(): Blob {
    return this.doc.output('blob');
  }

  // --- internals -----------------------------------------------------------

  /**
   * Convert the abstract command list into concrete subpaths whose points are
   * already in page space. Beziers are preserved (jsPDF supports cubic curves).
   */
  private flattenToSegments(commands: readonly PathCommand[]): TransformedSubpath[] {
    const subpaths: TransformedSubpath[] = [];
    let current: TransformedSubpath | null = null;
    let cx = 0;
    let cy = 0;

    const m = this.matrix;
    for (const cmd of commands) {
      switch (cmd.type) {
        case 'moveTo': {
          const p = apply(m, cmd.x, cmd.y);
          current = { start: p, ops: [], closed: false };
          subpaths.push(current);
          cx = cmd.x;
          cy = cmd.y;
          break;
        }
        case 'lineTo': {
          if (current === null) {
            const p0 = apply(m, cmd.x, cmd.y);
            current = { start: p0, ops: [], closed: false };
            subpaths.push(current);
          } else {
            const p = apply(m, cmd.x, cmd.y);
            current.ops.push({ kind: 'l', to: p });
          }
          cx = cmd.x;
          cy = cmd.y;
          break;
        }
        case 'bezierTo': {
          if (current === null) break;
          current.ops.push({
            kind: 'c',
            cp1: apply(m, cmd.cp1x, cmd.cp1y),
            cp2: apply(m, cmd.cp2x, cmd.cp2y),
            to: apply(m, cmd.x, cmd.y),
          });
          cx = cmd.x;
          cy = cmd.y;
          break;
        }
        case 'close':
          if (current !== null) current.closed = true;
          break;
      }
    }
    void cx;
    void cy;
    return subpaths;
  }

  private emitSubpath(sub: TransformedSubpath, style: 'F' | 'S' | 'FD'): void {
    // jsPDF `lines(segments, x, y, scale, style, closed)` — segments are arrays
    // describing relative deltas. [dx,dy] = line; [dx1,dy1,dx2,dy2,dx3,dy3] = bezier.
    const segs: number[][] = [];
    let px = sub.start.x;
    let py = sub.start.y;
    for (const op of sub.ops) {
      if (op.kind === 'l') {
        segs.push([op.to.x - px, op.to.y - py]);
        px = op.to.x;
        py = op.to.y;
      } else {
        segs.push([
          op.cp1.x - px,
          op.cp1.y - py,
          op.cp2.x - px,
          op.cp2.y - py,
          op.to.x - px,
          op.to.y - py,
        ]);
        px = op.to.x;
        py = op.to.y;
      }
    }
    this.doc.lines(segs, sub.start.x, sub.start.y, [1, 1], style, sub.closed);
  }
}

interface TransformedSubpath {
  start: { x: number; y: number };
  ops: SubOp[];
  closed: boolean;
}
type SubOp =
  | { kind: 'l'; to: { x: number; y: number } }
  | { kind: 'c'; cp1: { x: number; y: number }; cp2: { x: number; y: number }; to: { x: number; y: number } };

interface GStateCtor {
  new (opts: { opacity: number }): unknown;
}

function to255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

function averageScale(m: AffineMatrix): number {
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  return (sx + sy) / 2;
}
