import type { Container, Sprite } from 'pixi.js-legacy';
import type { ImageData } from '../core/types';

/**
 * A Scene owns a `PIXI.Container` (its root) and knows how to resolve any
 * sprites it contains to decoded {@link ImageData}. Keeping sprite→image
 * resolution on the scene (rather than globally) lets each scene manage its own
 * asset lifecycle.
 */
export interface Scene {
  readonly name: string;
  readonly root: Container;

  /** Map a sprite instance to its decoded image, or null if not a known sprite. */
  resolveSprite(sprite: Sprite): ImageData | null;

  /** Add a freshly generated random display object to the scene root. */
  addRandom(): void;

  /** Free Pixi resources (textures/geometry) owned by this scene. */
  dispose(): void;
}
