import type { Container, Sprite } from 'pixi.js-legacy';
import { PixiNodeVisitor } from '../adapter/PixiNodeVisitor';
import { SpriteRenderer } from '../adapter/SpriteRenderer';
import type { ImageData } from '../core/types';
import { PdfSurface } from './PdfSurface';

/**
 * Exports a `PIXI.Container` to a PDF using the SAME traversal/visitor that
 * drives the on-screen Skia renderer — only the surface differs.
 *
 * The result satisfies the spec:
 *   - Graphics become real PDF vector paths (PdfSurface.drawShape).
 *   - Sprites become embedded bitmaps (PdfSurface.drawImage).
 *
 * Reusing the visitor is the key engineering decision: it guarantees the PDF is
 * a faithful copy of the screen, with zero duplicated scene-walking logic.
 */
export class PdfExporter {
  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  /** Build the PDF document for `root` and trigger a browser download. */
  export(
    root: Container,
    resolveSprite: (sprite: Sprite) => ImageData | null,
    filename = 'scene.pdf',
  ): void {
    const surface = new PdfSurface(this.width, this.height);
    surface.clear({ r: 1, g: 1, b: 1, a: 1 });

    const spriteRenderer = new SpriteRenderer(resolveSprite);
    const visitor = new PixiNodeVisitor(spriteRenderer);
    visitor.render(surface, root);

    const blob = surface.toBlob();
    this.download(blob, filename);
  }

  private download(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke on the next tick so the click has been dispatched.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
