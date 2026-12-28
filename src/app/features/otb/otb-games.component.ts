import { Component, computed, inject, output, signal } from '@angular/core';
import { OtbGame, OtbGamesService } from '../../core/otb-games.service';

/** Accueil : bouton « Saisir une partie » et parties déjà saisies. */
@Component({
  selector: 'app-otb-games',
  standalone: true,
  template: `
    <button class="new" (click)="create.emit()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5z"/><path d="M8 9h3M8 13h3M8 17h3M14 13h2M14 17h2"/></svg>
      <span><b>Saisir une partie</b><small>Jouée sur un vrai échiquier, coup par coup</small></span>
    </button>
    @if (otb.list().length) {
      <section class="card">
        <button class="toggle" (click)="toggled.set(!open())" [attr.aria-expanded]="open()">{{ open() ? '▾' : '▸' }} Mes parties saisies ({{ otb.list().length }})</button>
        @if (open()) {
          <ul>
            @for (g of otb.list(); track g.id) {
              <li>
                <button class="game" (click)="g.result ? review.emit(g) : edit.emit(g)">
                  <b>{{ g.opponent ? 'Contre ' + g.opponent : 'Adversaire non précisé' }}</b>
                  <small>{{ day(g.date) }} · {{ g.color === 'w' ? 'Blancs' : 'Noirs' }} · {{ count(g) }} ·
                    @switch (g.result) {
                      @case ('win') { <span class="win">Victoire</span> }
                      @case ('loss') { <span class="loss">Défaite</span> }
                      @case ('draw') { Nulle }
                      @default { <span class="todo">Saisie à terminer</span> }
                    }
                  </small>
                </button>
                @if (g.result) { <button class="act" (click)="edit.emit(g)" [attr.aria-label]="'Corriger la partie ' + label(g)">✎</button> }
                @if (removing() === g.id) {
                  <button class="act del" (click)="otb.remove(g.id)">Supprimer</button>
                } @else {
                  <button class="act" (click)="removing.set(g.id)" [attr.aria-label]="'Supprimer la partie ' + label(g)">✕</button>
                }
              </li>
            }
          </ul>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: grid; gap: .8rem; }
    .new { display: flex; align-items: center; gap: .9rem; text-align: left; padding: .8rem 1rem; border-radius: var(--radius); background: var(--panel); box-shadow: 0 4px 0 var(--depth); }
    .new svg { width: 2.2rem; height: 2.2rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; color: var(--accent-ink); }
    .new span, .game { display: grid; gap: .1rem; min-width: 0; }
    b { font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
    small { color: var(--muted); font-weight: 400; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .8rem 1rem; display: grid; gap: .8rem; }
    .toggle { justify-self: start; background: transparent; box-shadow: none; border: 0; padding: 0; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
    li { display: flex; gap: .4rem; align-items: center; }
    .game { flex: 1; text-align: left; padding: .5rem .7rem; }
    .win { color: var(--win-ink); } .loss, .del { color: var(--loss-ink); } .todo { color: var(--accent-ink); font-weight: 700; }
    .act { padding: .4rem .7rem; }
  `],
})
export class OtbGamesComponent {
  readonly otb = inject(OtbGamesService);
  create = output<void>();
  edit = output<OtbGame>();
  review = output<OtbGame>();
  removing = signal('');
  /** Ouverture choisie ; par défaut, la liste est dépliée quand une saisie reste à terminer. */
  toggled = signal<boolean | null>(null);
  open = computed(() => this.toggled() ?? this.otb.list().some((g) => !g.result));

  count(g: OtbGame): string {
    const n = Math.ceil(g.moves.length / 2);
    return `${n} coup${n > 1 ? 's' : ''}`;
  }

  day(date: string): string {
    return new Date(`${date}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  label(g: OtbGame): string {
    return `${g.opponent ? 'contre ' + g.opponent + ' ' : ''}du ${this.day(g.date)}`;
  }
}
