/**
 * Builds the toolbar UI imperatively (no framework, per the spec). Exposes
 * typed callbacks and a couple of setters for status text — the bootstrap wires
 * these to the app logic.
 */
export interface ToolbarCallbacks {
  onGenerate(): void;
  onExport(): void;
  onSwitchScene(): void;
}

export class Toolbar {
  private readonly badge: HTMLSpanElement;

  constructor(host: HTMLElement, callbacks: ToolbarCallbacks) {
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = 'Pixi → Skia Adapter';

    const generate = this.button('🎲 Generate random shape', false, callbacks.onGenerate);
    const switchScene = this.button('🔀 Switch scene', false, callbacks.onSwitchScene);
    const exportBtn = this.button('⬇ Export PDF', true, callbacks.onExport);

    const spacer = document.createElement('span');
    spacer.className = 'spacer';

    this.badge = document.createElement('span');
    this.badge.className = 'scene-badge';

    host.append(title, generate, switchScene, spacer, this.badge, exportBtn);
  }

  setSceneLabel(name: string, index: number, total: number): void {
    this.badge.textContent = `Scene ${index + 1}/${total}: ${name}`;
  }

  private button(label: string, primary: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    b.addEventListener('click', onClick);
    return b;
  }
}
