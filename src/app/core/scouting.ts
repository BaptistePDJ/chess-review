import { FirstMoves, LeakHit, OpeningLeak, Repertoire, firstMoves, groupLeaks, leakOf } from './opening-leaks';
import { ChessComGame, Side, outcomeFor } from './models';
import { OpeningBookService } from './opening-book.service';

/**
 * Préparation contre un adversaire : ses ouvertures et ses points faibles, d'après ses parties publiques.
 * Tout vient des coups et des résultats (sans moteur) : quelques secondes pour des centaines de parties.
 */
export interface ScoutedGame {
  game: ChessComGame;
  color: Side;
  /** 1 victoire, 0,5 nulle, 0 défaite, pour l'adversaire étudié. */
  pts: number;
  moves: FirstMoves;
  family: string;
  /** Nombre de coups complets de la partie. */
  length: number;
  leak: LeakHit | null;
}

export interface Tally { n: number; score: number }
export interface FamilyLine extends Tally { family: string; color: Side }
export interface TreeMove extends Tally { uci: string; san: string }
export interface Insight { title: string; detail: string; family?: string; color?: Side }

export interface PlanMove extends Tally {
  /** Coup conseillé (« 1. d4 » ou « 1… c5 »). */
  label: string;
  /** Coups UCI jusqu'à la position obtenue, pour l'ouvrir dans l'explorateur. */
  path: string[];
  /** Vrai si le coup fait partie de ce que joue déjà l'utilisateur. */
  mine: boolean;
  /** Réaction la plus fréquente de l'adversaire. */
  reply?: { label: string; pct: number };
}
export interface Plan {
  white: PlanMove | null;
  /** Une ligne par premier coup habituel de l'adversaire. */
  black: { vs: string; pct: number; move: PlanMove | null }[];
}

export interface ScoutReport {
  all: Tally;
  white: Tally;
  black: Tally;
  families: FamilyLine[];
  weak: Insight[];
  strong: Insight[];
  leaks: OpeningLeak[];
}

/** En dessous, un pourcentage ne veut rien dire : la ligne n'est ni conseillée ni signalée. */
const MIN_GAMES = 4;
/** Écart de score (en points de %) à partir duquel une ouverture est dite faible ou forte. */
const GAP = 7;

/** Nombre de coups complets d'une partie, lu dans le texte du PGN (sans la rejouer). */
export function moveCount(pgn: string): number {
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ');
  let last = 0;
  for (const m of body.matchAll(/(?:^|\s)(\d+)\./g)) last = Math.max(last, +m[1]);
  return last;
}

/** Lit une partie du point de vue de `username` ; null s'il n'y joue pas ou si elle n'a pas de coup. */
export function scoutGame(game: ChessComGame, username: string, book: OpeningBookService): ScoutedGame | null {
  const me = username.toLowerCase();
  const white = game.white.username.toLowerCase() === me;
  if (!white && game.black.username.toLowerCase() !== me) return null;
  const moves = firstMoves(game.pgn);
  if (!moves) return null;
  const o = outcomeFor(game, me);
  return {
    game, moves,
    color: white ? 'w' : 'b',
    pts: o === 'win' ? 1 : o === 'draw' ? 0.5 : 0,
    family: book.identify(moves.fens)?.entry.family ?? '',
    length: moveCount(game.pgn),
    leak: leakOf(game, me, book, moves),
  };
}

const sum = (list: ScoutedGame[]) => list.reduce((a, g) => a + g.pts, 0);
export function tally(list: ScoutedGame[]): Tally {
  return { n: list.length, score: list.length ? Math.round((sum(list) / list.length) * 100) : 0 };
}

/** Score ramené vers la moyenne `base` du joueur : 3 défaites sur 4 parties pèsent moins que 30 sur 40. */
function steady(list: ScoutedGame[], base: number): number {
  const k = 5;
  return ((sum(list) + (k * base) / 100) / (list.length + k)) * 100;
}

function groupBy(list: ScoutedGame[], key: (g: ScoutedGame) => string | undefined): Map<string, ScoutedGame[]> {
  const out = new Map<string, ScoutedGame[]>();
  for (const g of list) {
    const k = key(g);
    if (k) out.set(k, [...(out.get(k) ?? []), g]);
  }
  return out;
}

const camp = (c: Side) => (c === 'w' ? 'Blancs' : 'Noirs');

export function scoutReport(list: ScoutedGame[]): ScoutReport {
  const all = tally(list);
  const byColor = { w: list.filter((g) => g.color === 'w'), b: list.filter((g) => g.color === 'b') };
  const groups = [...groupBy(list, (g) => (g.family ? `${g.color}|${g.family}` : undefined)).values()].map((games) => {
    const base = tally(byColor[games[0].color]).score;
    return { family: games[0].family, color: games[0].color, ...tally(games), delta: steady(games, base) - base };
  });
  const enough = groups.filter((f) => f.n >= MIN_GAMES);
  const insight = (f: (typeof groups)[number]): Insight => ({
    title: `${f.family} (${camp(f.color)})`,
    detail: `${f.score} % des points en ${f.n} parties, contre ${tally(byColor[f.color]).score} % avec les ${camp(f.color)} en général.`,
    family: f.family, color: f.color,
  });
  return {
    all,
    white: tally(byColor.w),
    black: tally(byColor.b),
    families: groups.sort((a, b) => b.n - a.n).map(({ family, color, n, score }) => ({ family, color, n, score })),
    weak: [
      ...enough.filter((f) => f.delta <= -GAP).sort((a, b) => a.delta - b.delta).slice(0, 3).map(insight),
      ...habits(list, all.score, byColor),
    ],
    strong: enough.filter((f) => f.delta >= GAP).sort((a, b) => b.delta - a.delta).slice(0, 2).map(insight),
    leaks: groupLeaks(list.map((g) => g.leak), 4),
  };
}

/** Points faibles hors ouvertures : camp, pendule, mats rapides, longueur des parties. */
function habits(list: ScoutedGame[], base: number, byColor: Record<Side, ScoutedGame[]>): Insight[] {
  const out: Insight[] = [];
  const w = tally(byColor.w);
  const b = tally(byColor.b);
  if (w.n >= 15 && b.n >= 15 && Math.abs(w.score - b.score) >= 12) {
    const [low, high, side] = w.score < b.score ? [w, b, 'w' as Side] : [b, w, 'b' as Side];
    out.push({
      title: `Moins à l'aise avec les ${camp(side)}`,
      detail: `${low.score} % des points, contre ${high.score} % avec les ${camp(side === 'w' ? 'b' : 'w')}.`,
    });
  }
  const losses = list.filter((g) => g.pts === 0);
  const result = (g: ScoutedGame) => (g.color === 'w' ? g.game.white : g.game.black).result;
  const timeouts = losses.filter((g) => result(g) === 'timeout').length;
  if (losses.length >= 8 && timeouts / losses.length >= 0.3) {
    out.push({
      title: 'Perd souvent au temps',
      detail: `${timeouts} de ses ${losses.length} défaites : garde de l'avance à la pendule et complique la position.`,
    });
  }
  const quick = losses.filter((g) => result(g) === 'checkmated' && g.length <= 25).length;
  if (quick >= 3 && quick / losses.length >= 0.15) {
    out.push({ title: 'Se fait mater vite', detail: `${quick} de ses ${losses.length} défaites sont des mats en 25 coups ou moins : attaque son roi.` });
  }
  const short = list.filter((g) => g.length <= 25);
  const long = list.filter((g) => g.length > 40);
  for (const [games, title, advice] of [
    [long, 'Faiblit dans les longues parties', "n'hésite pas à échanger et à jouer la finale."],
    [short, 'Fragile en début de partie', 'joue actif dès la sortie de l’ouverture.'],
  ] as const) {
    if (games.length < 10 || steady(games, base) > base - GAP) continue;
    const range = games === long ? 'de plus de 40 coups' : 'de 25 coups ou moins';
    out.push({ title, detail: `${tally(games).score} % des points dans ses ${games.length} parties ${range}, contre ${base} % en général : ${advice}` });
  }
  return out;
}

/** Parties de l'adversaire avec ce camp qui passent par ces coups (UCI, depuis le début). */
export function gamesAt(list: ScoutedGame[], color: Side, path: string[]): ScoutedGame[] {
  return list.filter((g) => g.color === color && path.every((u, i) => g.moves.ucis[i] === u));
}

/** Coups joués depuis cette position dans ses parties, les plus fréquents d'abord (score : celui de l'adversaire). */
export function nextMoves(list: ScoutedGame[], color: Side, path: string[]): TreeMove[] {
  const k = path.length;
  return [...groupBy(gamesAt(list, color, path), (g) => g.moves.ucis[k]).entries()]
    .map(([uci, games]) => ({ uci, san: games[0].moves.sans[k], ...tally(games) }))
    .sort((a, b) => b.n - a.n);
}

/**
 * Premiers coups conseillés : parmi ceux que l'utilisateur joue déjà (`mine`), celui contre lequel l'adversaire marque
 * le moins. Si aucun n'a été assez rencontré par l'adversaire, on regarde tous les coups.
 */
export function planAgainst(list: ScoutedGame[], mine: Repertoire | null): Plan {
  const pick = (color: Side, path: string[], known: string[]): PlanMove | null => {
    const games = gamesAt(list, color, path);
    const base = tally(games).score;
    const met = [...groupBy(games, (g) => g.moves.ucis[path.length]).values()]
      .filter((l) => l.length >= MIN_GAMES)
      .map((l) => ({ l, san: l[0].moves.sans[path.length], uci: l[0].moves.ucis[path.length] }));
    const own = met.filter((m) => known.includes(m.san));
    const best = (own.length ? own : met).sort((a, b) => steady(a.l, base) - steady(b.l, base))[0];
    if (!best) return null;
    const full = [...path, best.uci];
    const reply = nextMoves(list, color, full)[0];
    return {
      label: `1${color === 'b' ? '.' : '…'} ${best.san}`,
      path: full, mine: own.length > 0, ...tally(best.l),
      reply: reply && {
        label: color === 'b' ? `1… ${reply.san}` : `2. ${reply.san}`,
        pct: Math.round((reply.n / best.l.length) * 100),
      },
    };
  };
  const asWhite = list.filter((g) => g.color === 'w').length;
  return {
    white: pick('b', [], mine?.white.map((l) => l.move) ?? []),
    black: nextMoves(list, 'w', [])
      .filter((m) => m.n >= MIN_GAMES && m.n / asWhite >= 0.15)
      .slice(0, 3)
      .map((m) => ({
        vs: `1. ${m.san}`,
        pct: Math.round((m.n / asWhite) * 100),
        move: pick('w', [m.uci], mine?.black.find((b) => b.vs === m.san)?.replies.map((r) => r.move) ?? []),
      })),
  };
}
