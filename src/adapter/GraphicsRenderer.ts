import { Graphics, SHAPES, type IShape } from 'pixi.js-legacy';
import type { ISurface2D } from '../core/surface';
import type {
  FillStyle,
  PathCommand,
  RGBA,
  StrokeStyle,
  VectorShape,
} from '../core/types';

/**
 * Extracts vector geometry from a `PIXI.Graphics` and replays it onto a surface
 * as backend-neutral {@link VectorShape}s.
 *
 * How Pixi 7 stores geometry
 * --------------------------
 * Every `beginFill()/drawX()/endFill()` (and `lineStyle()/moveTo()/lineTo()`)
 * call pushes a `GraphicsData` entry into `graphics.geometry.graphicsData`.
 * Each entry carries:
 *   - `shape`     : one of Rectangle | Circle | Ellipse | Polygon | RoundedRectangle
 *   - `fillStyle` : { visible, color, alpha }
 *   - `lineStyle` : { visible, color, alpha, width, cap, join }
 *
 * We translate each primitive into an explicit command list so the *same*
 * geometry renders as vector paths on both the Skia and PDF backends. Ellipses
 * and circles are emitted as 4 cubic-bezier arcs (the standard kappa
 * approximation) so they remain true vectors in the PDF.
 *
 * `moveTo/lineTo` sequences land in a `Polygon` shape (Pixi batches an open or
 * closed point list), so freehand line art is handled by the polygon branch.
 */
export class GraphicsRenderer {
  /** Kappa constant for approximating a quarter ellipse arc with a cubic bezier. */
  private static readonly KAPPA = 0.5522847498307936;

  render(surface: ISurface2D, graphics: Graphics): void {
    // Access the internal geometry list. The field is part of Pixi's public
    // runtime shape even though it is not richly typed; we narrow it safely.
    const data = graphics.geometry.graphicsData;
    const worldAlpha = graphics.worldAlpha;

    for (const entry of data) {
      const shape = this.shapeToCommands(entry.shape);
      if (shape.length === 0) continue;

      const fill = this.readFill(entry, worldAlpha);
      const stroke = this.readStroke(entry, worldAlpha);
      if (fill === null && stroke === null) continue;

      const vector: VectorShape = { commands: shape, fill, stroke };
      surface.drawShape(vector);
    }
  }

  // --- primitive → command list -------------------------------------------

  private shapeToCommands(shape: IShape): PathCommand[] {
    switch (shape.type) {
      case SHAPES.RECT:
        return this.rect(shape.x, shape.y, shape.width, shape.height);
      case SHAPES.CIRC:
        return this.ellipse(shape.x, shape.y, shape.radius, shape.radius);
      case SHAPES.ELIP:
        return this.ellipse(shape.x, shape.y, shape.width, shape.height);
      case SHAPES.RREC:
        return this.roundedRect(shape.x, shape.y, shape.width, shape.height, shape.radius);
      case SHAPES.POLY:
        return this.polygon(shape.points, shape.closeStroke);
      default:
        return [];
    }
  }

  private rect(x: number, y: number, w: number, h: number): PathCommand[] {
    return [
      { type: 'moveTo', x, y },
      { type: 'lineTo', x: x + w, y },
      { type: 'lineTo', x: x + w, y: y + h },
      { type: 'lineTo', x, y: y + h },
      { type: 'close' },
    ];
  }

  private roundedRect(x: number, y: number, w: number, h: number, r: number): PathCommand[] {
    const radius = Math.min(r, w / 2, h / 2);
    const k = GraphicsRenderer.KAPPA * radius;
    const x2 = x + w;
    const y2 = y + h;
    return [
      { type: 'moveTo', x: x + radius, y },
      { type: 'lineTo', x: x2 - radius, y },
      { type: 'bezierTo', cp1x: x2 - radius + k, cp1y: y, cp2x: x2, cp2y: y + radius - k, x: x2, y: y + radius },
      { type: 'lineTo', x: x2, y: y2 - radius },
      { type: 'bezierTo', cp1x: x2, cp1y: y2 - radius + k, cp2x: x2 - radius + k, cp2y: y2, x: x2 - radius, y: y2 },
      { type: 'lineTo', x: x + radius, y: y2 },
      { type: 'bezierTo', cp1x: x + radius - k, cp1y: y2, cp2x: x, cp2y: y2 - radius + k, x, y: y2 - radius },
      { type: 'lineTo', x, y: y + radius },
      { type: 'bezierTo', cp1x: x, cp1y: y + radius - k, cp2x: x + radius - k, cp2y: y, x: x + radius, y },
      { type: 'close' },
    ];
  }

  /** Ellipse centered at (cx, cy) with radii (rx, ry) as 4 cubic beziers. */
  private ellipse(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
    const ox = GraphicsRenderer.KAPPA * rx;
    const oy = GraphicsRenderer.KAPPA * ry;
    return [
      { type: 'moveTo', x: cx - rx, y: cy },
      { type: 'bezierTo', cp1x: cx - rx, cp1y: cy - oy, cp2x: cx - ox, cp2y: cy - ry, x: cx, y: cy - ry },
      { type: 'bezierTo', cp1x: cx + ox, cp1y: cy - ry, cp2x: cx + rx, cp2y: cy - oy, x: cx + rx, y: cy },
      { type: 'bezierTo', cp1x: cx + rx, cp1y: cy + oy, cp2x: cx + ox, cp2y: cy + ry, x: cx, y: cy + ry },
      { type: 'bezierTo', cp1x: cx - ox, cp1y: cy + ry, cp2x: cx - rx, cp2y: cy + oy, x: cx - rx, y: cy },
      { type: 'close' },
    ];
  }

  /** Polygon / polyline. `points` is a flat [x0,y0,x1,y1,…] list. */
  private polygon(points: number[], closeStroke: boolean): PathCommand[] {
    if (points.length < 4) return [];
    const cmds: PathCommand[] = [];
    const x0 = points[0];
    const y0 = points[1];
    if (x0 === undefined || y0 === undefined) return [];
    cmds.push({ type: 'moveTo', x: x0, y: y0 });
    for (let i = 2; i + 1 < points.length; i += 2) {
      const px = points[i];
      const py = points[i + 1];
      if (px === undefined || py === undefined) continue;
      cmds.push({ type: 'lineTo', x: px, y: py });
    }
    if (closeStroke) cmds.push({ type: 'close' });
    return cmds;
  }

  // --- style extraction ----------------------------------------------------

  private readFill(entry: GraphicsDataLike, worldAlpha: number): FillStyle | null {
    const fs = entry.fillStyle;
    if (fs === undefined || !fs.visible) return null;
    return { color: this.toRGBA(fs.color, fs.alpha * worldAlpha) };
  }

  private readStroke(entry: GraphicsDataLike, worldAlpha: number): StrokeStyle | null {
    const ls = entry.lineStyle;
    if (ls === undefined || !ls.visible || ls.width <= 0) return null;
    return {
      color: this.toRGBA(ls.color, ls.alpha * worldAlpha),
      width: ls.width,
      cap: this.mapCap(ls.cap),
      join: this.mapJoin(ls.join),
    };
  }

  /** Pixi colors are 24-bit RGB integers (0xRRGGBB). */
  private toRGBA(color: number, alpha: number): RGBA {
    return {
      r: ((color >> 16) & 0xff) / 255,
      g: ((color >> 8) & 0xff) / 255,
      b: (color & 0xff) / 255,
      a: Math.max(0, Math.min(1, alpha)),
    };
  }

  private mapCap(cap: number | string | undefined): StrokeStyle['cap'] {
    if (cap === 'round' || cap === 1) return 'round';
    if (cap === 'square' || cap === 2) return 'square';
    return 'butt';
  }

  private mapJoin(join: number | string | undefined): StrokeStyle['join'] {
    if (join === 'round' || join === 1) return 'round';
    if (join === 'bevel' || join === 2) return 'bevel';
    return 'miter';
  }
}

/** Structural shape of a Pixi GraphicsData entry we rely on. */
interface GraphicsDataLike {
  readonly fillStyle?: { visible: boolean; color: number; alpha: number };
  readonly lineStyle?: {
    visible: boolean;
    color: number;
    alpha: number;
    width: number;
    cap?: number | string;
    join?: number | string;
  };
}
