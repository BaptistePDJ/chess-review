import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { ChessComService } from './core/chesscom.service';
import { ChessComGame } from './core/models';
import { GameListComponent } from './features/game-list/game-list.component';
import { OpeningsComponent } from './features/openings/openings.component';
import { PgnImportComponent } from './features/pgn-import/pgn-import.component';
import { ReviewComponent } from './features/review/review.component';
import { SettingsComponent } from './features/settings/settings.component';
import { TrainingComponent } from './features/training/training.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [GameListComponent, OpeningsComponent, PgnImportComponent, ReviewComponent, SettingsComponent, TrainingComponent],
  template: `
    <main>
      <header class="top">
        <h1>Bilan de partie</h1>
        <div class="search">
          <input #u placeholder="Pseudo chess.com" (keydown.enter)="search(u.value)" aria-label="Pseudo chess.com" />
          <button (click)="search(u.value)" [disabled]="loading()">Charger les parties</button>
        </div>
      </header>

      @if (error()) { <p class="error">{{ error() }}</p> }
      @if (loading()) { <p class="muted">Chargement des parties…</p> }

      <nav class="tabs" aria-label="Sections">
        <button [class.on]="tab() === 'games'" (click)="setTab('games')">Parties</button>
        <button [class.on]="tab() === 'training'" (click)="setTab('training')">Entraînement</button>
        <button [class.on]="tab() === 'openings'" (click)="setTab('openings')">Ouvertures</button>
        <button [class.on]="tab() === 'settings'" (click)="setTab('settings')">Paramètres</button>
      </nav>

      <div [hidden]="tab() !== 'games'" class="pane">
        <div [hidden]="!!selected()" class="pane">
          <app-pgn-import [username]="username()" (pick)="openImported($event)" />
          @if (games().length) {
            <app-game-list [games]="games()" [username]="username()" (pick)="openGame($event)" />
          } @else if (!loading()) {
            <p class="muted">Entre un pseudo chess.com pour lister ses dernières parties, ou importe un PGN, puis choisis une partie à analyser.</p>
          }
        </div>
        @if (selected(); as g) {
          <button class="back" (click)="selected.set(null)">← Retour</button>
          <app-review [game]="g" [username]="reviewUser()" />
        }
      </div>

      <div [hidden]="tab() !== 'training'" class="pane">
        @if (username()) {
          <app-training [username]="username()" />
        } @else {
          <div class="empty">
            <h2>Travaille tes erreurs</h2>
            <p class="muted">Entre ton pseudo chess.com pour retrouver les erreurs de tes dernières défaites.</p>
            <div class="search">
              <input #t placeholder="Pseudo chess.com" (keydown.enter)="search(t.value)" aria-label="Pseudo chess.com" />
              <button class="primary" (click)="search(t.value)" [disabled]="loading()">Valider</button>
            </div>
          </div>
        }
      </div>

      @if (visited().openings) {
        <div [hidden]="tab() !== 'openings'" class="pane">
          <app-openings />
        </div>
      }

      <div [hidden]="tab() !== 'settings'" class="pane">
        <app-settings />
      </div>
    </main>
  `,
  styles: [`
    main { max-width: 1100px; margin: 0 auto; padding: 1.5rem 1rem 3rem; display: grid; gap: 1rem; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    h1 { font-family: var(--serif); font-weight: 600; font-size: 1.8rem; margin: 0; }
    .search { display: flex; gap: .5rem; }
    input { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .5rem .7rem; min-width: 14rem; }
    .tabs { display: flex; gap: .4rem; border-bottom: 1px solid var(--line); padding-bottom: .6rem; }
    .tabs button.on { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .pane { display: grid; gap: 1rem; }
    .pane[hidden] { display: none; }
    .empty { background: var(--panel); border-radius: 8px; padding: 1rem; display: grid; gap: .7rem; max-width: 640px; }
    .empty h2 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .empty p { margin: 0; }
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .back { justify-self: start; }
    .muted { color: var(--muted); } .error { color: var(--blunder); }
    @media (max-width: 600px) {
      main { padding: .8rem .7rem 2rem; gap: .8rem; }
      h1 { font-size: 1.4rem; }
      .top { gap: .6rem; }
      .top .search { width: 100%; }
      .search input { flex: 1; min-width: 0; }
      .tabs { position: sticky; top: 0; z-index: 20; background: var(--ink); padding-top: .4rem; margin-top: -.4rem; }
      .tabs button { flex: 1; padding: .5rem .3rem; }
    }
  `],
})
export class AppComponent {
  private chesscom = inject(ChessComService);

  username = signal('');
  games = signal<ChessComGame[]>([]);
  selected = signal<ChessComGame | null>(null);
  /** Pseudo (en minuscules) du joueur dont on adopte le point de vue dans le bilan. */
  reviewUser = signal('');
  loading = signal(false);
  error = signal('');
  tab = signal<'games' | 'training' | 'openings' | 'settings'>('games');
  /** Les onglets lourds ne sont créés qu'à la première visite, puis conservés. */
  visited = signal({ openings: false });

  openGame(game: ChessComGame): void {
    this.reviewUser.set(this.username());
    this.selected.set(game);
  }

  openImported(e: { game: ChessComGame; viewer: string }): void {
    this.reviewUser.set(e.viewer);
    this.selected.set(e.game);
  }

  setTab(t: 'games' | 'training' | 'openings' | 'settings'): void {
    this.tab.set(t);
    if (t === 'openings') this.visited.update((v) => ({ ...v, openings: true }));
  }

  async search(raw: string): Promise<void> {
    const name = raw.trim().toLowerCase();
    if (!name) return;
    this.loading.set(true);
    this.error.set('');
    this.selected.set(null);
    try {
      this.games.set(await this.chesscom.recentGames(name, 2));
      this.username.set(name);
      if (!this.games().length) this.error.set('Aucune partie d’échecs standard trouvée sur les 2 derniers mois.');
    } catch (e) {
      this.games.set([]);
      this.error.set(e instanceof HttpErrorResponse && e.status === 404 ? 'Utilisateur introuvable.' : 'Impossible de contacter chess.com.');
    } finally {
      this.loading.set(false);
    }
  }
}
