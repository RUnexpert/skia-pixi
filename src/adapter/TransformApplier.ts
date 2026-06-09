import type { DisplayObject } from 'pixi.js-legacy';
import type { ISurface2D } from '../core/surface';
import type { AffineMatrix } from '../core/types';

/**
 * Bridges a Pixi node's *local* transform onto a surface's matrix stack.
 *
 * We deliberately use each node's **local** transform and let the surface's
 * own save/concat/restore accumulate the world transform. This is more robust
 * than reading `worldTransform` directly because:
 *   - It composes correctly for nested containers regardless of when Pixi last
 *     ran its own transform update.
 *   - It keeps a single source of truth for "current world transform" (the
 *     surface matrix stack), which both backends share.
 *
 * Pixi exposes the local matrix on `transform.localTransform`. We read its 6
 * affine components straight across — identical convention to our AffineMatrix.
 */
export class TransformApplier {
  /** Read the node's up-to-date local transform as an AffineMatrix. */
  static localOf(node: DisplayObject): AffineMatrix {
    // Ensure the local transform reflects current position/rotation/scale/pivot.
    node.transform.updateLocalTransform();
    const m = node.transform.localTransform;
    return { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty };
  }

  /** Push the node's local transform onto the surface (caller saves/restores). */
  static apply(surface: ISurface2D, node: DisplayObject): void {
    surface.concat(TransformApplier.localOf(node));
  }
}
