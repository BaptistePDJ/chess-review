import { Chess } from 'chess.js';
import { ChessComGame, outcomeFor } from './models';
import { BookNode, OpeningBookService } from './opening-book.service';

export interface OpeningLeak {
  family: string;
  color: 'w' | 'b';
  /** Coups UCI depuis le début jusqu'à la position où le joueur quitte la théorie. */
  path: string[];
  moveNo: number;
  played: string;
  main: string;
  mainUci: string;
  mainLabel: string;
  n: number;
  score: number;
}

const MAX_PLIES = 26;

export interface FirstMoves { ucis: string[]; sans: string[]; fens: string[] }

/** Premiers coups d'une partie (SAN → UCI et positions), sans analyser tout le PGN. */
export function firstMoves(pgn: string): FirstMoves | null {
  const body = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ');
  const tokens = body.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
  const g = new Chess();
  const out = { ucis: [] as string[], sans: [] as string[], fens: [g.fen()] };
  for (const raw of tokens.slice(0, MAX_PLIES)) {
    const san = raw.replace(/^\d+\.+/, '');
    if (!san) continue;
    try {
      const m = g.move(san);
      out.ucis.push(m.from + m.to + (m.promotion ?? ''));
      out.sans.push(m.san);
      out.fens.push(m.after);
    } catch {
      break;
    }
  }
  return out.ucis.length ? out : null;
}

export interface LeakHit { key: string; leak: Omit<OpeningLeak, 'n' | 'score'>; pts: number }

/** Résultat par partie (null : pas de sortie du joueur lui-même), mémorisé par URL : les parties ne changent pas. */
const memo = new Map<string, LeakHit | null>();

export function leakOf(game: ChessComGame, username: string, book: OpeningBookService, moves?: FirstMoves | null): LeakHit | null {
  const me = username.toLowerCase();
  const memoKey = `${me}|${game.url}`;
  if (memo.has(memoKey)) return memo.get(memoKey)!;
  const hit = computeLeak(game, me, book, moves);
  memo.set(memoKey, hit);
  return hit;
}

function computeLeak(game: ChessComGame, me: string, book: OpeningBookService, moves?: FirstMoves | null): LeakHit | null {
  const white = game.white.username.toLowerCase() === me;
  if (!white && game.black.username.toLowerCase() !== me) return null;
  const color = white ? 'w' : 'b';
  const mv = moves ?? firstMoves(game.pgn);
  if (!mv) return null;
  const id = book.identify(mv.fens);
  if (!id) return null;
  const family = id.entry.family;
  let node: BookNode | null = book.nodeAt(family, []);
  let k = 0;
  while (node && k < mv.ucis.length) {
    const next: BookNode | undefined = node.children.find((c) => c.uci === mv.ucis[k]);
    if (!next) break;
    node = next;
    k++;
  }
  // Écart du joueur lui-même, depuis une position où le livre propose une suite.
  if (!node?.children.length || k >= mv.ucis.length || k < 2 || (k % 2 === 0 ? 'w' : 'b') !== color) return null;
  const path = mv.ucis.slice(0, k);
  const main = node.children[0];
  const o = outcomeFor(game, me);
  return {
    key: `${family}|${path.join(' ')}|${mv.ucis[k]}`,
    leak: {
      family, color, path, moveNo: Math.floor(k / 2) + 1, played: mv.sans[k],
      main: new Chess(mv.fens[k]).move({ from: main.uci.slice(0, 2), to: main.uci.slice(2, 4), promotion: main.uci[4] }).san,
      mainUci: main.uci, mainLabel: main.label,
    },
    pts: o === 'win' ? 1 : o === 'draw' ? 0.5 : 0,
  };
}

/**
 * Sorties de théorie répétées : positions du livre où le joueur s'écarte de la ligne principale, regroupées
 * (même position, même coup joué). Seules celles vues au moins deux fois sont gardées, les plus fréquentes d'abord.
 */
export function groupLeaks(hits: (LeakHit | null)[], limit = 4): OpeningLeak[] {
  const groups = new Map<string, OpeningLeak & { pts: number }>();
  for (const h of hits) {
    if (!h) continue;
    const g = groups.get(h.key) ?? { ...h.leak, n: 0, score: 0, pts: 0 };
    g.n++;
    g.pts += h.pts;
    groups.set(h.key, g);
  }
  return [...groups.values()]
    .filter((g) => g.n >= 2)
    .map(({ pts, ...g }) => ({ ...g, score: Math.round((pts / g.n) * 100) }))
    .sort((a, b) => b.n - a.n || a.score - b.score)
    .slice(0, limit);
}

export interface RepertoireLine { move: string; n: number; score: number }
export interface Repertoire {
  white: RepertoireLine[];
  /** Réponses avec les Noirs, par premier coup blanc. */
  black: { vs: string; n: number; replies: RepertoireLine[] }[];
}

/** Deux premiers coups d'une partie, lus directement dans le texte du PGN (sans rejouer la partie). */
function firstTwo(pgn: string): [string, string] | null {
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ');
  const m = body.match(/1\.\s*([^\s.]+)\s+(?:1\.{3}\s*)?([^\s.]+)/);
  return m && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(m[2]) ? [m[1], m[2]] : null;
}

/** Répertoire réel du joueur sur ses parties chargées : premiers coups avec les Blancs, réponses avec les Noirs. */
export function repertoireOf(games: ChessComGame[], username: string): Repertoire {
  const me = username.toLowerCase();
  const add = (map: Map<string, { n: number; pts: number }>, k: string, pts: number) => {
    const e = map.get(k) ?? { n: 0, pts: 0 };
    e.n++;
    e.pts += pts;
    map.set(k, e);
  };
  const white = new Map<string, { n: number; pts: number }>();
  const black = new Map<string, Map<string, { n: number; pts: number }>>();
  for (const g of games) {
    const isWhite = g.white.username.toLowerCase() === me;
    if (!isWhite && g.black.username.toLowerCase() !== me) continue;
    const two = firstTwo(g.pgn);
    if (!two) continue;
    const o = outcomeFor(g, me);
    const pts = o === 'win' ? 1 : o === 'draw' ? 0.5 : 0;
    if (isWhite) add(white, two[0], pts);
    else {
      const m = black.get(two[0]) ?? new Map();
      add(m, two[1], pts);
      black.set(two[0], m);
    }
  }
  const lines = (m: Map<string, { n: number; pts: number }>) =>
    [...m.entries()].map(([move, e]) => ({ move, n: e.n, score: Math.round((e.pts / e.n) * 100) })).sort((a, b) => b.n - a.n);
  return {
    white: lines(white).slice(0, 4),
    black: [...black.entries()]
      .map(([vs, m]) => ({ vs, n: [...m.values()].reduce((a, e) => a + e.n, 0), replies: lines(m).slice(0, 3) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 3),
  };
}
