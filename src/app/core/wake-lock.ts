/**
 * Garde l'écran allumé pendant une longue analyse (série de parties, recherche d'exercices) : téléphone en veille,
 * les moteurs seraient suspendus. Sans API Wake Lock (ou refus), ne fait rien. Renvoie la fonction de libération.
 */
export async function keepAwake(): Promise<() => void> {
  type Sentinel = { release(): Promise<void>; released?: boolean };
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock;
  if (!wl) return () => {};
  let sentinel: Sentinel | null = null;
  let done = false;
  const acquire = async () => {
    try {
      sentinel = await wl.request('screen');
    } catch {
      sentinel = null; // refusé (économie d'énergie, onglet masqué) : on continue sans
    }
  };
  // Le verrou tombe quand l'appli passe en arrière-plan : on le reprend au retour.
  const onVisible = () => {
    if (!done && document.visibilityState === 'visible' && (!sentinel || sentinel.released)) void acquire();
  };
  await acquire();
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    done = true;
    document.removeEventListener('visibilitychange', onVisible);
    void sentinel?.release().catch(() => {});
  };
}
