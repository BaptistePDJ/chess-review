import { Component, computed, input } from '@angular/core';
import { planFor } from '../../core/opening-plans';

/** Plans de jeu typiques après l'ouverture : structure, tes idées, celles de l'adversaire. */
@Component({
  selector: 'app-opening-plan',
  standalone: true,
  template: `
    @if (plan(); as p) {
      <details class="plan" [open]="open()">
        <summary>Plans après l'ouverture</summary>
        <p class="st">{{ p.structure }}</p>
        <p class="who">Avec les {{ color() === 'w' ? 'Blancs' : 'Noirs' }} (toi)</p>
        <ul>@for (l of mine(); track $index) { <li>{{ l }}</li> }</ul>
        <p class="who">Ce que cherche l'adversaire</p>
        <ul class="opp">@for (l of theirs(); track $index) { <li>{{ l }}</li> }</ul>
      </details>
    }
  `,
  styles: [`
    .plan { background: var(--panel); border-radius: var(--radius); padding: .55rem .8rem; font-size: .9rem; }
    summary { cursor: pointer; font-weight: 600; min-height: 32px; display: flex; align-items: center; }
    .st { margin: .3rem 0; color: var(--muted); }
    .who { margin: .5rem 0 .15rem; font-weight: 600; font-size: .85rem; }
    ul { margin: 0; padding-left: 1.1rem; display: grid; gap: .25rem; line-height: 1.35; }
    .opp { color: var(--muted); }
  `],
})
export class OpeningPlanComponent {
  family = input.required<string>();
  color = input<'w' | 'b'>('w');
  open = input(false);
  plan = computed(() => planFor(this.family()));
  mine = computed(() => this.plan()?.[this.color()] ?? []);
  theirs = computed(() => this.plan()?.[this.color() === 'w' ? 'b' : 'w'] ?? []);
}
