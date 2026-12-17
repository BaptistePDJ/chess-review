import { Injectable, signal } from '@angular/core';

export const BOARD_THEMES = [
  { id: 'wood', label: 'Bois' },
  { id: 'green', label: 'Vert' },
  { id: 'blue', label: 'Bleu' },
  { id: 'slate', label: 'Ardoise' },
  { id: 'sand', label: 'Sable' },
] as const;
export type BoardTheme = (typeof BOARD_THEMES)[number]['id'];

const KEY = 'chess-review:board-theme';

/** Couleurs de l'échiquier : une classe `board-<thème>` sur <body>, mémorisée. */
@Injectable({ providedIn: 'root' })
export class BoardThemeService {
  readonly theme = signal<BoardTheme>(this.read());

  constructor() {
    this.apply();
  }

  set(t: BoardTheme): void {
    this.theme.set(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* stockage indisponible */
    }
    this.apply();
  }

  private apply(): void {
    const body = globalThis.document?.body;
    if (!body) return;
    for (const t of BOARD_THEMES) body.classList.toggle(`board-${t.id}`, t.id === this.theme());
  }

  private read(): BoardTheme {
    try {
      const v = localStorage.getItem(KEY);
      return BOARD_THEMES.some((t) => t.id === v) ? (v as BoardTheme) : 'wood';
    } catch {
      return 'wood';
    }
  }
}
