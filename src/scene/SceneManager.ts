import { Container, Graphics, Sprite, Texture } from 'pixi.js-legacy';
import type { ImageData } from '../core/types';
import { ImageStore } from '../adapter/ImageStore';
import { RandomShapeFactory } from './RandomShapeFactory';
import type { Scene } from './Scene';

const SPRITE_URL = '/assets/logo.png';

/**
 * Builds and owns all scenes and exposes the active one. Scene switching is a
 * pure index change; the renderer always draws `current().root`.
 *
 * Three scenes are provided:
 *   1. "Nested transforms" — a deep container hierarchy demonstrating that
 *      translate/rotate/scale compose correctly through nesting.
 *   2. "Sprites + vectors" — mixes PNG sprites (bitmap in PDF) with Graphics
 *      (vector in PDF) to prove the dual output path.
 *   3. "Random playground" — starts sparse; the UI's "Generate" button adds
 *      random lines/rects/ellipses here (and to whichever scene is active).
 */
export class SceneManager {
  private readonly scenes: Scene[] = [];
  private index = 0;

  private constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  static async create(
    width: number,
    height: number,
    images: ImageStore,
  ): Promise<SceneManager> {
    const mgr = new SceneManager(width, height);
    const sprite = await images.load(SPRITE_URL);
    mgr.scenes.push(mgr.buildNestedScene(sprite));
    mgr.scenes.push(mgr.buildMixedScene(sprite));
    mgr.scenes.push(mgr.buildRandomScene());
    return mgr;
  }

  current(): Scene {
    const scene = this.scenes[this.index];
    if (scene === undefined) throw new Error('SceneManager: no active scene');
    return scene;
  }

  count(): number {
    return this.scenes.length;
  }

  activeIndex(): number {
    return this.index;
  }

  next(): Scene {
    this.index = (this.index + 1) % this.scenes.length;
    return this.current();
  }

  dispose(): void {
    for (const s of this.scenes) s.dispose();
    this.scenes.length = 0;
  }

  // --- scene builders ------------------------------------------------------

  /** Scene 1: nested containers, each adding rotation + scale + translation. */
  private buildNestedScene(spriteImage: ImageData): Scene {
    const root = new Container();
    const factory = new RandomShapeFactory({ width: this.width, height: this.height });
    const spriteMap = new WeakMap<Sprite, ImageData>();

    // Build a 4-level spiral of nested containers, each holding a small shape.
    let parent = root;
    for (let depth = 0; depth < 8; depth++) {
      const node = new Container();
      node.position.set(60, 30);
      node.rotation = 0.32;
      node.scale.set(0.92, 0.92);

      const g = new Graphics();
      g.lineStyle({ width: 3, color: 0x4f9dff, alpha: 1 });
      g.beginFill(0x1b2a4a, 0.7);
      g.drawRect(0, 0, 120, 70);
      g.endFill();
      node.addChild(g);

      parent.addChild(node);
      parent = node;
    }

    // Anchor a sprite at the scene origin so the PDF shows a bitmap too.
    const sprite = new Sprite(Texture.from(SPRITE_URL));
    sprite.anchor.set(0.5);
    sprite.position.set(this.width * 0.78, this.height * 0.3);
    sprite.rotation = 0.4;
    spriteMap.set(sprite, spriteImage);
    root.addChild(sprite);

    return this.wrapScene('1 · Nested transforms', root, spriteMap, factory);
  }

  /** Scene 2: a grid of sprites interleaved with vector graphics. */
  private buildMixedScene(spriteImage: ImageData): Scene {
    const root = new Container();
    const factory = new RandomShapeFactory({ width: this.width, height: this.height });
    const spriteMap = new WeakMap<Sprite, ImageData>();

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const x = 90 + col * 150;
        const y = 90 + row * 150;
        if ((row + col) % 2 === 0) {
          const sprite = new Sprite(Texture.from(SPRITE_URL));
          sprite.anchor.set(0.5);
          sprite.position.set(x, y);
          sprite.scale.set(0.7);
          sprite.rotation = (row + col) * 0.2;
          spriteMap.set(sprite, spriteImage);
          root.addChild(sprite);
        } else {
          const g = new Graphics();
          g.lineStyle({ width: 3, color: 0xffc24f, alpha: 1 });
          g.beginFill(0x6a3df0, 0.6);
          g.drawEllipse(0, 0, 46, 32);
          g.endFill();
          g.position.set(x, y);
          root.addChild(g);
        }
      }
    }

    return this.wrapScene('2 · Sprites + vectors', root, spriteMap, factory);
  }

  /** Scene 3: empty playground for randomly generated shapes. */
  private buildRandomScene(): Scene {
    const root = new Container();
    const factory = new RandomShapeFactory({ width: this.width, height: this.height });
    const spriteMap = new WeakMap<Sprite, ImageData>();

    const hint = new Graphics();
    hint.lineStyle({ width: 2, color: 0x33415c, alpha: 1 });
    hint.drawRect(20, 20, this.width - 40, this.height - 40);
    root.addChild(hint);

    return this.wrapScene('3 · Random playground', root, spriteMap, factory);
  }

  private wrapScene(
    name: string,
    root: Container,
    spriteMap: WeakMap<Sprite, ImageData>,
    factory: RandomShapeFactory,
  ): Scene {
    return {
      name,
      root,
      resolveSprite: (sprite: Sprite): ImageData | null => spriteMap.get(sprite) ?? null,
      addRandom: (): void => {
        root.addChild(factory.create());
      },
      dispose: (): void => {
        root.destroy({ children: true, texture: false, baseTexture: false });
      },
    };
  }
}
