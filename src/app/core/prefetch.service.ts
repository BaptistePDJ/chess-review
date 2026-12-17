import { Injectable, inject, signal } from '@angular/core';
import { ChessComGame, outcomeFor } from './models';
import { NotifyService } from './notify.service';
import { OpeningBookService } from './opening-book.service';
import { ReviewService } from './review.service';
import { StatsService } from './stats.service';

const KEY = 'chess-review:prefetch';
const DEPTH_KEY = 'chess-review:depth';

function readDepth(): number {
  const d = parseInt(globalThis.localStorage?.getItem(DEPTH_KEY) ?? '', 10);
  return [12, 14, 16, 18, 20].includes(d) ? d : 16;
}

const MAX_GAMES = 3;

/**
 * Pré-analyse en arrière-plan des dernières parties jouées (jusqu'à 3, de moins de 48 h) : quand on les ouvre, le bilan
 * est instantané, et l'onglet Progrès les compte déjà. Annulée dès qu'un bilan s'ouvre (les positions déjà évaluées
 * restent en mémoire et servent quand même). Continue si l'appli passe en arrière-plan, et prévient alors par une
 * notification quand un bilan est prêt.
 */
@Injectable({ providedIn: 'root' })
export class PrefetchService {
  private reviews = inject(ReviewService);
  private stats = inject(StatsService);
  private book = inject(OpeningBookService);
  private notify = inject(NotifyService);
  private ctrl?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private gen = 0;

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

  /** Lance (après un court délai) la pré-analyse des parties récentes qui ne sont pas déjà en cache. */
  async schedule(games: ChessComGame[], username: string, onDone: () => void, delay = 2500): Promise<void> {
    this.cancel();
    if (!this.enabled()) return;
    const gen = ++this.gen;
    await this.reviews.cacheReady();
    if (gen !== this.gen) return; // annulée ou replanifiée entre-temps
    const depth = readDepth();
    const since = Date.now() - 48 * 3600_000;
    const todo = games
      .slice(0, 10)
      .filter((g) => g.pgn && g.end_time * 1000 >= since && !this.reviews.hasCached(g.url, depth))
      .slice(0, MAX_GAMES);
    if (!todo.length) return;
    const ctrl = (this.ctrl = new AbortController());
    this.timer = setTimeout(async () => {
      for (const g of todo) {
        if (ctrl.signal.aborted) break;
        this.running.set(g.url);
        try {
          const r = await this.reviews.analyze(g.pgn, depth, () => {}, ctrl.signal, g.url);
          if (ctrl.signal.aborted) break;
          // Statistiques de l'onglet Progrès (ouverture reconnue si le livre est chargé).
          await this.book.load().catch(() => {});
          const id = this.book.ready() ? this.book.identify(r.fens) : null;
          const me = username.toLowerCase();
          const side = g.white.username.toLowerCase() === me ? 'w' : g.black.username.toLowerCase() === me ? 'b' : null;
          if (side) {
            this.stats.record(g, r, username, depth, id?.entry.family, id?.ply);
            const opp = side === 'w' ? g.black.username : g.white.username;
            const res = { win: 'Victoire', draw: 'Nulle', loss: 'Défaite' }[outcomeFor(g, me)];
            void this.notify.send(`Bilan prêt : ${res.toLowerCase()} contre ${opp}`, `Ta précision : ${Math.round(r.accuracy[side])} %. Touche pour voir le bilan.`, { url: g.url });
          }
          onDone();
        } catch {
          break; // annulée ou moteur indisponible : le bilan se fera à l'ouverture
        }
      }
      if (this.ctrl === ctrl) this.running.set(null);
    }, delay);
  }

  cancel(): void {
    this.gen++;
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
