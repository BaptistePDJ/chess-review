import { Chess } from 'chess.js';
import { EndgameGoal, verdict } from './endgames';
import { ChessComGame, Side } from './models';

/** Partie contre Stockfish demandée depuis une position. */
export interface PracticeStart {
  fen: string;
  /** Ton camp. */
  color: Side;
  /** D'où vient la position : « Ta partie contre Paul, coup 23 ». */
  origin: string;
}

/** Partie en cours, gardée pour être reprise plus tard. */
export interface PracticeSave {
  start: PracticeStart;
  level: string;
  /** Coups joués (SAN) depuis la position de départ. */
  moves: string[];
  goal: EndgameGoal | null;
  hints: number;
}

export type PracticeEnd = 'win' | 'loss' | 'draw';
export interface PracticeResult {
  end: PracticeEnd;
  /** « Échec et mat », « Pat »… */
  reason: string;
}

/** Catégorie des parties jouées contre Stockfish dans l'appli : elles restent hors des statistiques de progression. */
export const PRACTICE = 'stockfish';

const SAVE_KEY = 'chess-review:practice';

/** Rejoue les coups depuis la position de départ (l'historique complet sert à repérer les répétitions). */
export function replay(fen: string, moves: string[]): Chess {
  const g = new Chess(fen);
  for (const m of moves) g.move(m);
  return g;
}

/** Résultat de la partie, ou null si elle continue. */
export function resultOf(g: Chess, color: Side): PracticeResult | null {
  if (g.isCheckmate()) return { end: g.turn() === color ? 'loss' : 'win', reason: 'Échec et mat' };
  if (g.isStalemate()) return { end: 'draw', reason: 'Pat' };
  if (g.isInsufficientMaterial()) return { end: 'draw', reason: 'Matériel insuffisant' };
  if (g.isThreefoldRepetition()) return { end: 'draw', reason: 'Position répétée trois fois' };
  if (g.isDraw()) return { end: 'draw', reason: '50 coups sans prise ni poussée de pion' };
  return null;
}

/** Objectif atteint ? */
export function goalMet(goal: EndgameGoal, end: PracticeEnd, color: Side): boolean {
  if (end === 'draw') return verdict(goal, { draw: true }, color);
  const winner = (end === 'win') === (color === 'w') ? 'w' : 'b';
  return verdict(goal, { mateFor: winner }, color);
}

/** Nombre de coups à retirer pour que ce soit de nouveau à toi de jouer (0 : rien à reprendre). */
export function takeback(startTurn: string, played: number, color: Side): number {
  const mine = (n: number) => (n % 2 === 0) === (startTurn === color);
  for (let n = played - 1; n >= 0; n--) if (mine(n)) return played - n;
  return 0;
}

/** La partie jouée, au format des parties du bilan. `player` est ton pseudo (ou « Toi »). */
export function practiceGame(save: PracticeSave, result: PracticeResult | null, player: string, now = Date.now()): ChessComGame {
  const g = replay(save.start.fen, save.moves);
  const { color } = save.start;
  const names = color === 'w' ? [player, 'Stockfish'] : ['Stockfish', player];
  const win = result?.end === 'win' ? color : result?.end === 'loss' ? (color === 'w' ? 'b' : 'w') : null;
  g.setHeader('Event', 'Partie contre Stockfish');
  g.setHeader('White', names[0]);
  g.setHeader('Black', names[1]);
  g.setHeader('Result', win === 'w' ? '1-0' : win === 'b' ? '0-1' : result ? '1/2-1/2' : '*');
  const outcome = (side: Side) => (!result ? 'unknown' : !win ? 'agreed' : win === side ? 'win' : 'lose');
  return {
    url: `practice:${now}`, pgn: g.pgn(), rules: 'chess', time_class: PRACTICE, time_control: '-',
    end_time: Math.floor(now / 1000), rated: false,
    white: { username: names[0], rating: 0, result: outcome('w') },
    black: { username: names[1], rating: 0, result: outcome('b') },
  };
}

export function loadPractice(): PracticeSave | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as PracticeSave | null;
    if (!s) return null;
    replay(s.start.fen, s.moves); // sauvegarde illisible : ignorée
    return s;
  } catch {
    return null;
  }
}

export function savePractice(s: PracticeSave | null): void {
  try {
    if (s) localStorage.setItem(SAVE_KEY, JSON.stringify(s));
    else localStorage.removeItem(SAVE_KEY);
  } catch {
    /* stockage plein : la partie ne pourra pas être reprise */
  }
}
