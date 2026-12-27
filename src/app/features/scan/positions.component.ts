import { Component, inject, output, signal } from '@angular/core';
import { SavedPosition, SavedPositionsService } from '../../core/saved-positions.service';
import { gridOf } from '../../core/scan/position';
import { PositionGridComponent } from './position-grid.component';

/** Accueil : bouton « Scanner un échiquier » et positions enregistrées. */
@Component({
  selector: 'app-positions',
  standalone: true,
  imports: [PositionGridComponent],
  template: `
    <button class="scan" (click)="scan.emit()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 8h4v4H8zM12 12h4v4h-4z" fill="currentColor"/></svg>
      <span><b>Scanner un échiquier</b><small>Photo, livre ou écran</small></span>
    </button>
    @if (saved.list().length) {
      <section class="card">
        <button class="toggle" (click)="open.set(!open())" [attr.aria-expanded]="open()">{{ open() ? '▾' : '▸' }} Mes positions ({{ saved.list().length }})</button>
        @if (open()) {
          <ul>
            @for (p of saved.list(); track p.fen) {
              <li>
                @if (renaming() === p.fen) {
                  <form (submit)="rename($event, p, name.value)">
                    <input #name [value]="p.name" aria-label="Nom de la position" maxlength="60" enterkeyhint="done" />
                    <button type="submit" class="primary">OK</button>
                  </form>
                } @else {
                  <button class="pos" (click)="openPosition.emit(p)">
                    <app-position-grid class="mini" [grid]="gridOf(p.fen)" [bottom]="p.bottom" />
                    <span><b>{{ p.name }}</b><small>Trait aux {{ p.fen.includes(' w ') ? 'Blancs' : 'Noirs' }}</small></span>
                  </button>
                  <button class="act" (click)="renaming.set(p.fen); removing.set('')" [attr.aria-label]="'Renommer ' + p.name">✎</button>
                  @if (removing() === p.fen) {
                    <button class="act del" (click)="saved.remove(p.fen)">Supprimer</button>
                  } @else {
                    <button class="act" (click)="removing.set(p.fen)" [attr.aria-label]="'Supprimer ' + p.name">✕</button>
                  }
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
    .scan { display: flex; align-items: center; gap: .9rem; text-align: left; padding: .8rem 1rem; border-radius: var(--radius); background: var(--panel); box-shadow: 0 4px 0 var(--depth); }
    .scan svg { width: 2.2rem; height: 2.2rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; color: var(--accent-ink); }
    span { display: grid; gap: .1rem; min-width: 0; } b { font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
    small { color: var(--muted); font-weight: 400; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .8rem 1rem; display: grid; gap: .8rem; }
    .toggle { justify-self: start; background: transparent; box-shadow: none; border: 0; padding: 0; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
    li { display: flex; gap: .4rem; align-items: center; }
    .pos { flex: 1; min-width: 0; display: flex; gap: .8rem; align-items: center; text-align: left; padding: .5rem; }
    .mini { width: 4.6rem; flex: none; border-radius: 4px; overflow: hidden; }
    .act { padding: .4rem .7rem; } .del { color: var(--loss-ink); }
    form { display: flex; gap: .4rem; width: 100%; } input { flex: 1; min-width: 0; padding: .5rem .7rem; }
  `],
})
export class PositionsComponent {
  readonly saved = inject(SavedPositionsService);
  scan = output<void>();
  openPosition = output<SavedPosition>({ alias: 'open' });
  open = signal(false);
  renaming = signal('');
  removing = signal('');
  gridOf = gridOf;

  rename(e: Event, p: SavedPosition, name: string): void {
    e.preventDefault();
    this.saved.rename(p.fen, name);
    this.renaming.set('');
  }
}
