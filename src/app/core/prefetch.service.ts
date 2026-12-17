import { Injectable, inject, signal } from '@angular/core';
import { ChessComGame } from './models';
import { ReviewService } from './review.service';

const KEY = 'chess-review:prefetch';
const DEPTH_KEY = 'chess-review:depth';

function readDepth(): number {
  const d = parseInt(globalThis.localStorage?.getItem(DEPTH_KEY) ?? '', 10);
  return [12, 14, 16, 18, 20].includes(d) ? d : 16;
}

/**
 * Pré-analyse en arrière-plan de la dernière partie jouée (moins de 48 h) : quand on l'ouvre, le bilan est instantané.
 * Annulée dès qu'un bilan s'ouvre (les positions déjà évaluées restent en mémoire et servent quand même).
 */
@Injectable({ providedIn: 'root' })
export class PrefetchService {
  private reviews = inject(ReviewService);
  private ctrl?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;

  enabled = signal(this.read());
  /** Partie en cours de pré-analyse (URL). */
  running = signal<string | null>(null);

  setEnabled(on: boolean): void {
    this.enabled.set(on);
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      /* stockage indisponible */
    }
    if (!on) this.cancel();
  }

  /** Lance (après un court délai) la pré-analyse de la partie la plus récente si elle n'est pas déjà en cache. */
  schedule(games: ChessComGame[], onDone: () => void, delay = 2500): void {
    this.cancel();
    if (!this.enabled()) return;
    const g = games[0];
    const depth = readDepth();
    if (!g?.pgn || g.end_time * 1000 < Date.now() - 48 * 3600_000 || this.reviews.hasCached(g.url, depth)) return;
    const ctrl = (this.ctrl = new AbortController());
    this.timer = setTimeout(async () => {
      if (ctrl.signal.aborted || document.hidden) return;
      this.running.set(g.url);
      try {
        await this.reviews.analyze(g.pgn, depth, () => {}, ctrl.signal, g.url);
        if (!ctrl.signal.aborted) onDone();
      } catch {
        /* annulée ou moteur indisponible : le bilan se fera à l'ouverture */
      } finally {
        if (this.ctrl === ctrl) this.running.set(null);
      }
    }, delay);
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.ctrl?.abort();
    this.ctrl = undefined;
    this.running.set(null);
  }

  private read(): boolean {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true;
    }
  }
}
