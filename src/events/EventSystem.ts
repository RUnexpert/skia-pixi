import { Container, type DisplayObject } from 'pixi.js-legacy';
import { TransformApplier } from '../adapter/TransformApplier';
import { invert, multiply, IDENTITY } from '../utils/matrix';
import type { AffineMatrix } from '../core/types';

export type PointerPhase = 'down' | 'up';

export interface PointerHit {
  readonly phase: PointerPhase;
  /** Scene-space coordinates (logical pixels). */
  readonly x: number;
  readonly y: number;
  /** The top-most display object under the pointer, or null. */
  readonly target: DisplayObject | null;
  /** Which canvas the event originated from. */
  readonly source: 'pixi' | 'skia';
}

export type PointerListener = (hit: PointerHit) => void;

/**
 * Unified pointer event system that works for BOTH the Pixi canvas and the
 * Skia canvas.
 *
 * Pixi's own interaction manager only knows about the Pixi canvas, and the Skia
 * canvas is a plain `<canvas>` Pixi has never heard of. So instead of relying
 * on Pixi interaction we implement a single, backend-neutral hit-tester:
 *
 *   1. Listen for native pointerdown/pointerup on each canvas element.
 *   2. Map client coordinates → scene coordinates (account for CSS scaling).
 *   3. Walk the active scene tree top-to-bottom (reverse z-order), inverting
 *      each node's accumulated world transform to test the point against the
 *      node's local bounds.
 *
 * Because both canvases render the same scene at the same logical size, the
 * exact same hit-test serves both — only the source label differs.
 */
export class EventSystem {
  private root: Container | null = null;
  private readonly listeners = new Set<PointerListener>();
  private readonly disposers: Array<() => void> = [];

  constructor(
    pixiCanvas: HTMLCanvasElement,
    skiaCanvas: HTMLCanvasElement,
    private readonly logicalWidth: number,
    private readonly logicalHeight: number,
  ) {
    this.bind(pixiCanvas, 'pixi');
    this.bind(skiaCanvas, 'skia');
  }

  setRoot(root: Container): void {
    this.root = root;
  }

  on(listener: PointerListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.listeners.clear();
  }

  // --- binding -------------------------------------------------------------

  private bind(canvas: HTMLCanvasElement, source: 'pixi' | 'skia'): void {
    const onDown = (e: PointerEvent): void => this.handle(e, 'down', canvas, source);
    const onUp = (e: PointerEvent): void => this.handle(e, 'up', canvas, source);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    this.disposers.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
    });
  }

  private handle(
    e: PointerEvent,
    phase: PointerPhase,
    canvas: HTMLCanvasElement,
    source: 'pixi' | 'skia',
  ): void {
    const { x, y } = this.toScene(e, canvas);
    const target = this.root !== null ? this.hitTest(this.root, x, y) : null;
    const hit: PointerHit = { phase, x, y, target, source };
    for (const l of this.listeners) l(hit);
  }

  /** Map a client pointer position to logical scene coordinates. */
  private toScene(e: PointerEvent, canvas: HTMLCanvasElement): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    // CSS size may differ from logical size; scale accordingly.
    const sx = this.logicalWidth / rect.width;
    const sy = this.logicalHeight / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  // --- hit testing ---------------------------------------------------------

  /**
   * Top-most hit test. Iterates children back-to-front (Pixi draws front-most
   * last) so the first match in reverse is the visually top-most node.
   */
  private hitTest(root: Container, x: number, y: number): DisplayObject | null {
    return this.recurse(root, IDENTITY, x, y);
  }

  private recurse(
    node: DisplayObject,
    parentWorld: AffineMatrix,
    x: number,
    y: number,
  ): DisplayObject | null {
    if (!node.visible || node.worldAlpha <= 0) return null;

    const world = multiply(parentWorld, TransformApplier.localOf(node));

    if (node instanceof Container && node.children.length > 0) {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child === undefined) continue;
        const found = this.recurse(child, world, x, y);
        if (found !== null) return found;
      }
    }

    if (this.pointInNode(node, world, x, y)) return node;
    return null;
  }

  /** Test a scene-space point against a node's local AABB, inverse-transformed. */
  private pointInNode(node: DisplayObject, world: AffineMatrix, x: number, y: number): boolean {
    const bounds = this.localBounds(node);
    if (bounds === null) return false;
    const inv = invert(world);
    if (inv === null) return false;
    const lx = inv.a * x + inv.c * y + inv.tx;
    const ly = inv.b * x + inv.d * y + inv.ty;
    return (
      lx >= bounds.minX && lx <= bounds.maxX && ly >= bounds.minY && ly <= bounds.maxY
    );
  }

  /** Local-space axis-aligned bounds of a node, or null if it has none. */
  private localBounds(
    node: DisplayObject,
  ): { minX: number; minY: number; maxX: number; maxY: number } | null {
    // getLocalBounds is reliable across Graphics and Sprite in pixi-legacy.
    const b = node.getLocalBounds();
    if (b.width <= 0 || b.height <= 0) return null;
    return { minX: b.x, minY: b.y, maxX: b.x + b.width, maxY: b.y + b.height };
  }
}
