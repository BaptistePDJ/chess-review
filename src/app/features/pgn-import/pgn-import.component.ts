import { Component, input, output, signal } from '@angular/core';
import { ChessComGame } from '../../core/models';
import { parsePgnText } from '../../core/pgn-import';

/** Import d'un PGN (collé ou fichier .pgn) pour analyser une partie jouée ailleurs. */
@Component({
  selector: 'app-pgn-import',
  standalone: true,
  template: `
    <div class="card">
      <button class="toggle" (click)="open.set(!open())" [attr.aria-expanded]="open()">
        {{ open() ? '▾' : '▸' }} Importer un PGN
      </button>

      @if (open()) {
        <div class="body" (dragover)="$event.preventDefault()" (drop)="onDrop($event)">
          <textarea
            rows="8" placeholder="Colle ici un PGN (une ou plusieurs parties), ou dépose un fichier .pgn…"
            aria-label="PGN à analyser" [value]="text()" (input)="text.set($any($event.target).value)"></textarea>

          <div class="row">
            <label class="file">Fichier .pgn
              <input type="file" accept=".pgn,.txt,text/plain" (change)="onFile($event)" />
            </label>
            <label>Point de vue
              <select [value]="viewer()" (change)="viewer.set($any($event.target).value)">
                <option value="auto">Automatique</option>
                <option value="w">Blancs</option>
                <option value="b">Noirs</option>
              </select>
            </label>
            <button class="primary" (click)="analyze()" [disabled]="!text().trim()">Analyser</button>
          </div>
          <p class="hint">
            « Automatique » prend le camp de ton pseudo chess.com s'il apparaît dans la partie, sinon les Blancs.
          </p>

          @for (e of errors(); track $index) { <p class="error">{{ e }}</p> }

          @if (games().length > 1) {
            <p class="sub">{{ games().length }} parties trouvées : choisis laquelle analyser.</p>
            <div class="list">
              @for (g of games(); track g.url) {
                <button class="row-game" (click)="emit(g)">
                  <strong>{{ g.white.username }} – {{ g.black.username }}</strong>
                  <span class="muted">{{ resultLabel(g) }} · {{ dateLabel(g) }}</span>
                </button>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .card { background: var(--panel); border-radius: 8px; padding: .8rem 1rem; display: grid; gap: .8rem; }
    .toggle { justify-self: start; background: transparent; border: 0; padding: 0; font-weight: 600; }
    .body { display: grid; gap: .7rem; }
    textarea { background: var(--ink); border: 1px solid var(--line); border-radius: 6px; padding: .6rem; width: 100%;
               font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .85rem; resize: vertical; }
    .row { display: flex; gap: .8rem; align-items: center; flex-wrap: wrap; }
    .row label { display: flex; gap: .4rem; align-items: center; color: var(--muted); font-size: .9rem; }
    select { background: var(--ink); border: 1px solid var(--line); border-radius: 6px; padding: .35rem .5rem; }
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; margin-left: auto; }
    .hint, .muted { color: var(--muted); font-size: .85rem; margin: 0; }
    .error { color: var(--blunder); margin: 0; }
    .sub { font-weight: 600; margin: 0; }
    .list { display: grid; gap: .3rem; max-height: 320px; overflow: auto; }
    .row-game { display: flex; justify-content: space-between; gap: .8rem; text-align: left; flex-wrap: wrap; }
  `],
})
export class PgnImportComponent {
  /** Pseudo chess.com chargé (sert au point de vue « automatique »). */
  username = input('');
  /** Partie à analyser et pseudo (en minuscules) du point de vue choisi. */
  pick = output<{ game: ChessComGame; viewer: string }>();

  open = signal(false);
  text = signal('');
  viewer = signal<'auto' | 'w' | 'b'>('auto');
  errors = signal<string[]>([]);
  games = signal<ChessComGame[]>([]);

  analyze(): void {
    const { games, errors } = parsePgnText(this.text());
    this.errors.set(errors);
    this.games.set([]);
    if (games.length === 1) this.emit(games[0]);
    else if (games.length > 1) this.games.set(games);
  }

  emit(game: ChessComGame): void {
    this.pick.emit({ game, viewer: this.viewerFor(game) });
  }

  private viewerFor(game: ChessComGame): string {
    const white = game.white.username.toLowerCase();
    const black = game.black.username.toLowerCase();
    const choice = this.viewer();
    if (choice === 'w') return white;
    if (choice === 'b') return black;
    return this.username().trim().toLowerCase() === black ? black : white;
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // permet de re-sélectionner le même fichier
    if (file) await this.load(file);
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) await this.load(file);
  }

  private async load(file: File): Promise<void> {
    this.text.set(await file.text());
    this.analyze();
  }

  resultLabel(g: ChessComGame): string {
    if (g.white.result === 'win') return '1-0';
    if (g.black.result === 'win') return '0-1';
    return g.white.result === 'agreed' ? '½-½' : '*';
  }

  dateLabel(g: ChessComGame): string {
    return new Date(g.end_time * 1000).toLocaleDateString('fr-FR');
  }
}
