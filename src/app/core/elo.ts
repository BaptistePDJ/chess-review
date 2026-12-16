/**
 * Estimation du « niveau de jeu » d'une partie à partir de la perte moyenne en centipions (ACPL).
 *
 * Principe (proche de ce que décrit chess.com : « comparer la qualité des coups à ce qu'on attend d'un joueur
 * de ce niveau ») : on compare l'ACPL observé à l'ACPL attendu à un niveau donné, puis on en déduit un niveau.
 *
 * Données d'ancrage (approximatives, issues de statistiques publiques sur de vraies parties) :
 *  - ACPL moyen par classement Lichess : 600→108, 1000→82, 1500→66, 2000→51, 2500→38, 2800→32 (chessstats.gg)
 *  - écart Lichess → Chess.com : ≈ +390 vers 1000, +260 vers 1500, +135 vers 2000, ≈ 0 vers 2500 (chesstriage.com)
 * Ces valeurs viennent d'analyses bien plus profondes que les nôtres : un facteur de calibrage, appris sur tes propres
 * parties analysées (les deux joueurs de chaque partie), corrige l'écart de profondeur et de moteur.
 */

const ACPL_BY_LICHESS: [number, number][] = [[600, 108.2], [1000, 82.4], [1500, 65.9], [2000, 51.3], [2500, 38.4], [2800, 32.0]];
const LICHESS_MINUS_CHESSCOM: [number, number][] = [[1390, 390], [1760, 260], [2135, 135], [2500, 0]];

/** Interpolation linéaire par morceaux (points triés par x) ; prolonge les extrémités avec la pente du dernier segment. */
function lin(points: [number, number][], x: number, extrapolate: boolean): number {
  const n = points.length;
  if (x <= points[0][0]) {
    if (!extrapolate) return points[0][1];
    const [x0, y0] = points[0];
    const [x1, y1] = points[1];
    return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
  }
  if (x >= points[n - 1][0]) {
    if (!extrapolate) return points[n - 1][1];
    const [x0, y0] = points[n - 2];
    const [x1, y1] = points[n - 1];
    return y1 + ((x - x1) * (y1 - y0)) / (x1 - x0);
  }
  for (let i = 1; i < n; i++) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
    }
  }
  return points[n - 1][1];
}

const LN_ACPL: [number, number][] = ACPL_BY_LICHESS.map(([r, a]) => [r, Math.log(a)]);
const RATING_BY_LN_ACPL: [number, number][] = [...LN_ACPL].reverse().map(([r, la]) => [la, r]);

export const lichessToChesscom = (l: number): number => l - lin(LICHESS_MINUS_CHESSCOM, l, false);

export function chesscomToLichess(c: number): number {
  let lo = 0;
  let hi = 4500;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (lichessToChesscom(mid) < c) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** ACPL attendu d'un joueur de ce classement Chess.com. */
export function expectedAcpl(chesscomRating: number): number {
  return Math.exp(lin(LN_ACPL, chesscomToLichess(chesscomRating), true));
}

/** Niveau (échelle Chess.com) qui produit en moyenne cet ACPL. */
export function ratingFromAcpl(acpl: number): number {
  const lichess = lin(RATING_BY_LN_ACPL, Math.log(Math.max(acpl, 1)), true);
  return lichessToChesscom(lichess);
}

// ---------- calibrage sur les parties analysées ----------
const calibKey = (depth: number) => `chess-review:elo-calib:v1:${depth}`;
const MAX_GAMES = 60;

export interface Calibration {
  /** ACPL observé / ACPL attendu au niveau des joueurs : < 1 si notre moteur « voit » moins d'erreurs que la référence. */
  factor: number;
  games: number;
}

function readCalib(depth: number): Record<string, number[]> {
  try {
    return JSON.parse(localStorage.getItem(calibKey(depth)) ?? '{}');
  } catch {
    return {};
  }
}

/** Enregistre le rapport ACPL observé / attendu des deux joueurs d'une partie (classements connus). */
export function recordCalibration(depth: number, gameId: string, samples: { rating: number; acpl: number }[]): void {
  const ratios = samples.filter((s) => s.rating > 0 && s.acpl > 0).map((s) => s.acpl / expectedAcpl(s.rating));
  if (!ratios.length) return;
  try {
    const all = readCalib(depth);
    delete all[gameId];
    all[gameId] = ratios;
    for (const key of Object.keys(all).slice(0, Math.max(0, Object.keys(all).length - MAX_GAMES))) delete all[key];
    localStorage.setItem(calibKey(depth), JSON.stringify(all));
  } catch {
    /* stockage indisponible */
  }
}

/** Facteur de calibrage (médiane) : appliqué seulement à partir de 3 parties pour éviter le bruit. */
export function calibration(depth: number): Calibration {
  const all = readCalib(depth);
  const ratios = Object.values(all).flat().sort((a, b) => a - b);
  const games = Object.keys(all).length;
  if (games < 3 || !ratios.length) return { factor: 1, games };
  const mid = Math.floor(ratios.length / 2);
  return { factor: ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2, games };
}

/**
 * Niveau de jeu estimé d'un joueur sur une partie. Avec un classement connu, l'estimation est rapprochée de
 * celui-ci d'autant plus que la partie est courte (une partie est un petit échantillon).
 */
export function gameRating(acpl: number, rating: number, movesPerSide: number, calib: Calibration): number {
  const raw = Math.max(300, Math.min(3000, ratingFromAcpl(acpl / calib.factor)));
  const value = rating > 0 ? rating + Math.min(0.8, movesPerSide / 50) * (raw - rating) : raw;
  return Math.round(value / 10) * 10;
}
