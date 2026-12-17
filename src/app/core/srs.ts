/**
 * Révision espacée des problèmes ratés (boîtes de Leitner) : raté → à revoir tout de suite ; trouvé du premier coup →
 * revient 1 jour puis 3 jours plus tard ; trois réussites d'affilée et il sort de la liste.
 */
export interface Scheduled {
  box?: number;
  due?: number; // ms ; absent = à revoir maintenant
}

export type ReviewOutcome = 'first' | 'retry' | 'failed';

const DAY = 86_400_000;
const DELAYS = [0, 1, 3]; // jours avant la prochaine révision, selon la boîte
export const MASTERED_BOX = 3;

export function isDue(p: Scheduled, now = Date.now()): boolean {
  return !p.due || p.due <= now;
}

/** Nouvelle planification après une tentative ; null = maîtrisé (à retirer de la liste). */
export function reschedule<T extends Scheduled>(p: T, outcome: ReviewOutcome, now = Date.now()): T | null {
  if (outcome === 'first') {
    const box = (p.box ?? 0) + 1;
    return box >= MASTERED_BOX ? null : { ...p, box, due: now + DELAYS[box] * DAY };
  }
  // Trouvé après plusieurs essais : demain ; raté : tout de suite.
  return { ...p, box: 0, due: outcome === 'retry' ? now + DAY : now };
}

/** Nombre de problèmes à revoir maintenant dans une liste enregistrée. */
export function dueCount(list: Scheduled[], now = Date.now()): number {
  return list.filter((p) => isDue(p, now)).length;
}
