import { Injectable, inject, signal } from '@angular/core';
import { EngineService } from './engine.service';
import { PositionEval } from './models';

/** Niveau de l'adversaire. L'Elo est celui de l'échelle de Stockfish : un ordre de grandeur, pas un classement chess.com. */
export interface OpponentLevel {
  id: string;
  label: string;
  /** Force affichée (null : pleine force). */
  elo: number | null;
  /** Sous 1320 (minimum de Stockfish) : écart-type, en centipions, de l'erreur de jugement ajoutée à chaque coup. */
  noise?: number;
}

export const OPPONENT_LEVELS: OpponentLevel[] = [
  { id: 'novice', label: 'Novice', elo: 700, noise: 400 },
  { id: 'beginner', label: 'Débutant', elo: 1000, noise: 250 },
  { id: 'casual', label: 'Amateur', elo: 1300, noise: 150 },
  { id: 'club', label: 'Club', elo: 1500 },
  { id: 'strong', label: 'Confirmé', elo: 1800 },
  { id: 'expert', label: 'Expert', elo: 2200 },
  { id: 'max', label: 'Maximum', elo: null },
];

const KEY = 'chess-review:opponent-level';
/** Ancien réglage « Le moteur répond » de l'exploration (0 à 3). */
const OLD_KEY = 'chess-review:engine-level';
const OLD_IDS = ['max', 'expert', 'club', 'beginner'];
const DEFAULT = 'club';

const NOISE_DEPTH = 5;
/** Nombre de coups que le moteur affaibli compare : assez pour couvrir presque toutes les positions. */
const NOISE_LINES = 40;
/** À force réduite, Stockfish choisit son coup dès les premières profondeurs : inutile de chercher plus loin. */
const LIMITED_DEPTH = 10;
const MAX_DEPTH = 16;
/** Au-delà, la position est gagnée : un mat ou une dame de plus se valent presque pour un joueur faible. */
const CAP = 1500;

export function levelOf(id: string): OpponentLevel {
  return OPPONENT_LEVELS.find((l) => l.id === id) ?? OPPONENT_LEVELS.find((l) => l.id === DEFAULT)!;
}

export function levelName(l: OpponentLevel): string {
  return l.elo ? `${l.label} (≈ ${l.elo})` : l.label;
}

/** Coup d'un joueur qui juge mal : chaque ligne du moteur reçoit une erreur aléatoire, et la meilleure en apparence est jouée. */
export function pickNoisy(ev: PositionEval, turn: string, noise: number, random: () => number = Math.random): string {
  const sign = turn === 'w' ? 1 : -1;
  let best = ev.bestMove;
  let top = -Infinity;
  for (const l of ev.lines ?? []) {
    if (!l.pv[0]) continue;
    const seen = Math.max(-CAP, Math.min(CAP, sign * l.cp)) + noise * gaussian(random);
    if (seen > top) {
      top = seen;
      best = l.pv[0];
    }
  }
  return best;
}

/** Tirage selon la loi normale centrée réduite (Box-Muller). */
function gaussian(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

/** Stockfish comme adversaire, au niveau choisi. */
@Injectable({ providedIn: 'root' })
export class OpponentService {
  private engine = inject(EngineService);
  readonly level = signal<OpponentLevel>(levelOf(this.read()));

  setLevel(id: string): void {
    this.level.set(levelOf(id));
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* stockage indisponible */
    }
  }

  /** Coup joué (UCI) dans cette position ; vide si la partie est finie. */
  async move(fen: string, level: OpponentLevel, signal?: AbortSignal): Promise<string> {
    // Directement au moteur, sans le cache des analyses : un coup volontairement faible ne doit pas y entrer.
    if (level.noise) {
      const ev = await this.engine.evaluate(fen, NOISE_DEPTH, signal, { multiPv: NOISE_LINES, priority: true });
      return pickNoisy(ev, fen.split(' ')[1], level.noise);
    }
    const ev = await this.engine.evaluate(fen, level.elo ? LIMITED_DEPTH : MAX_DEPTH, signal, {
      multiPv: 1, priority: true, elo: level.elo ?? undefined,
    });
    return ev.bestMove;
  }

  private read(): string {
    try {
      const old = localStorage.getItem(OLD_KEY);
      return localStorage.getItem(KEY) ?? (old ? OLD_IDS[+old] : null) ?? DEFAULT;
    } catch {
      return DEFAULT;
    }
  }
}
