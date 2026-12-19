import { Injectable, signal } from '@angular/core';

export const BOARD_THEMES = [
  { id: 'violet', label: 'Violet' },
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
      return BOARD_THEMES.some((t) => t.id === v) ? (v as BoardTheme) : 'violet';
    } catch {
      return 'violet';
    }
  }
}

export type UiTheme = 'auto' | 'light' | 'dark';
const UI_KEY = 'chess-review:ui-theme';

/** Apparence de l'appli : sombre (par défaut), claire, ou selon le réglage du téléphone. Classe `ui-light` sur <body>. */
@Injectable({ providedIn: 'root' })
export class UiThemeService {
  readonly mode = signal<UiTheme>(this.read());
  private media = globalThis.matchMedia?.('(prefers-color-scheme: light)');

  constructor() {
    this.media?.addEventListener?.('change', () => this.apply());
    this.apply();
  }

  /** Fait défiler auto → clair → sombre. */
  cycle(): void {
    this.set(this.mode() === 'auto' ? 'light' : this.mode() === 'light' ? 'dark' : 'auto');
  }

  set(next: UiTheme): void {
    this.mode.set(next);
    try {
      localStorage.setItem(UI_KEY, next);
    } catch {
      /* stockage indisponible */
    }
    this.apply();
  }

  isLight(): boolean {
    return this.mode() === 'light' || (this.mode() === 'auto' && !!this.media?.matches);
  }

  private apply(): void {
    const body = globalThis.document?.body;
    if (!body) return;
    const light = this.isLight();
    body.classList.toggle('ui-light', light);
    document.documentElement.classList.toggle('ui-light', light);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f1ff' : '#14112a');
  }

  private read(): UiTheme {
    try {
      const v = localStorage.getItem(UI_KEY);
      return v === 'light' || v === 'auto' ? v : 'dark';
    } catch {
      return 'dark';
    }
  }
}
