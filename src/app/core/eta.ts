/**
 * Estimation du temps restant d'une tâche longue à partir de sa fraction accomplie.
 * Rien n'est affiché tant que l'estimation n'est pas fiable (trop tôt ou trop peu avancé).
 */
export function etaLabel(startedAt: number, fraction: number, now = Date.now()): string {
  const elapsed = now - startedAt;
  if (!startedAt || fraction < 0.05 || fraction >= 1 || elapsed < 4000) return '';
  const left = (elapsed * (1 - fraction)) / fraction / 1000;
  if (left < 50) return '≈ moins d’une minute restante';
  const min = Math.round(left / 60);
  return `≈ ${min} min restante${min > 1 ? 's' : ''}`;
}
