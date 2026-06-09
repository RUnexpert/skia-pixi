import type { CanvasKit } from 'canvaskit-wasm';
import type { Container, Sprite } from 'pixi.js-legacy';
import { PixiNodeVisitor } from '../adapter/PixiNodeVisitor';
import { SpriteRenderer } from '../adapter/SpriteRenderer';
import type { ImageData } from '../core/types';
import { SkiaSurface } from './SkiaSurface';
import { CanvasKitFactory } from './CanvasKitFactory';

/** Background color used when clearing the Skia surface each frame. */
const BACKGROUND = { r: 0.07, g: 0.09, b: 0.13, a: 1 };

/**
 * Top-level renderer that draws a `PIXI.Container` into an on-screen Skia
 * canvas every animation frame. It owns the SkiaSurface (and therefore the wasm
 * objects) and the visitor; the sprite→image resolver is injected per-frame so
 * the active scene controls asset resolution.
 */
export class SkiaRenderer {
  private readonly surface: SkiaSurface;
  private readonly visitor: PixiNodeVisitor;
  private resolveSprite: (sprite: Sprite) => ImageData | null = () => null;

  private rafId = 0;
  private root: Container | null = null;
  private running = false;

  private constructor(ck: CanvasKit, canvas: HTMLCanvasElement) {
    this.surface = new SkiaSurface(ck, canvas);
    const spriteRenderer = new SpriteRenderer((sprite) => this.resolveSprite(sprite));
    this.visitor = new PixiNodeVisitor(spriteRenderer);
  }

  static async create(canvas: HTMLCanvasElement): Promise<SkiaRenderer> {
    const ck = await CanvasKitFactory.load();
    return new SkiaRenderer(ck, canvas);
  }

  /** Set the tree to render and the resolver used for its sprites. */
  setScene(root: Container, resolveSprite: (sprite: Sprite) => ImageData | null): void {
    this.root = root;
    this.resolveSprite = resolveSprite;
  }

  /** Begin the render loop (idempotent). */
  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = (): void => {
      if (!this.running) return;
      this.renderOnce();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /** Render a single frame immediately. */
  renderOnce(): void {
    if (this.root === null) return;
    this.surface.clear(BACKGROUND);
    this.visitor.render(this.surface, this.root);
    this.surface.flush();
  }

  dispose(): void {
    this.stop();
    this.surface.dispose();
  }
}
