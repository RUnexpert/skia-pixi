import type { Sprite } from 'pixi.js-legacy';
import type { ISurface2D } from '../core/surface';
import type { ImageData, Rect } from '../core/types';

/**
 * Renders a `PIXI.Sprite` as a **bitmap** onto a surface.
 *
 * The sprite's own transform (position/rotation/scale/pivot) is already on the
 * surface matrix stack (applied by the visitor via TransformApplier), so here
 * we only need the *local* destination rectangle:
 *
 *   - Pixi applies `anchor` as a fraction of the texture size that shifts the
 *     sprite's origin. The local top-left is therefore
 *       (-anchor.x * width, -anchor.y * height).
 *   - `sprite.width/height` already reflect non-scale sizing, but because the
 *     scale lives in the transform matrix we must use the *texture's* untscaled
 *     frame to avoid double-applying scale. We use `texture.orig` dimensions.
 *
 * Sprites that map to an {@link ImageData} we resolve through a lookup function
 * supplied by the scene (URL → decoded image), keeping this renderer free of
 * any fetch/IO concerns.
 */
export class SpriteRenderer {
  constructor(private readonly resolve: (sprite: Sprite) => ImageData | null) {}

  render(surface: ISurface2D, sprite: Sprite): void {
    const image = this.resolve(sprite);
    if (image === null) return;

    const tex = sprite.texture;
    const w = tex.orig.width;
    const h = tex.orig.height;

    const dst: Rect = {
      x: -sprite.anchor.x * w,
      y: -sprite.anchor.y * h,
      width: w,
      height: h,
    };

    surface.drawImage(image, dst, sprite.worldAlpha);
  }
}
