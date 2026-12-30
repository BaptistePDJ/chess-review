import { Injectable, inject } from '@angular/core';
import { Chess } from 'chess.js';
import { FAULT_LABELS, FaultKind, faultKind } from './explain';
import { ChessComService } from './chesscom.service';
import { ChessComGame, PositionEval, Side, TrainingProblem, isFault } from './models';
import { ReviewService, winPct } from './review.service';

export interface ScanProgress {
  game: number;
  games: number;
  done: number;
  total: number;
}

/** Type de faute à travailler. */
export type ProblemType = 'all' | 'blunder' | 'mistake' | 'miss';
export const PROBLEM_TYPES: { id: ProblemType; label: string }[] = [
  { id: 'all', label: 'Toutes mes fautes' },
  { id: 'blunder', label: 'Gaffes' },
  { id: 'mistake', label: 'Erreurs' },
  { id: 'miss', label: 'Coups manqués' },
];
export const matchesType = (p: Pick<TrainingProblem, 'cls'>, type: ProblemType): boolean => type === 'all' || p.cls === type;

/** Fautes proposées pour une partie : les plus coûteuses du type demandé (la liste est déjà triée). */
export const pickProblems = (list: TrainingProblem[], type: ProblemType, max = 4): TrainingProblem[] =>
  list.filter((p) => matchesType(p, type)).slice(0, max);

/** Analyse d'avant le type « coup manqué » : à refaire, sinon ces coups resteraient classés erreurs ou gaffes. */
export const isOutdated = (list: TrainingProblem[]): boolean => list.some((p) => !p.typed);

const CACHE_VERSION = 'v3';

/** Profondeur du balayage de toutes les positions, puis de la vérification des coups suspects. */
export interface TrainingPreset {
  id: 'fast' | 'balanced' | 'precise';
  label: string;
  scan: number;
  deep: number;
}

export const TRAINING_PRESETS: TrainingPreset[] = [
  { id: 'fast', label: 'Rapide (10)', scan: 8, deep: 10 },
  { id: 'balanced', label: 'Équilibrée (12)', scan: 10, deep: 12 },
  { id: 'precise', label: 'Précise (14)', scan: 10, deep: 14 },
];

/** Repère les erreurs et gaffes des dernières parties d'un joueur et les transforme en problèmes. */
@Injectable({ providedIn: 'root' })
export class TrainingService {
  private chesscom = inject(ChessComService);
  private reviews = inject(ReviewService);

  /** Fautes gardées par partie : plus que les 4 proposées, pour qu'il en reste une fois un type choisi. */
  private readonly maxPerGame = 8;

  async scan(
    username: string,
    count: number,
    preset: TrainingPreset,
    type: ProblemType,
    onProgress: (p: ScanProgress) => void,
    onProblems: (problems: TrainingProblem[]) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const games = await this.chesscom.lastGames(username, count);
    const cache = this.loadCache(username, preset);

    for (let g = 0; g < games.length; g++) {
      if (signal.aborted) throw new DOMException('Analyse annulée', 'AbortError');
      const game = games[g];
      let problems = cache[game.url];
      if (!problems || isOutdated(problems)) {
        problems = await this.analyzeGame(game, username, preset, (done, total) =>
          onProgress({ game: g + 1, games: games.length, done, total }), signal);
        cache[game.url] = problems;
        this.saveCache(username, preset, cache);
      } else {
        onProgress({ game: g + 1, games: games.length, done: 1, total: 1 });
      }
      onProblems(pickProblems(problems, type));
    }
  }

  private async analyzeGame(
    game: ChessComGame,
    username: string,
    preset: TrainingPreset,
    onProgress: (done: number, total: number) => void,
    signal: AbortSignal,
  ): Promise<TrainingProblem[]> {
    const chess = new Chess();
    chess.loadPgn(game.pgn);
    const history = chess.history({ verbose: true });
    if (history.length < 8) return [];

    const color: Side = game.white.username.toLowerCase() === username ? 'w' : 'b';
    const opponent = color === 'w' ? game.black.username : game.white.username;
    const fens = [history[0].before, ...history.map((m) => m.after)];

    // 1. Balayage rapide de toutes les positions (en parallèle sur le pool de moteurs).
    const evals: PositionEval[] = await this.reviews.evaluateLine(fens, preset.scan, signal, 1, (done) =>
      onProgress(done, fens.length),
    );

    // 2. Candidats : erreurs et gaffes du joueur, hors positions déjà perdues.
    const candidates = history
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => m.color === color)
      .map(({ m, i }) => {
        const uci = m.from + m.to + (m.promotion ?? '');
        const { cls, diff } = this.reviews.judge(evals[i], evals[i + 1], color, uci, m.before, evals[i - 1]);
        const wb = winPct(evals[i].cp);
        return { m, i, uci, cls, diff, moverBefore: color === 'w' ? wb : 100 - wb };
      })
      .filter((c) => isFault(c.cls) && c.moverBefore >= 12)
      .sort((a, b) => b.diff - a.diff)
      .slice(0, this.maxPerGame);

    // 3. Vérification en profondeur : meilleur coup fiable + confirmation de la faute.
    const built = await Promise.all(
      candidates.map(async (c): Promise<TrainingProblem | null> => {
        const [before, after] = await Promise.all([
          this.reviews.evaluate(c.m.before, preset.deep, signal, 2),
          this.reviews.evaluate(c.m.after, preset.deep, signal, 1),
        ]);
        if (!before.bestMove || before.bestMove === c.uci) return null;
        const verdict = this.reviews.judge(before, after, color, c.uci, c.m.before, evals[c.i - 1]);
        if (!isFault(verdict.cls)) return null;

        const prev = c.i > 0 ? history[c.i - 1] : null;
        return {
          id: `${game.url}#${c.i + 1}`,
          gameUrl: game.url,
          gameEndTime: game.end_time,
          opponent,
          ply: c.i + 1,
          color,
          fen: c.m.before,
          lastMove: prev ? [prev.from, prev.to] : null,
          playedSan: c.m.san,
          playedUci: c.uci,
          cls: verdict.cls,
          typed: true,
          bestUci: before.bestMove,
          bestSan: this.reviews.sanOf(c.m.before, before.bestMove),
          evalBefore: before,
          evalAfterPlayed: after,
        };
      }),
    );
    return built.filter((p): p is TrainingProblem => p !== null);
  }

  /**
   * Fautes typiques du joueur : toutes ses erreurs et gaffes déjà repérées (analyses en cache, tous niveaux, et ratés
   * ajoutés depuis les bilans), classées par type.
   */
  faultProfile(username: string, type: ProblemType = 'all'): { kind: FaultKind; label: string; n: number; pct: number; problems: TrainingProblem[] }[] {
    const seen = new Map<string, TrainingProblem>();
    for (const preset of TRAINING_PRESETS) {
      for (const list of Object.values(this.loadCache(username, preset))) for (const p of list) seen.set(p.id, p);
    }
    try {
      for (const p of JSON.parse(localStorage.getItem(`chess-review:training:missed:${username}`) ?? '[]') as TrainingProblem[]) {
        if (p.evalAfterPlayed) seen.set(p.id, p);
      }
    } catch {
      /* liste illisible : ignorée */
    }
    const groups = new Map<FaultKind, TrainingProblem[]>();
    const chosen = [...seen.values()].filter((p) => matchesType(p, type));
    for (const p of chosen) {
      const k = faultKind(p);
      groups.set(k, [...(groups.get(k) ?? []), p]);
    }
    const total = chosen.length;
    return [...groups.entries()]
      .map(([kind, problems]) => ({ kind, label: FAULT_LABELS[kind], n: problems.length, pct: Math.round((problems.length / total) * 100), problems }))
      .sort((a, b) => b.n - a.n);
  }

  // --- cache local (évite de ré-analyser les parties déjà traitées) ---
  private key(username: string, preset: TrainingPreset): string {
    return `chess-review:training:${CACHE_VERSION}:${preset.scan}-${preset.deep}:${username}`;
  }

  private loadCache(username: string, preset: TrainingPreset): Record<string, TrainingProblem[]> {
    try {
      return JSON.parse(localStorage.getItem(this.key(username, preset)) ?? '{}');
    } catch {
      return {};
    }
  }

  private saveCache(username: string, preset: TrainingPreset, cache: Record<string, TrainingProblem[]>): void {
    try {
      localStorage.setItem(this.key(username, preset), JSON.stringify(cache));
    } catch {
      /* stockage plein ou indisponible : on continue sans cache */
    }
  }
}
