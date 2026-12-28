import { Injectable, signal } from '@angular/core';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';

interface ShareTargetPlugin {
  addListener(event: 'image', fn: (e: { path?: string }) => void): Promise<PluginListenerHandle>;
}

/** Image reçue d'une autre appli ; `blob` est nul si elle n'a pas pu être lue. */
export interface SharedImage { blob: Blob | null }

/** Images envoyées à l'appli par le menu « Partager » d'Android (côté natif : ShareTargetPlugin.java). */
@Injectable({ providedIn: 'root' })
export class ShareTargetService {
  image = signal<SharedImage | null>(null);
  private last = 0;

  init(): void {
    if (Capacitor.getPlatform() !== 'android') return;
    void registerPlugin<ShareTargetPlugin>('ShareTarget').addListener('image', (e) => void this.receive(e.path));
  }

  private async receive(path?: string): Promise<void> {
    const n = ++this.last;
    let blob: Blob | null = null;
    try {
      const res = path ? await fetch(Capacitor.convertFileSrc(path)) : null;
      if (res?.ok) blob = await res.blob();
    } catch {
      /* image illisible : l'écran de scan le dit */
    }
    if (n === this.last) this.image.set({ blob });
  }
}
