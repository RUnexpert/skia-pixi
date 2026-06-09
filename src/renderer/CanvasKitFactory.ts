import type { CanvasKit, CanvasKitInitOptions } from 'canvaskit-wasm';
// `canvaskit.js` is a UMD module (module.exports = CanvasKitInit). It has no
// real ESM `export default`, so a `import CanvasKitInit from 'canvaskit-wasm'`
// fails at runtime under Vite's dev server. We import the whole module as a
// namespace and normalize to the callable, which works whether Vite's CJS
// interop exposes it as the module itself or under `.default`.
import * as CanvasKitModule from 'canvaskit-wasm';
// Vite resolves this `?url` import to the served path of the wasm binary that
// ships inside the canvaskit-wasm package. This is the supported, build-safe
// way to locate the binary without copying it manually.
import wasmUrl from 'canvaskit-wasm/bin/canvaskit.wasm?url';

/** Normalize the UMD/ESM-interop shapes to the single init function. */
type InitFn = (opts?: CanvasKitInitOptions) => Promise<CanvasKit>;
const CanvasKitInit: InitFn = ((): InitFn => {
  const mod = CanvasKitModule as unknown as
    | InitFn
    | { default: InitFn };
  return typeof mod === 'function' ? mod : mod.default;
})();

/**
 * Owns the WASM lifecycle for CanvasKit.
 *
 * CanvasKit is a singleton: the emscripten module is large (~6MB) and must only
 * be instantiated once per page. We cache the init promise so concurrent
 * callers share a single instantiation. There is intentionally no "dispose" —
 * the wasm heap lives for the lifetime of the page; individual Skia objects
 * (surfaces, paints, paths, images) are what we must `delete()` explicitly,
 * and that ownership lives in the surface / renderer layer, not here.
 */
export class CanvasKitFactory {
  private static instance: Promise<CanvasKit> | null = null;

  static load(): Promise<CanvasKit> {
    if (this.instance === null) {
      this.instance = CanvasKitInit({ locateFile: () => wasmUrl });
    }
    return this.instance;
  }
}
