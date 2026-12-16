import { Injectable, inject } from '@angular/core';
import { Chess } from 'chess.js';
import { gameAccuracy } from './accuracy';
import { EngineService } from './engine.service';
import { GameReview, MoveClass, PositionEval, ReviewedMove, Side } from './models';

/** Probabilité de gain (0–100) pour les Blancs à partir des centipions (formule Lichess). */
export function winPct(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Seuils de perte d'espérance de gain (échelle 0–1). */
export function classify(loss: number, isBest: boolean): MoveClass {
  if (isBest || loss <= 0.005) return 'best';
  if (loss <= 0.02) return 'excellent';
  if (loss <= 0.05) return 'good';
  if (loss <= 0.1) return 'inaccuracy';
  if (loss <= 0.2) return 'mistake';
  return 'blunder';
}

const clampCp = (cp: number) => Math.max(-1000, Math.min(1000, cp));

const emptyCounts = (): Record<MoveClass, number> => ({
  brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0,
});

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

@Injectable({ providedIn: 'root' })
export class ReviewService {
  private engine = inject(EngineService);
  private cache = new Map<string, PositionEval>();

  async analyze(
    pgn: string,
    depth: number,
    onProgress: (done: number, total: number) => void,
    signal?: AbortSignal,
    cacheKey?: string,
  ): Promise<GameReview> {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const history = chess.history({ verbose: true });
    const fens = [history[0]?.before ?? chess.fen(), ...history.map((m) => m.after)];

    // Les positions sont indépendantes : on les envoie toutes au pool de moteurs (analyse en parallèle).
    const total = fens.length;
    const cached = cacheKey ? this.loadEvals(cacheKey, depth, total) : null;
    let done = 0;
    const evals: PositionEval[] =
      cached ??
      (await Promise.all(
        fens.map(async (fen) => {
          const ev = await this.evaluate(fen, depth, signal);
          onProgress(++done, total);
          return ev;
        }),
      ));
    if (cached) onProgress(total, total);
    else if (cacheKey) this.saveEvals(cacheKey, depth, evals);

    const counts = { w: emptyCounts(), b: emptyCounts() };
    const cpLosses: Record<Side, number[]> = { w: [], b: [] };
    const skipOpening = history.length >= 24 ? 10 : 0;

    const moves: ReviewedMove[] = history.map((m, i) => {
      const uci = m.from + m.to + (m.promotion ?? '');
      const { cls, diff } = this.judge(evals[i], evals[i + 1], m.color, uci, m.before);

      counts[m.color][cls]++;

      // L'ACPL ignore les 5 premiers coups de chaque camp (théorie d'ouverture) sur les parties assez longues.
      if (i >= skipOpening) {
        const sign = m.color === 'w' ? 1 : -1;
        cpLosses[m.color].push(Math.max(0, sign * (clampCp(evals[i].cp) - clampCp(evals[i + 1].cp))));
      }

      return {
        san: m.san, uci, from: m.from, to: m.to, color: m.color,
        fenBefore: m.before, fenAfter: m.after, cls, loss: diff / 100,
        bestUci: evals[i].bestMove, bestSan: this.sanOf(m.before, evals[i].bestMove),
      };
    });

    const avg0 = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
    const acpl = { w: avg0(cpLosses.w), b: avg0(cpLosses.b) };
    return {
      moves, fens, evals, counts, acpl,
      // Précision de partie : algorithme Lichess (moyenne pondérée par la volatilité + moyenne harmonique).
      accuracy: gameAccuracy(evals.map((e) => winPct(e.cp)), history[0]?.color ?? 'w'),
    };
  }

  // --- cache persistant des évaluations d'une partie (rouvrir une partie est alors instantané) ---
  private evalsKey(id: string, depth: number): string {
    return `chess-review:evals:v3:${depth}:${id}`;
  }

  private loadEvals(id: string, depth: number, expected: number): PositionEval[] | null {
    try {
      const raw = localStorage.getItem(this.evalsKey(id, depth));
      const list = raw ? (JSON.parse(raw) as PositionEval[]) : null;
      return list && list.length === expected ? list : null;
    } catch {
      return null;
    }
  }

  private saveEvals(id: string, depth: number, evals: PositionEval[]): void {
    try {
      const key = this.evalsKey(id, depth);
      const compact = evals.map((e) => ({ cp: e.cp, mate: e.mate, bestMove: e.bestMove, depth: e.depth, secondCp: e.secondCp ?? null }));
      localStorage.setItem(key, JSON.stringify(compact));
      // On ne garde que les 40 analyses les plus récentes.
      const indexKey = 'chess-review:evals:index';
      const index = (JSON.parse(localStorage.getItem(indexKey) ?? '[]') as string[]).filter((k) => k !== key);
      index.push(key);
      while (index.length > 40) localStorage.removeItem(index.shift()!);
      localStorage.setItem(indexKey, JSON.stringify(index));
    } catch {
      /* stockage plein ou indisponible : pas de cache */
    }
  }

  /** Évalue une position (mat, nulle et cache gérés ici). Utilisé par l'analyse et l'exploration. */
  async evaluate(fen: string, depth: number, signal?: AbortSignal, multiPv = 2): Promise<PositionEval> {
    const game = new Chess(fen);
    if (game.isCheckmate()) {
      // Le camp au trait est maté.
      return { cp: game.turn() === 'w' ? -10000 : 10000, mate: 0, bestMove: '' };
    }
    if (game.isDraw() || game.isStalemate()) return { cp: 0, mate: null, bestMove: '' };

    const key = `${fen.split(' ').slice(0, 4).join(' ')}|${depth}|${multiPv}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const ev = await this.engine.evaluate(fen, depth, signal, multiPv);
    this.cache.set(key, ev);
    return ev;
  }

  /**
   * Compare l'évaluation avant/après un coup et le classe du point de vue du joueur.
   * - Brillant : coup (quasi) parfait qui sacrifie une pièce, sans que la position soit déjà gagnée.
   * - Grand coup : coup du moteur dont la 2e meilleure option est nettement moins bonne (coup « unique »).
   */
  judge(
    before: PositionEval,
    after: PositionEval,
    color: Side,
    uci: string,
    fenBefore: string,
  ): { cls: MoveClass; diff: number } {
    const mover = (cp: number) => (color === 'w' ? winPct(cp) : 100 - winPct(cp));
    const moverBefore = mover(before.cp);
    const moverAfter = mover(after.cp);
    const diff = Math.max(0, moverBefore - moverAfter); // en points de %
    const isBest = uci === before.bestMove;
    let cls = classify(diff / 100, isBest);

    if (cls === 'best' || cls === 'excellent') {
      if (moverBefore < 85 && moverAfter >= 45 && this.isSacrifice(fenBefore, uci)) {
        cls = 'brilliant';
      } else if (isBest && before.secondCp != null && moverBefore - mover(before.secondCp) >= 15) {
        cls = 'great';
      }
    }
    return { cls, diff };
  }

  /**
   * Heuristique de sacrifice : la pièce jouée (cavalier ou plus) peut être prise et le bilan matériel
   * de l'échange est d'au moins 2 points en défaveur du joueur (pion = 1, mineure = 3, tour = 5, dame = 9).
   */
  private isSacrifice(fenBefore: string, uci: string): boolean {
    try {
      const g = new Chess(fenBefore);
      const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const moved = PIECE_VALUE[mv.piece];
      if (moved < 3) return false;
      const gained = mv.captured ? PIECE_VALUE[mv.captured] : 0;
      let worstLoss = 0;
      for (const cap of g.moves({ verbose: true }).filter((m) => m.to === mv.to && m.captured)) {
        const h = new Chess(g.fen());
        h.move(cap.san);
        const recapture = h.moves({ verbose: true }).some((m) => m.to === mv.to && m.captured);
        worstLoss = Math.max(worstLoss, moved - (recapture ? PIECE_VALUE[cap.piece] : 0));
      }
      return worstLoss - gained >= 2;
    } catch {
      return false;
    }
  }

  sanOf(fen: string, uci: string): string {
    if (!uci) return '';
    try {
      return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
    } catch {
      return '';
    }
  }
}
