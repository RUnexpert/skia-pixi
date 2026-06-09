import { Container, Graphics, Sprite, type DisplayObject } from 'pixi.js-legacy';
import type { ISurface2D } from '../core/surface';
import { TransformApplier } from './TransformApplier';
import { GraphicsRenderer } from './GraphicsRenderer';
import { SpriteRenderer } from './SpriteRenderer';

/**
 * Recursively walks a `PIXI.Container` tree and draws each node onto a surface.
 *
 * Traversal contract (the core invariant of the whole adapter):
 *   for each node:
 *     surface.save()
 *     surface.concat(localTransform(node))   // node-local transform
 *     draw the node itself (Graphics/Sprite)
 *     recurse into children (which see the accumulated world transform)
 *     surface.restore()
 *
 * Because save/concat/restore are paired and the surface owns the matrix stack,
 * nested containers compose exactly, and both the Skia and PDF surfaces receive
 * identical world transforms. Invisible nodes (`visible === false` or
 * `worldAlpha === 0`) are skipped along with their subtrees, matching Pixi's own
 * culling semantics.
 */
export class PixiNodeVisitor {
  private readonly graphicsRenderer = new GraphicsRenderer();

  constructor(private readonly spriteRenderer: SpriteRenderer) {}

  /** Entry point: render a whole tree rooted at `root`. */
  render(surface: ISurface2D, root: Container): void {
    this.visit(surface, root);
  }

  private visit(surface: ISurface2D, node: DisplayObject): void {
    if (!node.visible || node.worldAlpha <= 0) return;

    surface.save();
    try {
      TransformApplier.apply(surface, node);

      if (node instanceof Graphics) {
        this.graphicsRenderer.render(surface, node);
      } else if (node instanceof Sprite) {
        this.spriteRenderer.render(surface, node);
      }

      // A Graphics/Sprite can also be a Container with children in Pixi.
      if (node instanceof Container) {
        const children = node.children;
        for (const child of children) {
          this.visit(surface, child);
        }
      }
    } finally {
      surface.restore();
    }
  }
}
