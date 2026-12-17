import { Chess } from 'chess.js';
import { ChessComGame, Side, outcomeFor } from './models';
import { phaseOf } from './stats.service';

/** Position de finale tirée d'une de tes parties, à rejouer contre le moteur. */
export interface EndgamePosition {
  id: string; // URL de la partie + demi-coup
  url: string;
  fen: string;
  ply: number;
  color: Side; // ton camp
  opponent: string;
  date: number; // ms
  material: string; // « T + 3 P contre F + 2 P »
  outcome: 'win' | 'draw' | 'loss'; // résultat réel de la partie
}

const LETTER: Record<string, string> = { q: 'D', r: 'T', b: 'F', n: 'C' };

/** Matériel d'un camp en notation française : « D + T + 2 P » (roi omis). */
export function materialOf(fen: string, color: Side): string {
  const board = fen.split(' ')[0];
  const parts: string[] = [];
  for (const p of ['q', 'r', 'b', 'n']) {
    const n = [...board].filter((c) => c === (color === 'w' ? p.toUpperCase() : p)).length;
    if (n) parts.push(n > 1 ? `${n} ${LETTER[p]}` : LETTER[p]);
  }
  const pawns = [...board].filter((c) => c === (color === 'w' ? 'P' : 'p')).length;
  if (pawns) parts.push(pawns > 1 ? `${pawns} P` : 'P');
  return parts.join(' + ') || 'roi seul';
}

const VALUE: Record<string, number> = { q: 9, r: 5, b: 3, n: 3, p: 1 };

/** Bilan matériel (points) du camp `color` moins celui de l'adversaire. */
export function balanceOf(fen: string, color: Side): number {
  let s = 0;
  for (const c of fen.split(' ')[0]) {
    const v = VALUE[c.toLowerCase()];
    if (v) s += (c === c.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return s;
}

/**
 * Premières positions de finale (6 pièces ou moins hors rois et pions) de tes parties, à ton tour de jouer,
 * quand il restait au moins 6 demi-coups à jouer et sans retard de plus de 2 points de matériel (une finale perdue
 * d'avance n'apprend rien) : les plus récentes d'abord.
 */
export function findEndgames(games: ChessComGame[], username: string, max = 12): EndgamePosition[] {
  const me = username.toLowerCase();
  const out: EndgamePosition[] = [];
  for (const g of [...games].sort((a, b) => b.end_time - a.end_time)) {
    if (out.length >= max) break;
    const color: Side | null = g.white.username.toLowerCase() === me ? 'w' : g.black.username.toLowerCase() === me ? 'b' : null;
    if (!color || !g.pgn) continue;
    let history;
    try {
      const c = new Chess();
      c.loadPgn(g.pgn);
      history = c.history({ verbose: true });
    } catch {
      continue;
    }
    for (let ply = 20; ply < history.length - 6; ply++) {
      const fen = history[ply].before;
      if (phaseOf(fen, ply) !== 'endgame') continue;
      // À toi de jouer : sinon la position suivante.
      const at = fen.split(' ')[1] === color ? ply : ply + 1;
      const f = history[at].before;
      if (new Chess(f).isGameOver() || balanceOf(f, color) < -2) break;
      out.push({
        id: `${g.url}#${at}`, url: g.url, fen: f, ply: at, color,
        opponent: color === 'w' ? g.black.username : g.white.username,
        date: g.end_time * 1000,
        material: `${materialOf(f, color)} contre ${materialOf(f, color === 'w' ? 'b' : 'w')}`,
        outcome: outcomeFor(g, me),
      });
      break;
    }
  }
  return out;
}

export type EndgameGoal = 'win' | 'draw';

/** Objectif selon l'évaluation de départ (centipions de ton point de vue) : gagner si tu es nettement mieux, sinon tenir. */
export function goalFor(cp: number): EndgameGoal {
  return cp >= 150 ? 'win' : 'draw';
}

/** Verdict à la fin de l'exercice (mat, nulle, ou évaluation après le nombre de coups prévu). */
export function verdict(goal: EndgameGoal, end: { mateFor?: Side | null; draw?: boolean; cp?: number }, color: Side): boolean {
  if (end.mateFor) return end.mateFor === color;
  if (end.draw) return goal === 'draw';
  const cp = end.cp ?? 0;
  return goal === 'win' ? cp >= 300 : cp > -150;
}
