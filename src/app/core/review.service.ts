import { Injectable, inject } from '@angular/core';
import { Chess } from 'chess.js';
import { gameAccuracy } from './accuracy';
import { EngineService, EvalOptions } from './engine.service';
import { EvalStore } from './eval-store';
import { GameReview, MoveClass, PositionEval, ReviewedMove, Side, isFault } from './models';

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

/**
 * Une faute (plus de 10 points de % perdus) est un « coup manqué » dans deux cas (chances de gain du joueur, 0–100) :
 * - l'adversaire venait de se tromper (au moins 10 points offerts), le joueur tenait l'avantage (≥ 60 %) et le laisse
 *   filer, mais sa position n'est ni perdante (≥ 40 %) ni nettement pire qu'avant le cadeau (5 points de tolérance) ;
 * - un mat forcé est manqué, mais la position reste gagnante (≥ 70 %).
 * Perdre un avantage construit de longue date, ou passer d'égal à perdant, reste une erreur ou une gaffe.
 */
export function isMiss(before: number, after: number, previous: number | null, mateMissed: boolean): boolean {
  if (mateMissed && after >= 70) return true;
  return previous !== null && before - previous >= 10 && before >= 60 && after >= 40 && after >= previous - 5;
}

const clampCp = (cp: number) => Math.max(-1000, Math.min(1000, cp));

const emptyCounts = (): Record<MoveClass, number> => ({
  brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, miss: 0, mistake: 0, blunder: 0,
});

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

@Injectable({ providedIn: 'root' })
export class ReviewService {
  private engine = inject(EngineService);
  private store = inject(EvalStore);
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

    const total = fens.length;
    const cached = cacheKey ? await this.loadEvals(cacheKey, depth, total) : null;
    let evals: PositionEval[];
    if (cached) {
      evals = cached;
      onProgress(total, total);
    } else {
      // 1. Toutes les positions en MultiPV 1 (≈ 2× plus rapide que MultiPV 2), par tronçons parcourus à rebours.
      evals = await this.evaluateLine(fens, depth, signal, 1, (done) => onProgress(done, total));
      // 2. « Coups uniques » : seulement là où le joueur a trouvé le coup du moteur, on cherche la meilleure alternative.
      evals = await this.findSecondBest(history, evals, depth, signal);
      if (cacheKey) this.saveEvals(cacheKey, depth, evals);
    }

    const counts = { w: emptyCounts(), b: emptyCounts() };
    const cpLosses: Record<Side, number[]> = { w: [], b: [] };
    const skipOpening = history.length >= 24 ? 10 : 0;

    const moves: ReviewedMove[] = history.map((m, i) => {
      const uci = m.from + m.to + (m.promotion ?? '');
      const { cls, diff } = this.judge(evals[i], evals[i + 1], m.color, uci, m.before, evals[i - 1]);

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

  /**
   * Évalue une suite de positions consécutives d'une partie.
   * La partie est découpée en tronçons (deux par moteur) ; chaque tronçon est parcouru à rebours sur un même moteur :
   * la table de hachage, remplie par la position suivante, accélère la recherche (≈ 30 % de temps en moins mesuré).
   */
  async evaluateLine(
    fens: string[],
    depth: number,
    signal: AbortSignal | undefined,
    multiPv: number,
    onEach?: (done: number) => void,
  ): Promise<PositionEval[]> {
    const out: PositionEval[] = new Array(fens.length);
    const lanes = Math.max(1, Math.min(fens.length, this.engine.maxWorkers() * 2));
    const size = Math.ceil(fens.length / lanes);
    const laneId = Math.random().toString(36).slice(2);
    let done = 0;
    const chunks = Array.from({ length: lanes }, (_, k) => [k * size, Math.min(fens.length, (k + 1) * size)] as const).filter(
      ([a, b]) => a < b,
    );
    await Promise.all(
      chunks.map(async ([a, b], k) => {
        for (let i = b - 1; i >= a; i--) {
          out[i] = await this.evaluate(fens[i], depth, signal, { multiPv, lane: `${laneId}:${k}` });
          onEach?.(++done);
        }
      }),
    );
    return out;
  }

  /**
   * Complète `secondCp` (valeur de la meilleure alternative) pour les positions où le coup joué est celui du moteur,
   * via `go searchmoves` sur les autres coups légaux. Inutile ailleurs : seul un « grand coup » s'en sert.
   */
  private async findSecondBest(
    history: { from: string; to: string; promotion?: string; color: Side; before: string }[],
    evals: PositionEval[],
    depth: number,
    signal?: AbortSignal,
  ): Promise<PositionEval[]> {
    const out = evals.map((e) => ({ ...e, secondCp: e.secondCp ?? null }));
    await Promise.all(
      history.map(async (m, i) => {
        const uci = m.from + m.to + (m.promotion ?? '');
        const before = out[i];
        if (!before.bestMove || before.bestMove !== uci) return;
        const moverBefore = m.color === 'w' ? winPct(before.cp) : 100 - winPct(before.cp);
        if (moverBefore < 15) return; // un « grand coup » exige d'abord une position jouable
        const others = new Chess(m.before)
          .moves({ verbose: true })
          .map((x) => x.from + x.to + (x.promotion ?? ''))
          .filter((u) => u !== uci);
        if (!others.length) return;
        const alt = await this.engine.evaluate(m.before, Math.max(8, depth - 2), signal, { multiPv: 1, searchMoves: others });
        out[i] = { ...before, secondCp: alt.cp };
      }),
    );
    return out;
  }

  // --- cache persistant des évaluations d'une partie (IndexedDB : rouvrir une partie est alors instantané) ---
  private evalsKey(id: string, depth: number): string {
    return `v3:${depth}:${id}`;
  }

  /** Vrai si l'analyse de cette partie à cette profondeur est en cache. */
  hasCached(id: string, depth: number): boolean {
    return this.store.has(this.evalsKey(id, depth));
  }

  /** Place occupée par les données de l'appli et par le cache des analyses (octets). */
  storageUsage(): { total: number; evals: number; evalGames: number } {
    this.store.version();
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith('chess-review:')) total += (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2;
      }
    } catch {
      /* stockage indisponible */
    }
    const u = this.store.usage();
    return { total: total + u.bytes, evals: u.bytes, evalGames: u.games };
  }

  /** Vide le cache des analyses (elles seront refaites à l'ouverture ; statistiques et exercices sont gardés). */
  async clearEvalCache(): Promise<void> {
    this.cache.clear();
    await this.store.clear();
  }

  /** Identifiants (URL) des parties dont une analyse est en cache (réactif : se met à jour au chargement du cache). */
  analyzedIds(): Set<string> {
    this.store.version();
    return new Set(this.store.keys().map((k) => k.split(':').slice(2).join(':')));
  }

  /** Attend que le cache des analyses soit chargé (au démarrage). */
  cacheReady(): Promise<void> {
    return this.store.ready;
  }

  private async loadEvals(id: string, depth: number, expected: number): Promise<PositionEval[] | null> {
    try {
      const raw = await this.store.get(this.evalsKey(id, depth));
      const list = raw ? (JSON.parse(raw) as PositionEval[]) : null;
      return list && list.length === expected ? list : null;
    } catch {
      return null;
    }
  }

  private saveEvals(id: string, depth: number, evals: PositionEval[]): void {
    const compact = JSON.stringify(evals.map((e) => ({
      cp: e.cp, mate: e.mate, bestMove: e.bestMove, depth: e.depth, secondCp: e.secondCp ?? null, pv: e.pv?.slice(0, 8),
    })));
    void this.store.put(this.evalsKey(id, depth), compact);
  }

  /** Évalue une position (mat, nulle et cache gérés ici). Utilisé par l'analyse et l'exploration. */
  async evaluate(fen: string, depth: number, signal?: AbortSignal, multiPvOrOpts: number | EvalOptions = 2): Promise<PositionEval> {
    const opts: EvalOptions = typeof multiPvOrOpts === 'number' ? { multiPv: multiPvOrOpts } : multiPvOrOpts;
    const multiPv = opts.multiPv ?? 2;
    const game = new Chess(fen);
    if (game.isCheckmate()) {
      // Le camp au trait est maté.
      return { cp: game.turn() === 'w' ? -10000 : 10000, mate: 0, bestMove: '' };
    }
    if (game.isDraw() || game.isStalemate()) return { cp: 0, mate: null, bestMove: '' };

    const key = `${fen.split(' ').slice(0, 4).join(' ')}|${depth}|${multiPv}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const ev = await this.engine.evaluate(fen, depth, signal, { ...opts, multiPv });
    this.cache.set(key, ev);
    // Mémoire bornée (analyses en série de dizaines de parties) : on oublie les plus anciennes positions.
    if (this.cache.size > 6000) {
      for (const k of [...this.cache.keys()].slice(0, 1000)) this.cache.delete(k);
    }
    return ev;
  }

  /**
   * Compare l'évaluation avant/après un coup et le classe du point de vue du joueur.
   * - Brillant : coup (quasi) parfait qui sacrifie une pièce, sans que la position soit déjà gagnée.
   * - Grand coup : coup du moteur dont la 2e meilleure option est nettement moins bonne (coup « unique »).
   * - Coup manqué : occasion laissée passer sans se mettre en danger (voir `isMiss`), au lieu d'erreur ou gaffe.
   *
   * `previous` est l'évaluation avant le dernier coup adverse ; sans elle, seuls les mats manqués sont reconnus.
   */
  judge(
    before: PositionEval,
    after: PositionEval,
    color: Side,
    uci: string,
    fenBefore: string,
    previous?: PositionEval | null,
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
    } else if (isFault(cls)) {
      const mateMissed = before.mate != null && (color === 'w' ? before.mate > 0 : before.mate < 0);
      if (isMiss(moverBefore, moverAfter, previous ? mover(previous.cp) : null, mateMissed)) cls = 'miss';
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
