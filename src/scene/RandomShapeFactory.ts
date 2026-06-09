import { Graphics, LINE_CAP, LINE_JOIN } from 'pixi.js-legacy';

/** Bounds in which random shapes are generated. */
export interface ShapeBounds {
  readonly width: number;
  readonly height: number;
}

/**
 * Produces randomized `PIXI.Graphics` primitives: lines, rectangles, ellipses.
 * Each generated Graphics has a randomized transform (position/rotation/scale)
 * so the translate/rotate/scale paths are exercised end-to-end.
 */
export class RandomShapeFactory {
  constructor(private readonly bounds: ShapeBounds) {}

  create(): Graphics {
    const kind = Math.floor(this.rand(0, 3));
    switch (kind) {
      case 0:
        return this.line();
      case 1:
        return this.rect();
      default:
        return this.ellipse();
    }
  }

  private line(): Graphics {
    const g = new Graphics();
    const color = this.color();
    g.lineStyle({ width: this.rand(2, 8), color, alpha: 1, cap: LINE_CAP.ROUND, join: LINE_JOIN.ROUND });
    const segments = Math.floor(this.rand(2, 6));
    g.moveTo(this.rand(0, 120), this.rand(0, 120));
    for (let i = 0; i < segments; i++) {
      g.lineTo(this.rand(-80, 200), this.rand(-80, 200));
    }
    this.placeRandomly(g);
    return g;
  }

  private rect(): Graphics {
    const g = new Graphics();
    g.lineStyle({ width: this.rand(1, 5), color: this.color(), alpha: 1 });
    g.beginFill(this.color(), this.rand(0.3, 0.9));
    g.drawRect(0, 0, this.rand(40, 160), this.rand(40, 160));
    g.endFill();
    this.placeRandomly(g);
    return g;
  }

  private ellipse(): Graphics {
    const g = new Graphics();
    g.lineStyle({ width: this.rand(1, 5), color: this.color(), alpha: 1 });
    g.beginFill(this.color(), this.rand(0.3, 0.9));
    g.drawEllipse(0, 0, this.rand(30, 90), this.rand(20, 70));
    g.endFill();
    this.placeRandomly(g);
    return g;
  }

  /** Apply a random translate / rotate / scale to the node. */
  private placeRandomly(g: Graphics): void {
    g.position.set(this.rand(40, this.bounds.width - 40), this.rand(40, this.bounds.height - 40));
    g.rotation = this.rand(0, Math.PI * 2);
    const s = this.rand(0.6, 1.4);
    g.scale.set(s, s * this.rand(0.8, 1.2));
  }

  private color(): number {
    return Math.floor(Math.random() * 0xffffff);
  }

  private rand(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }
}
