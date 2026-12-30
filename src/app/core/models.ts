export interface ChessComPlayer {
  username: string;
  rating: number;
  result: string;
}

export interface ChessComGame {
  url: string;
  pgn: string;
  rules: string;
  time_class: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  white: ChessComPlayer;
  black: ChessComPlayer;
  /** Précisions calculées par chess.com, si la partie y a été analysée. */
  accuracies?: { white: number; black: number };
}

/** Évaluation d'une position, toujours du point de vue des Blancs. */
export interface PositionEval {
  cp: number; // centipions (±10000 pour un mat)
  mate: number | null; // coups avant mat (>0 : mat pour les Blancs)
  bestMove: string; // UCI, ex. "e2e4"
  depth?: number; // profondeur atteinte par le moteur
  pv?: string[]; // variante principale (UCI), depuis cette position
  secondCp?: number | null; // 2e meilleure ligne (Blancs), si elle existe — sert à repérer les « coups uniques »
  /** Toutes les lignes MultiPV (Blancs), si demandées. */
  lines?: { cp: number; mate: number | null; pv: string[] }[];
}

export type MoveClass = 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'miss' | 'mistake' | 'blunder';

/** Fautes nettes (plus de 10 points de % perdus) : celles qu'on retravaille en exercice et qu'on compte dans les statistiques. */
export const isFault = (cls: MoveClass | null): boolean => cls === 'miss' || cls === 'mistake' || cls === 'blunder';

export type Side = 'w' | 'b';

export interface ReviewedMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: Side;
  fenBefore: string;
  fenAfter: string;
  cls: MoveClass;
  /** Perte d'espérance de gain pour le joueur (0 → 1). */
  loss: number;
  bestSan: string;
  bestUci: string;
}

export interface GameReview {
  moves: ReviewedMove[];
  fens: string[]; // positions 0..n
  evals: PositionEval[]; // positions 0..n
  accuracy: Record<Side, number>;
  /** Perte moyenne en centipions par coup (ACPL). */
  acpl: Record<Side, number>;
  counts: Record<Side, Record<MoveClass, number>>;
}

/** Coup joué en mode exploration (variante hors de la partie). */
export interface ExploredMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: Side;
  fenBefore: string;
  fenAfter: string;
  cls: MoveClass | null; // null tant que le moteur n'a pas répondu
  bestSan: string;
}

export interface ExploreState {
  basePly: number; // position de la partie d'où l'on est parti
  baseFen: string;
  moves: ExploredMove[];
  evals: (PositionEval | null)[]; // evals[0] = position d'origine, evals[k] = après le coup k
  index: number; // position affichée dans la variante (0 = origine)
}

export const MOVE_LABELS: Record<MoveClass, string> = {
  brilliant: 'Brillant',
  great: 'Grand coup',
  best: 'Meilleur',
  excellent: 'Excellent',
  good: 'Bon',
  book: 'Théorique',
  inaccuracy: 'Imprécision',
  miss: 'Coup manqué',
  mistake: 'Erreur',
  blunder: 'Gaffe',
};

export const MOVE_LABELS_PLURAL: Record<MoveClass, string> = {
  brilliant: 'brillants',
  great: 'grands coups',
  best: 'meilleurs',
  excellent: 'excellents',
  good: 'bons',
  book: 'théoriques',
  inaccuracy: 'imprécisions',
  miss: 'coups manqués',
  mistake: 'erreurs',
  blunder: 'gaffes',
};

const DRAW_RESULTS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

/** Issue d'une partie du point de vue de `username` (en minuscules). */
export function outcomeFor(game: ChessComGame, username: string): 'win' | 'draw' | 'loss' {
  const me = game.white.username.toLowerCase() === username ? game.white : game.black;
  return me.result === 'win' ? 'win' : DRAW_RESULTS.includes(me.result) ? 'draw' : 'loss';
}

/** Un coup fautif d'une partie, transformé en problème à résoudre. */
export interface TrainingProblem {
  id: string;
  /** Révision espacée (problèmes ratés) : boîte de Leitner et prochaine date de révision (ms). */
  box?: number;
  due?: number;
  gameUrl: string;
  gameEndTime: number;
  opponent: string;
  ply: number; // numéro du demi-coup fautif (1 = premier coup des Blancs)
  color: Side; // camp du joueur
  fen: string; // position avant le coup fautif (le joueur est au trait)
  lastMove: [string, string] | null; // dernier coup de l'adversaire
  playedSan: string;
  playedUci: string;
  cls: MoveClass; // classe du coup joué en partie
  typed?: boolean; // classe établie depuis que le type « coup manqué » existe (absent : analyse plus ancienne)
  bestUci: string;
  bestSan: string;
  evalBefore: PositionEval; // analyse profonde de la position
  evalAfterPlayed: PositionEval; // après le coup fautif
}
