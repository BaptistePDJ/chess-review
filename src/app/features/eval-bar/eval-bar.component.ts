import { Component, computed, input } from '@angular/core';

/** Barre d'évaluation verticale : la partie claire représente l'avantage des Blancs. */
@Component({
  selector: 'app-eval-bar',
  standalone: true,
  template: `
    <div class="bar" [class.flip]="orientation() === 'black'" role="img" [attr.aria-label]="'Évaluation ' + label()">
      <div class="white" [style.height.%]="win()"></div>
      <span class="lbl" [class.bottom]="atBottom()" [class.dark]="whiteLeads()">{{ short() }}</span>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .bar { position: relative; height: 100%; min-height: 120px; background: #0e0b20; border-radius: 10px; overflow: hidden;
           overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; }
    .bar.flip { justify-content: flex-start; }
    .white { background: #f4f1ff; transition: height 300ms ease; }
    .lbl { position: absolute; left: 0; right: 0; top: 2px; text-align: center; font-size: .62rem;
           font-weight: 600; color: #f4f1ff; font-variant-numeric: tabular-nums; }
    .lbl.bottom { top: auto; bottom: 2px; }
    .lbl.dark { color: #0e0b20; }
    @media (prefers-reduced-motion: reduce) { .white { transition: none; } }
  `],
})
export class EvalBarComponent {
  /** Probabilité de gain des Blancs (0–100). */
  win = input.required<number>();
  label = input<string>('');
  orientation = input<'white' | 'black'>('white');

  /** Libellé compact pour la barre étroite : « +2.41 » devient « 2.4 », « #3 » reste « #3 ». */
  short = computed(() => {
    const l = this.label();
    const m = /^[+−-]?(\d+)\.(\d+)$/.exec(l);
    if (!m) return l;
    return +m[1] >= 10 ? m[1] : `${m[1]}.${m[2][0]}`;
  });

  whiteLeads = computed(() => this.win() >= 50);
  /** Le texte se place à la base de la couleur qui mène. */
  atBottom = computed(() => this.whiteLeads() === (this.orientation() === 'white'));
}
