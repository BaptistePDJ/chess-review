import { explainAttempt } from './explain';
import { MoveClass, PositionEval, TrainingProblem } from './models';
import { ReviewService, winPct } from './review.service';

/** Un coup possible dans la position d'un exercice. */
export interface ProblemMove {
  uci: string;
  san: string;
  cls: MoveClass;
  eval: { cp: number; mate: number | null };
  /** Meilleur coup, coup joué en partie, essai pendant l'exercice ; aucun : autre coup trouvé par le moteur. */
  tags: ('best' | 'game' | 'attempt')[];
}

const moverPct = (p: TrainingProblem, cp: number) => (p.color === 'w' ? winPct(cp) : 100 - winPct(cp));

/** Chances de gain du joueur (0–100, arrondies) avant et après le coup joué en partie. */
export function winDrop(p: TrainingProblem): { before: number; after: number; drop: number } {
  const before = Math.round(moverPct(p, p.evalBefore.cp));
  const after = Math.round(moverPct(p, p.evalAfterPlayed.cp));
  return { before, after, drop: Math.max(0, before - after) };
}

const A_CLASS: Partial<Record<MoveClass, string>> = {
  miss: 'un coup manqué', mistake: 'une erreur', blunder: 'une gaffe',
};
export const withArticle = (cls: MoveClass): string => A_CLASS[cls] ?? 'une faute';

/** Pourquoi le coup joué en partie était une faute : l'occasion laissée, les chances perdues, puis la réfutation. */
export function explainPlayed(p: TrainingProblem): string[] {
  const { before, after } = winDrop(p);
  const lines: string[] = [];
  if (p.cls === 'miss') {
    const mate = p.evalBefore.mate === null ? 0 : p.color === 'w' ? p.evalBefore.mate : -p.evalBefore.mate;
    lines.push(mate > 0
      ? `Tu avais un mat en ${mate} : l'occasion est passée.`
      : "Ton adversaire venait de se tromper : c'était l'occasion d'en profiter.");
  }
  lines.push(`Tes chances de gain sont passées de ${before}\u00a0% à ${after}\u00a0%.`);
  return [
    ...lines,
    ...explainAttempt({ fen: p.fen, color: p.color, attemptUci: p.playedUci, evalBefore: p.evalBefore, evalAfter: p.evalAfterPlayed }),
  ];
}

/**
 * Les coups à comparer, du meilleur au moins bon : meilleur coup, autres lignes du moteur (`search`, MultiPV),
 * essais de l'exercice et coup joué en partie. Chaque coup n'apparaît qu'une fois.
 */
export function problemMoves(
  p: TrainingProblem,
  search: PositionEval | null,
  attempts: ProblemMove[],
  reviews: Pick<ReviewService, 'judge' | 'sanOf'>,
): ProblemMove[] {
  const best: ProblemMove = { uci: p.bestUci, san: p.bestSan, cls: 'best', eval: p.evalBefore, tags: ['best'] };
  const byUci = new Map<string, ProblemMove>();
  byUci.set(p.playedUci, { uci: p.playedUci, san: p.playedSan, cls: p.cls, eval: p.evalAfterPlayed, tags: ['game'] });
  for (const a of attempts) {
    if (a.uci === p.bestUci) continue;
    const known = byUci.get(a.uci);
    if (!known) byUci.set(a.uci, { ...a, tags: ['attempt'] });
    else if (!known.tags.includes('attempt')) known.tags.push('attempt');
  }
  for (const l of search?.lines ?? []) {
    const uci = l.pv[0];
    if (!uci || uci === p.bestUci || byUci.has(uci)) continue;
    const san = reviews.sanOf(p.fen, uci);
    if (!san) continue;
    const { cls } = reviews.judge(p.evalBefore, { ...l, bestMove: '' }, p.color, uci, p.fen);
    // Une seule ligne « Meilleur » : un coup équivalent est « Excellent ».
    byUci.set(uci, { uci, san, cls: cls === 'best' ? 'excellent' : cls, eval: { cp: l.cp, mate: l.mate }, tags: [] });
  }
  const sign = p.color === 'w' ? 1 : -1;
  return [best, ...[...byUci.values()].sort((a, b) => sign * (b.eval.cp - a.eval.cp))];
}
