import { Component, signal } from '@angular/core';

const KEY = 'chess-review:seen-news';
const VERSION = '2026-12-30';

/** Carte « Nouveautés » affichée une fois après la mise à jour, pour faire découvrir les nouvelles fonctions. */
@Component({
  selector: 'app-whats-new',
  standalone: true,
  template: `
    @if (visible()) {
      <section class="news" aria-labelledby="news-title">
        <header>
          <h2 id="news-title">Nouveautés</h2>
          <button class="x" (click)="dismiss()" aria-label="Fermer les nouveautés">✕</button>
        </header>
        <ul>
          <li><b>Nouveau</b> : <b>exercices plus détaillés</b>, tirés aussi de tes victoires et de tes nulles : ton coup en partie, pourquoi c'était une faute, les autres coups, et le choix du type (gaffes, erreurs, coups manqués)</li>
          <li><b>Nouveau</b> : <b>saisis une partie</b> jouée sur un vrai échiquier, coup par coup, pour l'analyser comme une partie en ligne</li>
          <li><b>Nouveau</b> : <b>prépare un adversaire</b> : entre son pseudo pour voir ses ouvertures, ses points faibles et quoi jouer contre lui</li>
          <li><b>Nouveau</b> : <b>joue contre Stockfish</b>, au niveau de ton choix, depuis une position scannée ou une de tes erreurs</li>
          <li><b>Nouveau</b> : <b>partage une capture d'écran</b> d'échiquier vers l'appli : le scan s'ouvre dessus</li>
          <li><b>Récent</b> : <b>scanne un échiquier</b> (vrai, livre ou écran) pour analyser et garder la position</li>
          <li><b>Aussi</b> : parties <b>Lichess</b>, <b>finales</b> de tes parties contre Stockfish, <b>plans</b> après l'ouverture, bilan <b>à voix haute</b>, notification « bilan prêt », synchro entre appareils</li>
          <li><b>Analyse 2× plus rapide</b>, aperçu en 2 secondes, et tes dernières parties déjà analysées à l'ouverture</li>
          <li><b>Bilan</b> : résumé en clair, tournant de la partie, « ⚠ Que menace l'adversaire ? », « 🎯 Retrouve un meilleur coup », moteur à ton niveau</li>
          <li><b>Progrès</b> : ton classement, ta semaine, ton score selon le niveau adverse, ta précision par phase</li>
          <li><b>Entraînement</b> : tes fautes typiques, tes ratés en révision espacée, problème du jour, série 🔥</li>
          <li><b>Ouvertures</b> : ton répertoire réel et là où tu quittes la théorie</li>
          <li><b>Confort</b> : hors ligne, tirer pour actualiser, thème clair, 5 échiquiers, sons, réglages ⚙</li>
        </ul>
        <button class="ok" (click)="dismiss()">C'est parti</button>
      </section>
    }
  `,
  styles: [`
    .news { background: linear-gradient(160deg, var(--panel), var(--panel-2)); border: 1px solid var(--accent); border-radius: var(--radius);
            padding: .9rem 1rem; display: grid; gap: .5rem; animation: fade-up 250ms ease-out; }
    header { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-family: var(--serif); font-weight: 600; font-size: 1.2rem; }
    .x { background: none; box-shadow: none; border-color: transparent; }
    ul { margin: 0; padding-left: 1.1rem; display: grid; gap: .3rem; font-size: .9rem; }
    .ok { justify-self: start; background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
  `],
})
export class WhatsNewComponent {
  visible = signal(this.read() !== VERSION);

  dismiss(): void {
    this.visible.set(false);
    try {
      localStorage.setItem(KEY, VERSION);
    } catch {
      /* stockage indisponible */
    }
  }

  private read(): string {
    try {
      return localStorage.getItem(KEY) ?? '';
    } catch {
      return '';
    }
  }
}
