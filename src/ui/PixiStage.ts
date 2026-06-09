import { Application, Container } from 'pixi.js-legacy';

/**
 * Thin wrapper around a `PIXI.Application` configured exactly as the spec
 * requires: pixi.js-legacy 7.2.4 with `forceCanvas: true` (Canvas2D renderer,
 * never WebGL). This is the *reference* Pixi rendering shown side-by-side with
 * our custom Skia rendering of the same scene graph.
 */
export class PixiStage {
  readonly app: Application;

  constructor(host: HTMLElement, width: number, height: number) {
    this.app = new Application({
      width,
      height,
      backgroundColor: 0x0a0d12,
      antialias: true,
      forceCanvas: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    // app.view is the HTMLCanvasElement in the canvas renderer.
    host.appendChild(this.app.view as HTMLCanvasElement);
  }

  get canvas(): HTMLCanvasElement {
    return this.app.view as HTMLCanvasElement;
  }

  /** Swap the stage's root container to mirror the active scene. */
  setRoot(root: Container): void {
    this.app.stage.removeChildren();
    this.app.stage.addChild(root);
  }

  dispose(): void {
    this.app.destroy(true, { children: false, texture: false, baseTexture: false });
  }
}
