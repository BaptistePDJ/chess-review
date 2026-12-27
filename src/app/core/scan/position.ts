import { Chess } from 'chess.js';
import { Side } from '../models';
import { Pixels, SQ, WARP_W } from './geometry';

/** Pièces dans l'ordre des sorties du réseau (0 = case vide). */
export const PIECES = 'PNBRQKpnbrqk';
/** 64 cases, dans l'ordre d'affichage (haut gauche → bas droit) : lettre FEN ou '' si vide. */
export type Grid = string[];

export interface Reading {
  grid: Grid;
  /** Certitude de chaque case, de 0 à 1. */
  sure: number[];
}

/** Sorties brutes du réseau (64 × 13) → probabilités. */
export function softmax(logits: Float32Array): Float32Array {
  const out = new Float32Array(logits.length);
  for (let s = 0; s < logits.length; s += 13) {
    let max = -Infinity, sum = 0;
    for (let k = 0; k < 13; k++) max = Math.max(max, logits[s + k]);
    for (let k = 0; k < 13; k++) sum += out[s + k] = Math.exp(logits[s + k] - max);
    for (let k = 0; k < 13; k++) out[s + k] /= sum;
  }
  return out;
}

/**
 * Lit la position : la pièce la plus probable de chaque case, avec exactement un roi par camp.
 * Le roi va sur la case où il est le plus plausible face aux autres lectures ; ailleurs, « roi » est écarté.
 */
export function readGrid(probs: Float32Array): Reading {
  const kings = [6, 12];
  const at = [-1, -1];
  kings.forEach((k, side) => {
    let best = -Infinity;
    for (let s = 0; s < 64; s++) {
      if (side === 1 && s === at[0]) continue;
      let other = 0;
      for (let c = 0; c < 13; c++) if (c !== k) other = Math.max(other, probs[s * 13 + c]);
      const v = Math.log(probs[s * 13 + k] + 1e-9) - Math.log(other + 1e-9);
      if (v > best) [best, at[side]] = [v, s];
    }
    // Aucune case ne ressemble à ce roi : mieux vaut le laisser placer que l'inventer.
    if (best < Math.log(0.02)) at[side] = -1;
  });
  const grid: Grid = [];
  const sure: number[] = [];
  for (let s = 0; s < 64; s++) {
    let c = 0;
    if (at[0] === s) c = 6;
    else if (at[1] === s) c = 12;
    else for (let k = 1; k < 13; k++) if (!kings.includes(k) && probs[s * 13 + k] > probs[s * 13 + c]) c = k;
    grid.push(c ? PIECES[c - 1] : '');
    sure.push(probs[s * 13 + c]);
  }
  return { grid, sure };
}

/** Tourne une grille d'un quart de tour dans le sens antihoraire, `turns` fois. */
export function rotate<T>(cells: T[], turns: number): T[] {
  let out = cells;
  for (let t = 0; t < ((turns % 4) + 4) % 4; t++) out = Array.from({ length: 64 }, (_, i) => out0(out, i));
  return out;
}
const out0 = <T>(g: T[], i: number): T => g[(i % 8) * 8 + 7 - Math.floor(i / 8)];

/**
 * La case du coin bas gauche est-elle foncée ? Compare la clarté des deux familles de cases vides de l'échiquier redressé.
 * Rend une valeur entre −1 et 1 : positive si elle est foncée (échiquier vu depuis un des deux camps), 0 si on ne sait pas.
 */
export function cornerDarkness(board: Pixels, grid: Grid): number {
  const sum = [0, 0];
  const n = [0, 0];
  for (let s = 0; s < 64; s++) {
    if (grid[s]) continue;
    const r = Math.floor(s / 8), c = s % 8;
    let v = 0;
    for (let y = 8; y < 24; y++) {
      for (let x = 8; x < 24; x++) {
        const o = (((r + 2) * SQ + y) * WARP_W + (c + 1) * SQ + x) * 4;
        v += board.data[o] + board.data[o + 1] + board.data[o + 2];
      }
    }
    const family = (r + c) % 2; // 1 : même couleur que le coin bas gauche (r = 7, c = 0)
    sum[family] += v / (256 * 3);
    n[family]++;
  }
  if (n[0] < 3 || n[1] < 3) return 0;
  return Math.max(-1, Math.min(1, (sum[0] / n[0] - sum[1] / n[1]) / 40));
}

/** Vraisemblance qu'une grille soit vue du côté des Blancs (rangée 1 en bas) : pions et pièces à leur place habituelle. */
export function whiteBelow(grid: Grid): number {
  let score = 0;
  for (let s = 0; s < 64; s++) {
    const p = grid[s];
    if (!p) continue;
    const rank = 8 - Math.floor(s / 8); // si les Blancs sont en bas
    const own = p === p.toUpperCase() ? rank : 9 - rank;
    const t = p.toLowerCase();
    if (t === 'p') score += own === 1 || own === 8 ? -4 : [0, 0, 1.6, 0.6, 0.2, -0.5, -1.2, -1.8][own];
    else if (t === 'k') score += own <= 2 ? 1.5 : own >= 7 ? -1.5 : 0;
    else score += own <= 3 ? 0.35 : own >= 6 ? -0.35 : 0;
  }
  return score;
}

/**
 * Nombre de quarts de tour (antihoraires) à appliquer pour avoir les Blancs en bas. `flat` : écran ou livre, jamais posé
 * de côté. `sure` est faux quand les indices se contredisent ou manquent (finale avec peu de pions).
 */
export function guessTurns(grid: Grid, darkness: number, flat: boolean): { turns: number; sure: boolean } {
  const scores = [0, 1, 2, 3].map((t) => {
    const sideways = t % 2 === 1;
    if (flat && sideways) return -Infinity;
    return whiteBelow(rotate(grid, t)) + (flat ? 0 : (sideways ? -1 : 1) * darkness * 8);
  });
  const order = [0, 2, 1, 3].sort((a, b) => scores[b] - scores[a]);
  return { turns: order[0], sure: scores[order[0]] - scores[order[1]] > 3 };
}

/** Grille vue du côté des Blancs → premier champ FEN. */
export function placement(grid: Grid): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = '', empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = grid[r * 8 + c];
      if (!p) { empty++; continue; }
      row += (empty || '') + p;
      empty = 0;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

/** Premier champ FEN → grille vue du côté des Blancs. */
export function gridOf(fen: string): Grid {
  return fen.split(' ')[0].split('/').flatMap((row) => [...row].flatMap((ch) => (/\d/.test(ch) ? Array<string>(+ch).fill('') : [ch])));
}

/** Roques encore plausibles : roi et tour sur leur case de départ (une photo ne dit pas s'ils ont déjà bougé). */
export function castlingRights(grid: Grid): string {
  const at = (sq: string) => grid[(8 - +sq[1]) * 8 + 'abcdefgh'.indexOf(sq[0])];
  return [
    at('e1') === 'K' && at('h1') === 'R' ? 'K' : '', at('e1') === 'K' && at('a1') === 'R' ? 'Q' : '',
    at('e8') === 'k' && at('h8') === 'r' ? 'k' : '', at('e8') === 'k' && at('a8') === 'r' ? 'q' : '',
  ].join('');
}

export function buildFen(grid: Grid, turn: Side, castling = castlingRights(grid)): string {
  return `${placement(grid)} ${turn} ${castling || '-'} - 0 1`;
}

/** Ce qui empêche d'analyser la position (null si elle est jouable). */
export function problemWith(grid: Grid, turn: Side | null): string | null {
  const count = (p: string) => grid.filter((x) => x === p).length;
  for (const [k, name] of [['K', 'blanc'], ['k', 'noir']] as const) {
    if (!count(k)) return `Il manque le roi ${name} : touche sa case et place-le.`;
    if (count(k) > 1) return `Il y a ${count(k)} rois ${name}s : garde le bon.`;
  }
  if (grid.some((p, i) => p.toLowerCase() === 'p' && (i < 8 || i >= 56))) return 'Un pion est sur la première ou la dernière rangée : corrige-le, ou tourne l’échiquier.';
  if (count('P') > 8 || count('p') > 8) return `Il y a plus de 8 pions ${count('P') > 8 ? 'blancs' : 'noirs'} : corrige-les.`;
  if (!turn) return null;
  const [k, q] = [grid.indexOf('K'), grid.indexOf('k')];
  if (Math.max(Math.abs((k >> 3) - (q >> 3)), Math.abs((k & 7) - (q & 7))) < 2) return 'Les deux rois se touchent : vérifie leur place.';
  try {
    // Le camp qui vient de jouer ne peut pas avoir laissé son roi en échec.
    if (new Chess(buildFen(grid, turn === 'w' ? 'b' : 'w', '-')).inCheck()) {
      return `Le roi ${turn === 'w' ? 'noir' : 'blanc'} est en échec : c’est donc aux ${turn === 'w' ? 'Noirs' : 'Blancs'} de jouer, ou une pièce est mal lue.`;
    }
    const g = new Chess(buildFen(grid, turn));
    if (!g.moves().length) return g.inCheck() ? 'La position est déjà mat : il n’y a rien à analyser.' : 'La position est pat : il n’y a rien à analyser.';
  } catch {
    return 'Cette position n’est pas valide.';
  }
  return null;
}
