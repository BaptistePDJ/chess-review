import { Injectable, signal } from '@angular/core';
import { ChessComGame, GameReview, MoveClass, Side, isFault, outcomeFor } from './models';
import { winPct } from './review.service';

export type Phase = 'opening' | 'middlegame' | 'endgame';
export const PHASE_LABELS: Record<Phase, string> = { opening: 'Ouverture', middlegame: 'Milieu de jeu', endgame: 'Finale' };

/** Résumé d'une partie analysée, du point de vue d'un joueur (pour l'onglet « Progrès »). */
export interface GameStat {
  id: string;
  user: string;
  date: number; // secondes (end_time)
  color: Side;
  opponent: string;
  myRating: number;
  opponentRating: number;
  outcome: 'win' | 'draw' | 'loss';
  timeClass: string;
  accuracy: number;
  opponentAccuracy: number;
  acpl: number;
  counts: Partial<Record<MoveClass, number>>;
  /** Précision moyenne et nombre de coups du joueur par phase. */
  phases: Record<Phase, { acc: number; moves: number }>;
  opening: string;
  depth: number;
  /** Fautes (erreurs, gaffes et coups manqués) du joueur commises en manque de temps (< 15 % du temps de base ou < 20 s), si pendules connues. */
  timeTroubleFaults?: number;
  faults?: number;
  /** Sortie du livre d'ouvertures : coup (demi-coup) de sortie, qui en sort, et évolution de mes chances 10 demi-coups après. */
  afterBook?: { ply: number; byMe: boolean; delta: number };
}

const KEY = 'chess-review:stats:v1';
const MAX = 2000;

/** Précision d'un coup à partir de la perte d'espérance de gain (0–1), formule Lichess. */
const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669));

/**
 * Phase de la position avant le coup : ouverture = 10 premiers coups de chaque camp ;
 * finale = au plus 6 pièces (hors rois et pions) sur l'échiquier ; milieu de jeu sinon.
 */
export function phaseOf(fen: string, ply: number): Phase {
  if (ply < 20) return 'opening';
  const board = fen.split(' ')[0];
  const pieces = board.replace(/[^nbrqNBRQ]/g, '').length;
  return pieces <= 6 ? 'endgame' : 'middlegame';
}

/** Résumé d'une partie analysée, du point de vue de `user` (en minuscules) ; null s'il n'y a pas joué. */
export function statOf(game: ChessComGame, review: GameReview, user: string, depth: number, opening = '', bookPly?: number): GameStat | null {
  const white = game.white.username.toLowerCase() === user;
  const black = game.black.username.toLowerCase() === user;
  if (!white && !black) return null;
  const color: Side = white ? 'w' : 'b';
  const phases: Record<Phase, { sum: number; moves: number }> = {
    opening: { sum: 0, moves: 0 }, middlegame: { sum: 0, moves: 0 }, endgame: { sum: 0, moves: 0 },
  };
  review.moves.forEach((m, i) => {
    if (m.color !== color) return;
    const ph = phases[phaseOf(m.fenBefore, i)];
    ph.sum += moveAccuracy(m.loss);
    ph.moves++;
  });
  const c = review.counts[color];
  // Pendules [%clk] : fautes commises en manque de temps.
  let timeTroubleFaults: number | undefined;
  const clocks = [...game.pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
  const base = parseInt(game.time_control?.split('+')[0] ?? '', 10);
  if (game.time_class !== 'daily' && clocks.length === review.moves.length && base > 0) {
    timeTroubleFaults = review.moves.filter(
      (m, i) => m.color === color && isFault(m.cls) && (i >= 2 ? clocks[i - 2] : base) < Math.max(20, base * 0.15),
    ).length;
  }
  let afterBook: GameStat['afterBook'];
  if (bookPly !== undefined && bookPly < review.moves.length - 4) {
    const mine = (i: number) => { const w = winPct(review.evals[i].cp); return color === 'w' ? w : 100 - w; };
    const end = Math.min(bookPly + 10, review.evals.length - 1);
    afterBook = { ply: bookPly, byMe: review.moves[bookPly].color === color, delta: Math.round(mine(end) - mine(bookPly)) };
  }
  return {
    id: game.url,
    user,
    date: game.end_time,
    color,
    opponent: white ? game.black.username : game.white.username,
    myRating: white ? game.white.rating : game.black.rating,
    opponentRating: white ? game.black.rating : game.white.rating,
    outcome: outcomeFor(game, user),
    timeClass: game.time_class,
    accuracy: review.accuracy[color],
    opponentAccuracy: review.accuracy[white ? 'b' : 'w'],
    acpl: review.acpl[color],
    counts: { brilliant: c.brilliant, great: c.great, inaccuracy: c.inaccuracy, miss: c.miss, mistake: c.mistake, blunder: c.blunder },
    phases: {
      opening: { acc: phases.opening.moves ? phases.opening.sum / phases.opening.moves : 0, moves: phases.opening.moves },
      middlegame: { acc: phases.middlegame.moves ? phases.middlegame.sum / phases.middlegame.moves : 0, moves: phases.middlegame.moves },
      endgame: { acc: phases.endgame.moves ? phases.endgame.sum / phases.endgame.moves : 0, moves: phases.endgame.moves },
    },
    opening: opening || openingFromPgn(game.pgn),
    depth,
    timeTroubleFaults,
    faults: (c.miss ?? 0) + (c.mistake ?? 0) + (c.blunder ?? 0),
    afterBook,
  };
}

@Injectable({ providedIn: 'root' })
export class StatsService {
  /** Toutes les parties enregistrées (tous pseudos confondus). */
  readonly all = signal<GameStat[]>(this.load());

  forUser(user: string): GameStat[] {
    return this.all()
      .filter((s) => s.user === user)
      .sort((a, b) => a.date - b.date);
  }

  has(id: string, user: string): boolean {
    return this.all().some((s) => s.id === id && s.user === user);
  }

  /** Enregistre (ou remplace) le résumé d'une partie analysée pour `user` (en minuscules). */
  record(game: ChessComGame, review: GameReview, user: string, depth: number, opening = '', bookPly?: number): void {
    const stat = statOf(game, review, user, depth, opening, bookPly);
    if (!stat) return;
    const list = this.all().filter((s) => !(s.id === stat.id && s.user === user));
    list.push(stat);
    list.sort((a, b) => a.date - b.date);
    while (list.length > MAX) list.shift();
    this.all.set(list);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* stockage plein : statistiques non persistées */
    }
  }

  /** Oublie les parties dont l'identifiant commence par `prefix`, sauf `keep`. */
  forget(prefix: string, keep = ''): void {
    const list = this.all().filter((s) => !s.id.startsWith(prefix) || s.id === keep);
    if (list.length !== this.all().length) this.replace(list);
  }

  clear(user: string): void {
    this.replace(this.all().filter((s) => s.user !== user));
  }

  private replace(list: GameStat[]): void {
    this.all.set(list);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* ignoré */
    }
  }

  private load(): GameStat[] {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as GameStat[];
    } catch {
      return [];
    }
  }
}

/** Famille d'ouverture d'après l'en-tête ECOUrl de chess.com (« Sicilian Defense »), sinon vide. */
export function openingFromPgn(pgn: string): string {
  const url = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (!url) return '';
  const words = decodeURIComponent(url).replace(/-\d.*$/, '').split('-');
  // Les deux ou trois premiers mots donnent la famille (« Queens Gambit Declined », « Sicilian Defense »…).
  const cut = words.findIndex((w, i) => i >= 2 && /^(Defense|Opening|Gambit|Game|Attack|System|Variation)$/i.test(words[i - 1] ?? ''));
  return (cut > 0 ? words.slice(0, cut) : words.slice(0, 3)).join(' ');
}
