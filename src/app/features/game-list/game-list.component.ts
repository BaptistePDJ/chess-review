import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ChessComGame, outcomeFor } from '../../core/models';
import { ReviewService } from '../../core/review.service';
import { StatsService } from '../../core/stats.service';

type Outcome = 'win' | 'draw' | 'loss';
const CLASS_LABELS: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Par jour', classical: 'Classique' };

/** Nom d'ouverture lisible tiré de l'en-tête ECOUrl de chess.com (« Sicilian-Defense-Najdorf » → « Sicilian Defense Najdorf »). */
function openingOf(pgn: string): string {
  const url = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (!url) return '';
  const name = decodeURIComponent(url).replace(/-\d.*$/, '').replace(/-/g, ' ');
  return name.length > 48 ? name.slice(0, 46) + '…' : name;
}

@Component({
  selector: 'app-game-list',
  standalone: true,
  template: `
    <div class="filters" role="toolbar" aria-label="Filtrer les parties">
      <input class="q" type="search" placeholder="Adversaire ou ouverture…" [value]="query()" (input)="query.set($any($event.target).value)"
             aria-label="Rechercher un adversaire ou une ouverture" autocapitalize="none" autocomplete="off" spellcheck="false" />
      <div class="chips">
        <button [class.on]="cadence() === ''" (click)="cadence.set('')">Toutes <small>{{ games().length }}</small></button>
        @for (c of cadences(); track c.key) {
          <button [class.on]="cadence() === c.key" (click)="cadence.set(c.key)">{{ c.label }} <small>{{ c.n }}</small></button>
        }
      </div>
      <div class="chips">
        @for (o of outcomes; track o.key) {
          <button [class.on]="outcome() === o.key" [class]="o.key" (click)="outcome.set(outcome() === o.key ? '' : o.key)">{{ o.label }}</button>
        }
        <button [class.on]="onlyNew()" (click)="onlyNew.set(!onlyNew())" title="Parties pas encore analysées">À analyser</button>
        <button class="side" [class.on]="side() === 'w'" (click)="side.set(side() === 'w' ? '' : 'w')" aria-label="Avec les Blancs" title="Avec les Blancs">♔</button>
        <button class="side" [class.on]="side() === 'b'" (click)="side.set(side() === 'b' ? '' : 'b')" aria-label="Avec les Noirs" title="Avec les Noirs">♚</button>
      </div>
    </div>

    @if (stats(); as st) {
      <p class="stats">
        <span class="win">{{ st.win }} V</span> · <span class="draw">{{ st.draw }} N</span> · <span class="loss">{{ st.loss }} D</span>
        &nbsp;<span class="muted">({{ st.pct }}&nbsp;% des points)</span>
      </p>
    }

    @for (g of rows(); track g.game.url) {
      @if (g.dayHeader) { <h2 class="day">{{ g.dayHeader }}</h2> }
      <button class="row" (click)="pick.emit(g.game)">
        <span class="result" [class]="g.outcome" [attr.title]="g.label">{{ g.symbol }}</span>
        <span class="who">
          <strong>{{ g.opponent }} <small class="elo">{{ g.opponentRating }}</small></strong>
          @if (g.opening) { <small class="opening">{{ g.opening }}</small> }
        </span>
        <span class="meta">
          <span>{{ g.cadence }} · {{ g.date }}</span>
          @if (prefetching() === g.game.url) { <span class="tag busy" title="Analyse en arrière-plan : le bilan s'ouvrira instantanément">Analyse…</span> }
          @else if (g.myAcc) { <span class="tag" title="Ta précision (analyse de l'appli)">{{ g.myAcc }} %</span> }
          @else if (g.analyzed) { <span class="tag">Analysée</span> }
          @else if (g.accuracy) { <span class="tag dim" title="Précision calculée par chess.com">{{ g.accuracy }} %</span> }
        </span>
      </button>
    } @empty {
      <p class="muted">Aucune partie pour ces filtres.</p>
    }

    @if (canLoadMore()) {
      <button class="more" (click)="more.emit()" [disabled]="loadingMore()">
        {{ loadingMore() ? 'Chargement…' : 'Charger le mois précédent' }}
      </button>
    }
  `,
  styles: [`
    .day { margin: .5rem 0 0; font-size: .8rem; font-weight: 600; color: var(--muted); letter-spacing: .02em; }
    .day::first-letter { text-transform: uppercase; }
    .day:first-of-type { margin-top: 0; }
    .row { animation: fade-up 200ms ease-out both; }
    :host { display: grid; gap: .4rem; }
    .filters { display: grid; gap: .4rem; margin-bottom: .2rem; }
    .q { width: 100%; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .5rem .7rem; }
    .chips { display: flex; gap: .35rem; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .chips button { flex: none; padding: .3rem .75rem; border-radius: 999px; font-size: .85rem; min-height: 2.1rem; }
    .chips button small { color: var(--muted); margin-left: .2rem; }
    .chips button.on { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .chips button.on small { color: #3d3415; }
    .stats { margin: 0 0 .2rem; font-size: .9rem; font-variant-numeric: tabular-nums; }
    .row { display: grid; grid-template-columns: 2rem minmax(0, 1fr) auto; gap: .8rem; align-items: center; text-align: left;
           padding: .7rem .9rem; background: var(--panel); border-color: transparent; }
    .row:active { transform: scale(.99); }
    .result { font-weight: 700; font-size: 1.1rem; text-align: center; border-radius: 6px; padding: .2rem 0; }
    .result.win { background: rgba(127, 176, 105, .15); } .result.loss { background: rgba(209, 69, 59, .15); } .result.draw { background: rgba(152, 166, 184, .12); }
    .win { color: var(--win-ink); } .loss { color: var(--loss-ink); } .draw { color: var(--muted); }
    .who { display: grid; min-width: 0; }
    .who strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .opening { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    small, .meta, .muted { color: var(--muted); font-size: .82rem; }
    .elo { font-weight: 400; }
    .meta { display: grid; justify-items: end; gap: .2rem; }
    .tag { font-size: .72rem; padding: .05rem .4rem; border-radius: 4px; background: rgba(233, 196, 106, .18); color: var(--accent-ink); }
    .tag.busy { animation: pulse 1.4s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity: .45; } }
    .tag.dim { background: var(--panel-2); color: var(--muted); }
    .more { justify-self: center; margin-top: .4rem; }
    .chips .side { font-size: 1rem; line-height: 1; padding-inline: .55rem; }
    .chips .win.on { background: var(--best); border-color: var(--best); color: #11161d; }
    .chips .loss.on { background: var(--blunder); border-color: var(--blunder); color: #fff; }
    .chips .draw.on { background: var(--good); border-color: var(--good); color: #11161d; }
  `],
})
export class GameListComponent {
  games = input.required<ChessComGame[]>();
  username = input.required<string>();
  canLoadMore = input(false);
  loadingMore = input(false);
  /** Incrémenté par le parent pour rafraîchir les marques « Analysée ». */
  version = input(0);
  /** Partie en cours de pré-analyse en arrière-plan. */
  prefetching = input<string | null>(null);
  pick = output<ChessComGame>();
  more = output<void>();

  private reviews = inject(ReviewService);
  private statsService = inject(StatsService);

  cadence = signal('');
  outcome = signal<Outcome | ''>('');
  readonly outcomes: { key: Outcome; label: string }[] = [
    { key: 'win', label: 'Victoires' }, { key: 'loss', label: 'Défaites' }, { key: 'draw', label: 'Nulles' },
  ];

  cadences = computed(() => {
    const n = new Map<string, number>();
    for (const g of this.games()) n.set(g.time_class, (n.get(g.time_class) ?? 0) + 1);
    return [...n.entries()].map(([key, count]) => ({ key, label: CLASS_LABELS[key] ?? key, n: count }));
  });

  query = signal('');
  onlyNew = signal(false);
  side = signal<'' | 'w' | 'b'>('');

  private filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    this.version();
    const done = this.onlyNew() ? this.reviews.analyzedIds() : null;
    return this.games().filter(
      (g) =>
        (!this.cadence() || g.time_class === this.cadence()) &&
        (!this.outcome() || outcomeFor(g, this.username()) === this.outcome()) &&
        (!this.side() || (g.white.username.toLowerCase() === this.username()) === (this.side() === 'w')) &&
        (!q || g.white.username.toLowerCase().includes(q) || g.black.username.toLowerCase().includes(q) ||
          openingOf(g.pgn).toLowerCase().includes(q)) &&
        (!done || !(done.has(g.url) || this.statsService.has(g.url, this.username()))),
    );
  });

  stats = computed(() => {
    const list = this.games().filter(
      (g) => (!this.cadence() || g.time_class === this.cadence()) &&
        (!this.side() || (g.white.username.toLowerCase() === this.username()) === (this.side() === 'w')),
    );
    if (!list.length) return null;
    const s = { win: 0, draw: 0, loss: 0 };
    for (const g of list) s[outcomeFor(g, this.username())]++;
    return { ...s, pct: Math.round(((s.win + s.draw / 2) / list.length) * 100) };
  });

  rows = computed(() => {
    this.version();
    const analyzed = this.reviews.analyzedIds();
    const mine = new Map(this.statsService.all().filter((s) => s.user === this.username()).map((s) => [s.id, s.accuracy]));
    const today = new Date();
    const dayKey = (d: Date) => d.toDateString();
    const yesterday = new Date(today.getTime() - 864e5);
    let prevDay = '';
    return this.filtered().map((game) => {
      const d = new Date(game.end_time * 1000);
      const key = dayKey(d);
      const dayHeader = key === prevDay ? '' :
        key === dayKey(today) ? "Aujourd'hui" : key === dayKey(yesterday) ? 'Hier'
          : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
      prevDay = key;
      const white = game.white.username.toLowerCase() === this.username();
      const me = white ? game.white : game.black;
      const opp = white ? game.black : game.white;
      const outcome = outcomeFor(game, this.username());
      const acc = game.accuracies?.[white ? 'white' : 'black'];
      return {
        game, outcome,
        symbol: outcome === 'win' ? '✓' : outcome === 'draw' ? '½' : '✗',
        label: me.result,
        opponent: opp.username, opponentRating: opp.rating,
        cadence: CLASS_LABELS[game.time_class] ?? game.time_class,
        opening: openingOf(game.pgn),
        analyzed: analyzed.has(game.url),
        myAcc: mine.has(game.url) ? mine.get(game.url)!.toFixed(0) : '',
        accuracy: acc != null ? acc.toFixed(0) : '',
        dayHeader,
        date: d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      };
    });
  });
}
