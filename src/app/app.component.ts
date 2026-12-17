import { HttpErrorResponse } from '@angular/common/http';
import { Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { NotifyService } from './core/notify.service';
import { ChessComService, GameSource } from './core/chesscom.service';
import { PrefetchService } from './core/prefetch.service';
import { Scheduled, dueCount } from './core/srs';
import { EngineService } from './core/engine.service';
import { BoardThemeService, UiThemeService } from './core/board-theme.service';
import { ChessComGame, outcomeFor } from './core/models';
import { GameListComponent } from './features/game-list/game-list.component';
import { OpeningsComponent } from './features/openings/openings.component';
import { ProgressComponent } from './features/progress/progress.component';
import { PgnImportComponent } from './features/pgn-import/pgn-import.component';
import { ReviewComponent } from './features/review/review.component';
import { SettingsComponent } from './features/settings/settings.component';
import { WhatsNewComponent } from './features/whats-new/whats-new.component';
import { TrainingComponent } from './features/training/training.component';

type Tab = 'games' | 'training' | 'openings' | 'progress';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [GameListComponent, OpeningsComponent, PgnImportComponent, ProgressComponent, ReviewComponent, SettingsComponent, TrainingComponent, WhatsNewComponent],
  template: `
    @if (pull() > 0) {
      <div class="ptr" [style.height.px]="pull()" aria-hidden="true">
        <span [class.ready]="pull() >= pullThreshold" [style.transform]="'rotate(' + pull() * 4 + 'deg)'">↻</span>
        {{ pull() >= pullThreshold ? 'Relâche pour actualiser' : 'Tire pour actualiser' }}
      </div>
    }
    @if (settingsOpen()) {
      @defer { <app-settings (close)="closeSettings()" /> }
    }
    <main [class.reviewing]="!!selected()">
      <header class="top">
        <h1><span class="logo" aria-hidden="true">♞&#xFE0E;</span>Bilan de partie
          <button class="ui-toggle" (click)="ui.cycle()" [title]="uiLabel()" [attr.aria-label]="uiLabel()">{{ uiIcon() }}</button>
          <button class="ui-toggle" (click)="openSettings()" title="Réglages" aria-label="Réglages">⚙︎</button></h1>
        <div class="find">
        <div class="src" role="group" aria-label="Site de tes parties">
          <button [class.on]="chesscom.source() === 'chesscom'" [attr.aria-pressed]="chesscom.source() === 'chesscom'" (click)="setSource('chesscom')">chess.com</button>
          <button [class.on]="chesscom.source() === 'lichess'" [attr.aria-pressed]="chesscom.source() === 'lichess'" (click)="setSource('lichess')">Lichess</button>
        </div>
        <div class="search">
          <input #u [placeholder]="'Pseudo ' + site()" [value]="username()" (keydown.enter)="search(u.value)" [attr.aria-label]="'Pseudo ' + site()"
                 autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" />
          <button (click)="search(u.value)" [disabled]="loading()">Charger les parties</button>
        </div>
        </div>
      </header>

      @if (error()) {
        <p class="error">{{ error() }} @if (username() || lastTried()) { <button class="link" (click)="retry()">Réessayer</button> }</p>
      }
      @if (offline() && !selected()) {
        <p class="offline">Hors ligne : affichage des parties enregistrées. <button class="link" (click)="refresh()">Réessayer</button></p>
      }

      <nav class="tabs" aria-label="Sections">
        <button [class.on]="tab() === 'games'" (click)="goTab('games')">Parties</button>
        <button [class.on]="tab() === 'training'" (click)="goTab('training')">Entraînement@if (missedCount()) {<span class="badge-n" [attr.aria-label]="missedCount() + ' exercices à revoir'">{{ missedCount() }}</span>}</button>
        <button [class.on]="tab() === 'openings'" (click)="goTab('openings')">Ouvertures</button>
        <button [class.on]="tab() === 'progress'" (click)="goTab('progress')">Progrès</button>
      </nav>

      <div [hidden]="tab() !== 'games'" class="pane">
        <div [hidden]="!!selected()" class="pane">
          @if (username()) { <app-whats-new /> }
          <app-pgn-import [username]="username()" (pick)="openImported($event)" />
          @if (games().length && (resumeGame() || missedCount())) {
            <div class="resume">
              @if (resumeGame(); as rg) {
                <button (click)="openGame(rg)">↺ Reprendre le bilan contre <b>{{ opponentOf(rg) }}</b></button>
              }
              @if (missedCount(); as n) {
                <button (click)="goTab('training')">🎯 {{ n }} exercice{{ n > 1 ? 's' : '' }} raté{{ n > 1 ? 's' : '' }} à revoir</button>
              }
            </div>
          }
          @if (games().length) {
            @if (loading()) { <p class="sync" role="status">Actualisation des parties…</p> }
            <app-game-list [games]="games()" [username]="username()" [version]="listVersion()" [prefetching]="prefetch.running()"
                           [canLoadMore]="monthsLoaded() < archiveTotal()" [loadingMore]="loadingMore()"
                           (pick)="openGame($event)" (more)="loadMore()" />
          } @else if (loading()) {
            <div class="skeleton" aria-hidden="true">@for (i of [1, 2, 3, 4, 5]; track i) { <span></span> }</div>
          } @else {
            <div class="hero">
              <h2>Comprends tes parties</h2>
              <p class="muted">Entre ton pseudo {{ site() }} ci-dessus (ou importe un PGN), puis choisis une partie.</p>
              <ul>
                <li><strong>Bilan</strong> coup par coup avec Stockfish : précision, Elo estimé, gaffes expliquées, meilleure suite.</li>
                <li><strong>Entraînement</strong> sur tes propres erreurs, transformées en problèmes.</li>
                <li><strong>Ouvertures</strong> à étudier et répéter, et <strong>Progrès</strong> pour suivre ta précision dans le temps.</li>
              </ul>
              <p class="hint">Tout tourne sur ton téléphone : aucune donnée n'est envoyée ailleurs que chez {{ site() }}.</p>
            </div>
          }
        </div>
        @if (selected(); as g) {
          <div class="reviewbar">
            <button class="back" (click)="back()">← Parties</button>
            @if (neighbours(); as n) {
              <span class="nav">
                <button (click)="show(n.newer!)" [disabled]="!n.newer" title="Partie plus récente" aria-label="Partie plus récente">‹ <span class="l">Plus </span>récente</button>
                <button (click)="show(n.older!)" [disabled]="!n.older" title="Partie plus ancienne" aria-label="Partie plus ancienne"><span class="l">Plus </span>ancienne ›</button>
              </span>
            }
          </div>
          <!-- Écran de bilan (échiquier, moteur…) chargé à part : la liste s'affiche plus vite au lancement. -->
          @defer (prefetch on idle) {
            @if (headToHead(); as h) {
              <p class="h2h">Contre {{ h.name }} : <span class="w">{{ h.win }} V</span> · {{ h.draw }} N · <span class="l">{{ h.loss }} D</span>
                <small>sur tes {{ h.total }} parties chargées</small></p>
            }
            <app-review [game]="g" [username]="reviewUser()" (studyOpening)="studyOpening($event)" />
          } @loading (minimum 0ms) {
            <div class="skeleton" aria-hidden="true"><span style="height: 18rem"></span></div>
          }
        }
      </div>

      <div [hidden]="tab() !== 'training'" class="pane">
        @if (username()) {
          @defer (when tab() === 'training'; prefetch on idle) { <app-training [username]="username()" [games]="games()" /> }
        } @else {
          <div class="empty">
            <h2>Travaille tes erreurs</h2>
            <p class="muted">Entre ton pseudo {{ site() }} pour retrouver les erreurs de tes dernières défaites.</p>
            <div class="search">
              <input #t [placeholder]="'Pseudo ' + site()" (keydown.enter)="search(t.value)" [attr.aria-label]="'Pseudo ' + site()" />
              <button class="primary" (click)="search(t.value)" [disabled]="loading()">Valider</button>
            </div>
          </div>
        }
      </div>

      @if (visited().progress) {
        <div [hidden]="tab() !== 'progress'" class="pane">
          @if (username()) {
            @defer (prefetch on idle) { <app-progress [username]="username()" [games]="games()" (open)="openFromProgress($event)" /> }
          } @else {
            <div class="empty">
              <h2>Suis tes progrès</h2>
              <p class="muted">Entre ton pseudo {{ site() }} pour suivre ta précision partie après partie.</p>
            </div>
          }
        </div>
      }

      @if (visited().openings) {
        <div [hidden]="tab() !== 'openings'" class="pane">
          @defer (prefetch on idle) { <app-openings [request]="openingRequest()" [games]="games()" [username]="username()" /> } @placeholder { <p class="muted">Chargement…</p> }
        </div>
      }

      <div [hidden]="tab() !== 'settings'" class="pane">
        <app-settings />
      </div>
    </main>
  `,
  styles: [`
    .ptr { position: fixed; top: 0; left: 0; right: 0; z-index: 50; display: flex; align-items: center; justify-content: center; gap: .5rem;
           overflow: hidden; color: var(--muted); font-size: .85rem; background: linear-gradient(var(--panel), transparent); pointer-events: none; }
    .ptr span { display: inline-block; font-size: 1.2rem; }
    .ptr span.ready { color: var(--accent); }
    .resume { display: flex; gap: .4rem; flex-wrap: wrap; }
    .resume button { flex: 1 1 auto; text-align: left; font-size: .9rem; background: var(--panel); border-color: var(--line); }
    .pane:not([hidden]) { animation: fade-up 180ms ease-out; }
    main { max-width: 1100px; margin: 0 auto; padding: 1.5rem 1rem 3rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    h1 { font-family: var(--serif); font-weight: 600; font-size: 1.8rem; margin: 0; display: flex; align-items: center; gap: .5rem; }
    .ui-toggle { margin-left: .3rem; padding: .2rem .5rem; min-height: 0; font-size: 1rem; font-family: var(--sans); background: none; border-color: transparent; }
    .logo { display: inline-grid; place-items: center; width: 2.2rem; height: 2.2rem; border-radius: 10px; background: var(--accent);
            color: #1c2530; font-size: 1.6rem; line-height: 1; font-family: "DejaVu Sans", "Segoe UI Symbol", "Noto Sans Symbols 2", serif; }
    .hero { background: linear-gradient(160deg, var(--panel), var(--ink)); border: 1px solid var(--line); border-radius: 12px;
            padding: 1.1rem 1.1rem 1rem; display: grid; gap: .6rem; }
    .hero h2 { margin: 0; font-family: var(--serif); font-weight: 600; font-size: 1.4rem; }
    .hero p { margin: 0; }
    .hero ul { margin: 0; padding-left: 1.1rem; display: grid; gap: .4rem; font-size: .92rem; }
    .hint { color: var(--muted); font-size: .8rem; }
    .skeleton { display: grid; gap: .4rem; }
    .skeleton span { height: 3.6rem; border-radius: 6px; background: linear-gradient(90deg, var(--panel) 0%, var(--panel-2) 50%, var(--panel) 100%);
                     background-size: 200% 100%; animation: shimmer 1.2s linear infinite; }
    @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
    @media (prefers-reduced-motion: reduce) { .skeleton span { animation: none; } }
    .search { display: flex; gap: .5rem; }
    .find { display: grid; gap: .35rem; justify-items: start; }
    .src { display: flex; gap: .2rem; background: var(--panel); border-radius: 8px; padding: .15rem; }
    .src button { background: transparent; border-color: transparent; border-radius: 6px; padding: .2rem .7rem; min-height: 36px; font-size: .85rem; }
    .src button.on { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    input { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .5rem .7rem; min-width: 14rem; }
    .tabs { display: flex; gap: .25rem; background: var(--panel); border-radius: 10px; padding: .25rem; justify-self: start; }
    .tabs button { background: transparent; border-color: transparent; border-radius: 8px; }
    .tabs button.on { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .pane { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
    .pane[hidden] { display: none; }
    .empty { background: var(--panel); border-radius: 8px; padding: 1rem; display: grid; gap: .7rem; max-width: 640px; }
    .empty h2 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .empty p { margin: 0; }
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .reviewbar { display: flex; justify-content: space-between; gap: .4rem; align-items: center; }
    .reviewbar .nav { display: flex; gap: .3rem; }
    .reviewbar .nav button { font-size: .85rem; padding: .4rem .6rem; }
    .reviewbar button { white-space: nowrap; }
    .muted { color: var(--muted); } .error { color: var(--blunder); }
    .offline { color: var(--inaccuracy, #f0c15c); font-size: .9rem; }
    .link { background: none; border: none; padding: 0 .2rem; min-height: 0; color: var(--accent-ink); text-decoration: underline; cursor: pointer; font: inherit; }
    .h2h { margin: 0 0 .5rem; font-size: .85rem; color: var(--muted); } .h2h .w { color: var(--best); } .h2h .l { color: var(--blunder); } .h2h small { margin-left: .3rem; }
    .badge-n { display: inline-block; margin-left: .25rem; min-width: 1.1rem; padding: 0 .25rem; border-radius: 999px; background: var(--blunder); color: #fff; font-size: .7rem; line-height: 1.1rem; font-weight: 700; vertical-align: .1em; }
    .sync { margin: 0; font-size: .82rem; color: var(--muted); }
    @media (max-width: 600px) {
      main { padding: .8rem .7rem 2rem; gap: .8rem; }
      h1 { font-size: 1.4rem; }
      .top { gap: .6rem; }
      .top .search { width: 100%; }
      .search input { flex: 1; min-width: 0; }
      .tabs { position: sticky; top: .3rem; z-index: 20; justify-self: stretch; box-shadow: 0 4px 12px rgba(0, 0, 0, .35); }
      .logo { width: 1.8rem; height: 1.8rem; font-size: 1.2rem; border-radius: 8px; }
      .tabs button { flex: 1 1 auto; min-width: 0; padding: .5rem .2rem; font-size: .88rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .reviewing .top .search { display: none; }
    }
    @media (max-width: 360px) {
      .tabs button { font-size: .78rem; padding: .5rem .1rem; }
      .reviewbar .nav button { font-size: .78rem; padding: .35rem .4rem; }
      .reviewbar .l { display: none; }
      h1 { font-size: 1.25rem; }
    }
  `],
})
export class AppComponent {
  chesscom = inject(ChessComService);
  site = () => this.chesscom.siteName();

  /** Changement de site (chess.com ou Lichess) : les parties du pseudo affiché sont rechargées depuis ce site. */
  setSource(s: GameSource): void {
    if (s === this.chesscom.source()) return;
    this.chesscom.setSource(s);
    this.games.set([]);
    this.monthsLoaded.set(0);
    this.archiveTotal.set(0);
    const name = this.username() || this.lastTried();
    if (name) void this.search(name);
  }
  prefetch = inject(PrefetchService);
  private notify = inject(NotifyService);
  private engine = inject(EngineService);
  /** Applique le thème d'échiquier mémorisé dès le lancement. */
  private boardTheme = inject(BoardThemeService);
  ui = inject(UiThemeService);
  settingsOpen = signal(false);
  uiIcon = computed(() => ({ auto: '◐', light: '☀︎', dark: '☾' })[this.ui.mode()]);
  uiLabel = computed(() => `Apparence : ${({ auto: 'selon le téléphone', light: 'claire', dark: 'sombre' })[this.ui.mode()]} (toucher pour changer)`);

  username = signal('');
  games = signal<ChessComGame[]>([]);
  selected = signal<ChessComGame | null>(null);
  /** Pseudo (en minuscules) du joueur dont on adopte le point de vue dans le bilan. */
  reviewUser = signal('');
  loading = signal(false);
  error = signal('');
  /** Vrai quand chess.com est injoignable et qu'on affiche les parties enregistrées. */
  offline = signal(false);
  lastTried = signal('');
  tab = signal<Tab>('games');
  /** Les onglets lourds ne sont créés qu'à la première visite, puis conservés. */
  visited = signal({ openings: false, progress: false });

  private listScroll = 0;
  listVersion = signal(0);
  monthsLoaded = signal(0);
  archiveTotal = signal(0);
  loadingMore = signal(false);

  constructor() {
    // Dernier pseudo utilisé : les parties se rechargent toutes seules au lancement.
    const saved = this.storage('get');
    if (saved) void this.search(saved);
    // Moteur préchauffé pendant que l'utilisateur choisit sa partie.
    setTimeout(() => this.engine.warmup(), 1200);
    // Notification « bilan prêt » touchée : on ouvre la partie (ou l'onglet concerné).
    void this.notify.init();
    effect(() => {
      const o = this.notify.opened();
      if (!o) return;
      untracked(() => {
        this.notify.opened.set(null);
        const g = o.url ? this.games().find((x) => x.url === o.url) : null;
        if (g) this.openFromProgress(g);
        else if (o.tab) this.goTab(o.tab as Tab);
      });
    });
  }

  /** Dernière partie ouverte (pour la reprendre depuis la liste). */
  private lastGame = signal(this.readLast());
  resumeGame = computed(() => {
    const url = this.lastGame();
    return url && !this.selected() ? (this.games().find((g) => g.url === url) ?? null) : null;
  });
  private missedVersion = signal(0);
  @HostListener('window:chess-review-missed')
  onMissedChanged(): void {
    this.missedVersion.update((v) => v + 1);
  }

  missedCount = computed(() => {
    this.selected(); // relu au retour d'un bilan ou d'un changement d'onglet
    this.tab();
    this.missedVersion();
    const u = this.username();
    if (!u) return 0;
    try {
      return dueCount(JSON.parse(localStorage.getItem(`chess-review:training:missed:${u}`) ?? '[]') as Scheduled[]);
    } catch {
      return 0;
    }
  });

  opponentOf(g: ChessComGame): string {
    return g.white.username.toLowerCase() === this.username() ? g.black.username : g.white.username;
  }

  private readLast(): string {
    try {
      return localStorage.getItem('chess-review:last-game') ?? '';
    } catch {
      return '';
    }
  }

  openGame(game: ChessComGame): void {
    this.reviewUser.set(this.username());
    this.show(game);
  }

  openImported(e: { game: ChessComGame; viewer: string }): void {
    this.reviewUser.set(e.viewer);
    this.show(e.game);
  }

  /** Parties voisines dans la liste chargée (pour passer de l'une à l'autre sans revenir à la liste). */
  neighbours = computed(() => {
    const g = this.selected();
    const list = this.games();
    const i = g ? list.findIndex((x) => x.url === g.url) : -1;
    if (i < 0 || this.reviewUser() !== this.username()) return null;
    return { newer: list[i - 1] ?? null, older: list[i + 1] ?? null };
  });

  /** Bilan contre l'adversaire de la partie ouverte, sur les parties chargées (au moins 2). */
  headToHead = computed(() => {
    const g = this.selected();
    const me = this.username();
    if (!g || !me || this.reviewUser() !== me) return null;
    const opp = this.opponentOf(g).toLowerCase();
    const list = this.games().filter((x) => x.white.username.toLowerCase() === opp || x.black.username.toLowerCase() === opp);
    if (list.length < 2) return null;
    const r = { win: 0, draw: 0, loss: 0 };
    for (const x of list) r[outcomeFor(x, me)]++;
    return { name: this.opponentOf(g), total: list.length, ...r };
  });

  show(game: ChessComGame): void {
    this.prefetch.cancel();
    this.lastGame.set(game.url);
    try { localStorage.setItem('chess-review:last-game', game.url); } catch { /* ignoré */ }
    if (!this.selected()) this.listScroll = window.scrollY;
    // Entrée d'historique : le bouton « retour » d'Android (ou du navigateur) ramène à la liste au lieu de quitter l'appli.
    // Venant d'un autre onglet (ex. Progrès), l'entrée de l'onglet devient celle du bilan.
    if (history.state?.tab) history.replaceState({ review: true }, '');
    else if (!this.selected()) history.pushState({ review: true }, '');
    this.selected.set(game);
    window.scrollTo({ top: 0 });
  }

  back(): void {
    if (history.state?.review) history.back();
    else this.closeReview();
  }

  /** Réglages : une entrée d'historique, pour que le bouton « retour » d'Android ferme le panneau. */
  openSettings(): void {
    if (this.settingsOpen()) return;
    history.pushState({ ...(history.state ?? {}), settings: true }, '');
    this.settingsOpen.set(true);
  }

  closeSettings(): void {
    if (history.state?.settings) history.back();
    else this.settingsOpen.set(false);
  }

  @HostListener('window:popstate')
  onPopState(): void {
    if (this.skipPop) {
      this.skipPop = false;
      return;
    }
    if (this.settingsOpen()) {
      this.settingsOpen.set(false);
      return;
    }
    // Retour depuis un autre onglet : on revient aux parties (le bilan éventuellement ouvert reste affiché).
    if (this.tab() !== 'games' && !history.state?.tab) {
      this.setTab('games');
      return;
    }
    this.closeReview();
  }

  closeReview(): void {
    if (!this.selected()) return;
    this.selected.set(null);
    this.listVersion.update((v) => v + 1);
    setTimeout(() => window.scrollTo({ top: this.listScroll }));
  }

  private storage(op: 'get' | 'set', value = ''): string {
    try {
      if (op === 'set') localStorage.setItem('chess-review:username', value);
      return localStorage.getItem('chess-review:username') ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Changement d'onglet par l'utilisateur. Hors « Parties », une entrée d'historique : le bouton « retour » d'Android
   * ramène à la liste des parties au lieu de quitter l'appli.
   */
  private skipPop = false;
  goTab(t: Tab): void {
    if (t === this.tab()) return;
    if (t === 'games') {
      // Affichage immédiat ; l'entrée d'historique de l'onglet est retirée sans autre effet.
      if (history.state?.tab) {
        this.skipPop = true;
        history.back();
      }
      this.setTab('games');
      return;
    }
    if (!history.state?.tab) history.pushState({ ...(history.state ?? {}), tab: true }, '');
    this.setTab(t);
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'openings' || t === 'progress') this.visited.update((v) => ({ ...v, [t]: true }));
  }

  openingRequest = signal<{ family: string; color: 'w' | 'b'; n: number } | null>(null);
  studyOpening(e: { family: string; color: 'w' | 'b' }): void {
    this.openingRequest.set({ ...e, n: Date.now() });
    this.goTab('openings');
    window.scrollTo({ top: 0 });
  }

  openFromProgress(game: ChessComGame): void {
    this.setTab('games');
    this.openGame(game);
  }

  async loadMore(): Promise<void> {
    const name = this.username();
    if (!name || this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      const older = await this.chesscom.recentGames(name, 1, this.monthsLoaded());
      if (this.username() !== name) return; // pseudo changé entre-temps
      this.monthsLoaded.update((m) => m + 1);
      this.games.update((g) => [...g, ...older]);
    } catch {
      this.error.set('Impossible de charger le mois précédent.');
    } finally {
      this.loadingMore.set(false);
    }
  }

  async search(raw: string): Promise<void> {
    const name = raw.trim().toLowerCase();
    if (!name) return;
    this.lastTried.set(name);
    this.error.set('');
    this.offline.set(false);
    this.selected.set(null);
    // Les parties enregistrées s'affichent tout de suite ; la liste est rafraîchie en arrière-plan.
    const cached = this.chesscom.cachedGames(name);
    if (cached.length) {
      this.username.set(name);
      this.games.set(cached);
    } else if (name !== this.username()) {
      this.games.set([]);
    }
    this.loading.set(true);
    const token = ++this.searchToken;
    try {
      const fresh = await this.chesscom.recentGames(name, 2);
      if (token !== this.searchToken) return; // une recherche plus récente a été lancée
      this.games.set(fresh);
      this.monthsLoaded.set(2);
      this.archiveTotal.set(await this.chesscom.archiveCount(name));
      this.username.set(name);
      this.storage('set', name);
      this.chesscom.saveGames(name, fresh);
      this.listVersion.update((v) => v + 1);
      // Dernières parties pré-analysées en arrière-plan : leur bilan s'ouvrira instantanément.
      if (!this.selected()) this.prefetch.schedule(fresh, name, () => this.listVersion.update((v) => v + 1));
      if (!fresh.length) this.error.set('Aucune partie d’échecs standard trouvée sur les 2 derniers mois.');
    } catch (e) {
      if (token !== this.searchToken) return;
      if (cached.length) {
        this.offline.set(true);
      } else {
        this.games.set([]);
        this.error.set(e instanceof HttpErrorResponse && e.status === 404 ? 'Utilisateur introuvable.' : `Impossible de contacter ${this.site()}. Vérifie ta connexion.`);
      }
    } finally {
      if (token === this.searchToken) this.loading.set(false);
    }
  }
  private searchToken = 0;

  retry(): void {
    void this.search(this.lastTried() || this.username());
  }

  // ---------- tirer pour actualiser (liste des parties, en haut de page) ----------
  readonly pullThreshold = 64;
  pull = signal(0);
  private pullStart: number | null = null;

  @HostListener('document:touchstart', ['$event'])
  onTouchStart(e: TouchEvent): void {
    const ok = this.tab() === 'games' && !this.selected() && !this.settingsOpen() && !!this.username() && !this.loading()
      && window.scrollY <= 0 && e.touches.length === 1;
    this.pullStart = ok ? e.touches[0].clientY : null;
  }

  @HostListener('document:touchmove', ['$event'])
  onTouchMove(e: TouchEvent): void {
    if (this.pullStart === null) return;
    const dy = e.touches[0].clientY - this.pullStart;
    if (window.scrollY > 0 || dy <= 0) {
      this.pull.set(0);
      return;
    }
    this.pull.set(Math.min(96, Math.round(dy * 0.5)));
  }

  @HostListener('document:touchend')
  @HostListener('document:touchcancel')
  onTouchEnd(): void {
    if (this.pullStart !== null && this.pull() >= this.pullThreshold) this.refresh();
    this.pullStart = null;
    this.pull.set(0);
  }

  refresh(): void {
    if (!this.username()) return;
    this.chesscom.forgetArchives(this.username());
    void this.search(this.username());
  }
}
