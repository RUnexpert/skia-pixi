import { ImageStore } from './adapter/ImageStore';
import { EventSystem, type PointerHit } from './events/EventSystem';
import { PdfExporter } from './pdf/PdfExporter';
import { SkiaRenderer } from './renderer/SkiaRenderer';
import { SceneManager } from './scene/SceneManager';
import { Toolbar } from './ui/Toolbar';
import { PixiStage } from './ui/PixiStage';

/** Logical scene dimensions (device-independent). */
const WIDTH = 640;
const HEIGHT = 480;

/**
 * Application bootstrap. Wires together:
 *   PixiStage (reference) · SkiaRenderer (custom) · SceneManager ·
 *   EventSystem (pointer hit-testing on both canvases) · PdfExporter · Toolbar.
 *
 * All modules are independent and communicate only through typed interfaces,
 * so this file is the single composition root.
 */
async function bootstrap(): Promise<void> {
  const pixiHost = mustGet<HTMLDivElement>('pixi-host');
  const skiaHost = mustGet<HTMLDivElement>('skia-host');
  const toolbarHost = mustGet<HTMLElement>('toolbar');
  const status = mustGet<HTMLElement>('statusbar');

  status.textContent = 'Loading CanvasKit (WASM) …';

  // 1. Reference Pixi app (forceCanvas).
  const pixi = new PixiStage(pixiHost, WIDTH, HEIGHT);

  // 2. Dedicated <canvas> for the Skia surface.
  const skiaCanvas = document.createElement('canvas');
  skiaCanvas.width = WIDTH;
  skiaCanvas.height = HEIGHT;
  skiaHost.appendChild(skiaCanvas);

  // 3. Async resources: CanvasKit + decoded images + scenes.
  const images = new ImageStore();
  const [skia, scenes] = await Promise.all([
    SkiaRenderer.create(skiaCanvas),
    SceneManager.create(WIDTH, HEIGHT, images),
  ]);

  // 4. Event system spanning both canvases.
  const events = new EventSystem(pixi.canvas, skiaCanvas, WIDTH, HEIGHT);

  // 5. PDF exporter.
  const exporter = new PdfExporter(WIDTH, HEIGHT);

  // --- scene application -----------------------------------------------------
  const applyScene = (): void => {
    const scene = scenes.current();
    pixi.setRoot(scene.root);
    skia.setScene(scene.root, scene.resolveSprite.bind(scene));
    events.setRoot(scene.root);
    toolbar.setSceneLabel(scene.name, scenes.activeIndex(), scenes.count());
  };

  // 6. Toolbar wiring.
  const toolbar = new Toolbar(toolbarHost, {
    onGenerate: (): void => {
      scenes.current().addRandom();
    },
    onSwitchScene: (): void => {
      scenes.next();
      applyScene();
    },
    onExport: (): void => {
      const scene = scenes.current();
      status.textContent = 'Exporting PDF …';
      exporter.export(scene.root, scene.resolveSprite.bind(scene), `${slug(scene.name)}.pdf`);
      status.textContent = 'PDF exported (vector Graphics · bitmap Sprites).';
    },
  });

  // 7. Pointer feedback in the status bar.
  events.on((hit: PointerHit): void => {
    const tgt = hit.target ? hit.target.constructor.name : 'none';
    status.textContent =
      `pointer${hit.phase} on ${hit.source} · (${hit.x.toFixed(0)}, ${hit.y.toFixed(0)}) · hit: ${tgt}`;
  });

  applyScene();
  skia.start();
  status.textContent = 'Ready. Generate shapes, switch scenes, export PDF.';

  // 8. Clean teardown on hot-reload / unload.
  const dispose = (): void => {
    skia.dispose();
    events.dispose();
    images.dispose();
    scenes.dispose();
    pixi.dispose();
  };
  window.addEventListener('beforeunload', dispose);
  if (import.meta.hot) import.meta.hot.dispose(dispose);
}

function mustGet<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Bootstrap: #${id} not found`);
  return el as T;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

bootstrap().catch((err: unknown) => {
  const status = document.getElementById('statusbar');
  const message = err instanceof Error ? err.message : String(err);
  if (status !== null) status.textContent = `Fatal: ${message}`;
  console.error(err);
});
