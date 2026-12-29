import { Injectable, inject, signal } from '@angular/core';
import { Chess, Move } from 'chess.js';
import { ChessComGame, Side } from './models';
import { hash, parsePgnText } from './pgn-import';
import { StatsService } from './stats.service';

const KEY = 'chess-review:otb-games';
const MAX = 500;

/** Cadence des parties jouées sur un vrai échiquier (« over the board »). */
export const OTB = 'otb';

export type OtbResult = 'win' | 'draw' | 'loss';

/** Partie jouée sur un vrai échiquier, saisie coup par coup. */
export interface OtbGame {
  id: string;
  /** Coups en notation algébrique (SAN), depuis la position de départ. */
  moves: string[];
  /** Camp de l'utilisateur. */
  color: Side;
  opponent: string;
  /** Résultat du point de vue de l'utilisateur ; vide tant que la saisie n'est pas terminée. */
  result: OtbResult | '';
  /** Jour de la partie (AAAA-MM-JJ). */
  date: string;
  /** Dernière modification (ms). */
  updated: number;
}

export interface PlayInput {
  from: string;
  to: string;
  promotion?: string;
}

/** Rejoue une liste de coups ; s'arrête au premier coup impossible. */
export function replay(moves: string[]): Move[] {
  const g = new Chess();
  const out: Move[] = [];
  for (const san of moves) {
    try {
      out.push(g.move(san));
    } catch {
      break;
    }
  }
  return out;
}

/**
 * Joue un coup après le demi-coup `ply`. Au milieu de la partie, il remplace le coup saisi à cet endroit et la suite est
 * gardée tant qu'elle reste possible ; `dropped` compte les coups retirés. Null si le coup est illégal.
 */
export function playAt(moves: string[], ply: number, move: PlayInput): { moves: string[]; dropped: number } | null {
  const old = replay(moves);
  const g = new Chess(old[ply - 1]?.after);
  const out = moves.slice(0, ply);
  try {
    out.push(g.move({ ...move, promotion: move.promotion ?? 'q' }).san);
  } catch {
    return null;
  }
  for (const m of old.slice(ply + 1)) {
    try {
      // Mêmes cases et même pièce d'abord : la notation peut changer (échec, ambiguïté) sans que le coup change.
      if (g.get(m.from)?.type === m.piece) out.push(g.move({ from: m.from, to: m.to, promotion: m.promotion }).san);
      else out.push(g.move(m.san).san);
    } catch {
      break;
    }
  }
  return { moves: out, dropped: Math.max(0, moves.length - out.length) };
}

/** Résultat imposé par la position finale (mat, pat, matériel insuffisant) ; null sinon. */
export function forcedResult(fen: string, color: Side): OtbResult | null {
  const g = new Chess(fen);
  if (g.isCheckmate()) return g.turn() === color ? 'loss' : 'win';
  return g.isStalemate() || g.isInsufficientMaterial() ? 'draw' : null;
}

/** Partie saisie → même format qu'une partie en ligne : le bilan et les statistiques la traitent comme les autres. */
export function otbToGame(g: OtbGame, me: string): ChessComGame {
  const tag = (v: string) => v.replace(/["\\\r\n]/g, ' ').trim();
  const mine = tag(me) || 'Moi';
  const other = tag(g.opponent) || 'Adversaire';
  const [white, black] = g.color === 'w' ? [mine, other] : [other, mine];
  const code = g.result === 'draw' ? '1/2-1/2' : !g.result ? '*' : (g.result === 'win') === (g.color === 'w') ? '1-0' : '0-1';
  const text = g.moves.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(' ');
  const pgn = `[Event "Partie sur échiquier"]\n[Date "${g.date.replace(/-/g, '.')}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${code}"]\n\n${text} ${code}`;
  const { games, errors } = parsePgnText(pgn);
  if (!games.length) throw new Error(errors[0]);
  return {
    ...games[0],
    // Les coups font partie de l'identifiant : une partie corrigée est réanalysée au lieu de reprendre l'ancienne analyse.
    url: `${OTB}:${g.id}:${hash(g.moves.join(' '))}`,
    time_class: OTB,
    // À midi : le jour affiché reste le bon quel que soit le fuseau horaire.
    end_time: games[0].end_time + 12 * 3600,
  };
}

/** Parties saisies à la main, de la plus récente à la plus ancienne. Enregistrées dès le premier coup. */
@Injectable({ providedIn: 'root' })
export class OtbGamesService {
  private stats = inject(StatsService);
  readonly list = signal<OtbGame[]>(this.read());

  /** Partie correspondant à l'identifiant d'un bilan (`otb:…`). */
  byUrl(url: string): OtbGame | undefined {
    const [kind, id] = url.split(':');
    return kind === OTB ? this.list().find((g) => g.id === id) : undefined;
  }

  /** Faux si le stockage du téléphone est plein. */
  save(game: OtbGame): boolean {
    const list = [game, ...this.list().filter((g) => g.id !== game.id)];
    return this.write(list.sort((a, b) => b.date.localeCompare(a.date) || b.updated - a.updated).slice(0, MAX));
  }

  /** Supprime la partie et ses statistiques. */
  remove(id: string): void {
    if (this.write(this.list().filter((g) => g.id !== id))) this.stats.forget(`${OTB}:${id}:`);
  }

  /** Partie corrigée : oublie les statistiques des versions précédentes. */
  forgetOldStats(id: string, keepUrl: string): void {
    this.stats.forget(`${OTB}:${id}:`, keepUrl);
  }

  private write(list: OtbGame[]): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      return false;
    }
    this.list.set(list);
    return true;
  }

  private read(): OtbGame[] {
    try {
      const v: unknown = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]');
      return Array.isArray(v) ? (v as OtbGame[]) : [];
    } catch {
      return [];
    }
  }
}
