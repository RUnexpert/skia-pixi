import type { ImageData } from '../core/types';

/**
 * Loads PNGs once and hands out backend-neutral {@link ImageData}.
 *
 * We keep both the *encoded* bytes (for lossless bitmap embedding in PDF and
 * native Skia decode) and the decoded RGBA pixels (available if a backend ever
 * needs raw access). Results are cached by URL so a sprite that appears in many
 * scenes is fetched and decoded exactly once.
 */
export class ImageStore {
  private readonly cache = new Map<string, Promise<ImageData>>();

  load(url: string): Promise<ImageData> {
    const existing = this.cache.get(url);
    if (existing !== undefined) return existing;
    const job = this.fetchAndDecode(url);
    this.cache.set(url, job);
    return job;
  }

  /** Synchronous accessor for an already-loaded image (throws if missing). */
  async get(url: string): Promise<ImageData> {
    return this.load(url);
  }

  dispose(): void {
    this.cache.clear();
  }

  private async fetchAndDecode(url: string): Promise<ImageData> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ImageStore: failed to fetch ${url} (${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());

    const bitmap = await createImageBitmap(new Blob([buf], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('ImageStore: 2D context unavailable');
    ctx.drawImage(bitmap, 0, 0);
    const raw = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close();

    return {
      width: canvas.width,
      height: canvas.height,
      pixels: new Uint8Array(raw.data.buffer.slice(0)),
      encoded: buf,
    };
  }
}
