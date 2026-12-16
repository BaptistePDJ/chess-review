/**
 * Précision d'un coup et d'une partie, selon l'algorithme documenté et open source de Lichess
 * (lila / modules/analyse/src/main/AccuracyPercent.scala).
 * Chess.com utilise son propre algorithme (CAPS2), non publié : les chiffres ne seront donc jamais identiques.
 */

/** Précision d'un coup (0–100) à partir de la probabilité de gain du joueur avant et après son coup. */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1)); // +1 : bonus d'incertitude (analyse imparfaite)
}

function stdev(xs: number[]): number {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
}

/**
 * Précision d'une partie : moyenne de (moyenne des précisions pondérée par la volatilité de la fenêtre de coups)
 * et de (moyenne harmonique des précisions). Les erreurs pèsent donc beaucoup plus qu'avec une moyenne simple.
 *
 * @param whitePct probabilité de gain des Blancs (0–100) pour chaque position, de la position initiale à la dernière
 * @param startColor camp qui joue le premier coup de la liste
 */
export function gameAccuracy(whitePct: number[], startColor: 'w' | 'b' = 'w'): Record<'w' | 'b', number> {
  const n = whitePct.length - 1; // nombre de demi-coups
  if (n < 1) return { w: 100, b: 100 };

  const size = Math.min(8, Math.max(2, Math.floor(n / 10)));
  const windows: number[][] = [];
  for (let i = 0; i < Math.min(size, whitePct.length) - 2; i++) windows.push(whitePct.slice(0, size));
  if (whitePct.length < size) windows.push(whitePct);
  for (let i = 0; i + size <= whitePct.length; i++) windows.push(whitePct.slice(i, i + size));
  const weights = windows.map((w) => Math.min(12, Math.max(0.5, stdev(w))));

  const acc = { w: { weighted: 0, total: 0, inverse: 0, count: 0, zero: false }, b: { weighted: 0, total: 0, inverse: 0, count: 0, zero: false } };
  for (let i = 0; i < n; i++) {
    const color: 'w' | 'b' = (i % 2 === 0) === (startColor === 'w') ? 'w' : 'b';
    const prev = whitePct[i];
    const next = whitePct[i + 1];
    const a = color === 'w' ? moveAccuracy(prev, next) : moveAccuracy(100 - prev, 100 - next);
    const weight = weights[i] ?? 0.5;
    const s = acc[color];
    s.weighted += a * weight;
    s.total += weight;
    s.count++;
    if (a <= 0) s.zero = true;
    else s.inverse += 1 / a;
  }

  const result = (s: (typeof acc)['w']) => {
    if (!s.count) return 100;
    const weighted = s.weighted / s.total;
    const harmonic = s.zero ? 0 : s.count / s.inverse;
    return (weighted + harmonic) / 2;
  };
  return { w: result(acc.w), b: result(acc.b) };
}
