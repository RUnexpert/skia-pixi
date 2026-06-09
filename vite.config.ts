import { defineConfig } from 'vite';

/**
 * Vite configuration.
 *
 * Notes specific to CanvasKit:
 *  - `canvaskit-wasm` ships a `.wasm` binary that must be served with the
 *    `application/wasm` MIME type. Vite's dev server and the static `public/`
 *    copy both handle this automatically, so we only need to make sure the
 *    `.wasm` is reachable. We copy it into `public/` via a small postinstall-free
 *    runtime locate (see CanvasKitFactory) using `locateFile`.
 *  - `exclude` keeps Vite's dep-optimizer from trying to pre-bundle the wasm glue,
 *    which otherwise breaks the emscripten module loader.
 */
export default defineConfig({
  base: './',
  optimizeDeps: {
    // Pre-bundle the UMD CanvasKit glue so esbuild applies CommonJS→ESM
    // interop and a `import * as ck` namespace becomes usable. (If this is
    // *excluded*, Vite serves the raw UMD file which exposes no ESM default
    // export and the loader throws "does not provide an export named default".)
    include: ['canvaskit-wasm'],
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: {
    port: 5173,
    fs: {
      // Allow serving the wasm file out of node_modules during dev.
      allow: ['..'],
    },
  },
});
