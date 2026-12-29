import { Component, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { ChessComGame, outcomeFor } from '../../core/models';
import { OpeningBookService } from '../../core/opening-book.service';
import { ReviewService } from '../../core/review.service';
import { GameStat, PHASE_LABELS, Phase, StatsService } from '../../core/stats.service';
import { RatingChartComponent } from './rating-chart.component';
import { calibration, gameRating } from '../../core/elo';
import { keepAwake } from '../../core/wake-lock';
import { PrefetchService } from '../../core/prefetch.service';
import { OTB, OtbGamesService, otbToGame } from '../../core/otb-games.service';
import { NotifyService } from '../../core/notify.service';
import { etaLabel } from '../../core/eta';

const CLASS_LABELS: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Par jour', classical: 'Classique', [OTB]: 'Sur échiquier' };
const OUTCOME_LABELS = { win: 'Victoire', draw: 'Nulle', loss: 'Défaite' } as const;
const BATCH_DEPTH = 12;
const W = 320;
const H = 150;
const PAD = { l: 26, r: 8, t: 10, b: 18 };

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/** Onglet « Progrès » : tendances sur les parties analysées du joueur. */
@Component({
  selector: 'app-progress',
  standalone: true,
  imports: [RatingChartComponent],
  template: `
    <h2 class="sr-only">Tes progrès</h2>
    <div class="batch">
      @if (batch(); as b) {
        <div class="batch-run" role="status">
          <span>Analyse des parties : {{ b.game }}/{{ b.games }} · position {{ b.done }}/{{ b.total }}</span>
          <progress [value]="b.game - 1 + (b.total ? b.done / b.total : 0)" [max]="b.games"></progress>
          @if (batchEta(); as eta) { <span class="muted">{{ eta }}</span> }
          <button (click)="stop()">Arrêter</button>
        </div>
      } @else {
        <div class="batch-ask">
          <p>
            @if (pending().length) {
              <strong>{{ pending().length }}</strong> de tes parties chargées ne sont pas encore analysées.
            } @else if (games().length) {
              Toutes tes parties chargées sont analysées.
            } @else {
              Charge tes parties (onglet Parties) pour les analyser ici.
            }
          </p>
          @if (pending().length) {
            <div class="row">
              @for (n of batchSizes(); track n) {
                <button [class.primary]="$first" (click)="runBatch(n)">Analyser {{ n === pending().length ? 'tout' : n }}</button>
              }
            </div>
            <p class="hint">Analyse rapide (profondeur {{ batchDepth }}) : quelques secondes par partie. Tu peux changer d'onglet pendant ce temps.</p>
          }
        </div>
      }
    </div>

    <app-rating-chart [games]="games()" [username]="username()" />

    @if (stats().length < 2) {
      <div class="empty">
        <h2>Suis tes progrès</h2>
        <p class="muted">Chaque partie que tu analyses alimente cette page : précision dans le temps, phase de jeu la plus faible,
          ouvertures qui te réussissent. Il faut au moins deux parties analysées.</p>
      </div>
    } @else {
      <div class="tiles">
        <div class="tile"><span class="k">Parties analysées</span><span class="v">{{ stats().length }}</span></div>
        <div class="tile">
          <span class="k">Précision moyenne</span><span class="v">{{ avgAcc().toFixed(1) }} %</span>
          @if (trend(); as t) {
            <span class="d" [class.up]="t > 0" [class.down]="t < 0">{{ t > 0 ? '▲' : '▼' }} {{ abs(t).toFixed(1) }} sur les 10 dernières</span>
          }
        </div>
        <div class="tile"><span class="k">Gaffes par partie</span><span class="v">{{ blundersPerGame().toFixed(1) }}</span></div>
        @if (missesPerGame() !== null) {
          <div class="tile" title="Occasions offertes par l'adversaire et laissées passer (parties analysées depuis l'ajout de ce type de coup)">
            <span class="k">Coups manqués par partie</span><span class="v">{{ missesPerGame()?.toFixed(1) }}</span>
          </div>
        }
        <div class="tile"><span class="k">Score</span><span class="v">{{ score() }} %</span></div>
        @if (level(); as lv) {
          <div class="tile" title="Moyenne, sur tes 10 dernières parties analysées, du niveau estimé d'après la perte moyenne par coup (comme dans chaque bilan)">
            <span class="k">Niveau de jeu estimé</span><span class="v">≈ {{ lv.est }}</span>
            <span class="d" [class.up]="lv.est - lv.rating >= 50" [class.down]="lv.est - lv.rating <= -50">classement moyen {{ lv.rating }} sur ces parties</span>
          </div>
        }
        @if (afterBook(); as ab) {
          <div class="tile" title="Évolution moyenne de tes chances de gain dans les 5 coups qui suivent la sortie de la théorie">
            <span class="k">Après la théorie</span><span class="v">{{ ab.delta > 0 ? '+' : '' }}{{ ab.delta }} pts</span>
            <span class="d">sortie au coup {{ ab.move }} en moyenne · toi le premier {{ ab.mine }}&nbsp;% du temps</span>
          </div>
        }
        @if (timeTrouble(); as tt) {
          <div class="tile">
            <span class="k">Fautes en manque de temps</span><span class="v">{{ tt.pct }} %</span>
            <span class="d">{{ tt.n }} sur {{ tt.total }} erreurs et gaffes</span>
          </div>
        }
      </div>

      <section class="card">
        <h3>Précision partie après partie</h3>
        <div class="legend">
          <span><i class="dot win"></i>Victoire</span><span><i class="dot draw"></i>Nulle</span><span><i class="dot loss"></i>Défaite</span>
          <span><i class="ln"></i>Moyenne sur 5 parties</span>
        </div>
        <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" class="chart" role="img" aria-label="Précision par partie analysée, dans l'ordre chronologique">
          @for (g of grid(); track g.v) {
            <line [attr.x1]="pad.l" [attr.x2]="w - pad.r" [attr.y1]="g.y" [attr.y2]="g.y" class="grid" />
            <text [attr.x]="pad.l - 4" [attr.y]="g.y + 3" class="axis" text-anchor="end">{{ g.v }}</text>
          }
          <polyline [attr.points]="avgLine()" class="avg" />
          @for (p of points(); track p.s.id) {
            <g (click)="selected.set(p.s)" class="pt" [class.sel]="selected()?.id === p.s.id">
              <circle [attr.cx]="p.x" [attr.cy]="p.y" r="11" class="hit" />
              <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4" [attr.class]="'mark ' + p.s.outcome">
                <title>{{ p.s.opponent }} · {{ p.s.accuracy.toFixed(1) }} %</title>
              </circle>
            </g>
          }
        </svg>
        @if (selected(); as s) {
          <div class="sel-info">
            <span><strong>{{ outcomeLabel[s.outcome] }}</strong> contre {{ s.opponent }} @if (s.opponentRating) { ({{ s.opponentRating }}) } · {{ date(s.date) }}</span>
            <span>Précision {{ s.accuracy.toFixed(1) }} % (adversaire {{ s.opponentAccuracy.toFixed(1) }} %)</span>
            @if (gameOf(s); as g) { <button class="small" (click)="open.emit(g)">Ouvrir le bilan</button> }
          </div>
        } @else {
          <p class="hint">Touche un point pour voir la partie.</p>
        }
      </section>

      <section class="card">
        <h3>Par phase de jeu</h3>
        @for (ph of phases(); track ph.key) {
          <div class="bar-row">
            <span class="bl">{{ ph.label }} @if (ph.weak) { <em class="weak">point faible</em> }</span>
            <span class="track"><span class="fill" [style.width.%]="ph.acc"></span></span>
            <span class="bv">{{ ph.moves ? ph.acc.toFixed(0) + ' %' : '—' }}</span>
          </div>
        }
        <p class="hint">Précision moyenne de tes coups dans chaque phase (ouverture : 10 premiers coups ; finale : 6 pièces ou moins hors pions).</p>
        @if (weakTip(); as tip) { <p class="tip">{{ tip }}</p> }
      </section>

      @if (byHour(); as bh) {
        <section class="card">
          <h3>Selon l'heure de la partie</h3>
          @for (h of bh.rows; track h.key) {
            <div class="bar-row">
              <span class="bl">{{ h.label }} @if (h.best) { <em class="best-t">meilleur moment</em> }</span>
              <span class="track"><span class="fill" [style.width.%]="h.acc"></span></span>
              <span class="bv">{{ h.acc.toFixed(0) }}&nbsp;% <small>({{ h.n }})</small></span>
            </div>
          }
          <p class="hint">Précision moyenne selon l'heure de fin de partie : matin 6 h – 12 h, après-midi 12 h – 18 h, soirée 18 h – 23 h, nuit 23 h – 6 h (créneaux d'au moins 3 parties ; nombre de parties entre parenthèses).</p>
        </section>
      }

      <div class="two">
        <section class="card">
          <h3>Par cadence</h3>
          <table>
            <thead><tr><th>Cadence</th><th>Parties</th><th>Score</th><th>Précision</th></tr></thead>
            <tbody>
              @for (c of byCadence(); track c.key) {
                <tr><td>{{ c.label }}</td><td>{{ c.n }}</td><td>{{ c.score }} %</td><td>{{ c.acc.toFixed(1) }}</td></tr>
              }
            </tbody>
          </table>
        </section>
        <section class="card">
          <h3>Ouvertures</h3>
          <table>
            <thead><tr><th>Ouverture</th><th>Parties</th><th>Score</th><th>Précision</th></tr></thead>
            <tbody>
              @for (o of byOpening(); track o.key) {
                <tr><td>{{ o.label }} <small>{{ o.color === 'w' ? 'Blancs' : 'Noirs' }}</small></td><td>{{ o.n }}</td><td>{{ o.score }} %</td><td>{{ o.acc.toFixed(1) }}</td></tr>
              }
            </tbody>
          </table>
        </section>
      </div>

      <details class="card">
        <summary>Toutes les parties analysées ({{ stats().length }})</summary>
        <table>
          <thead><tr><th>Date</th><th>Adversaire</th><th>Résultat</th><th>Précision</th><th>Gaffes</th></tr></thead>
          <tbody>
            @for (s of reversed(); track s.id) {
              <tr (click)="selected.set(s)">
                <td>{{ date(s.date) }}</td><td>{{ s.opponent }}</td><td [class]="s.outcome">{{ outcomeLabel[s.outcome] }}</td>
                <td>{{ s.accuracy.toFixed(1) }}</td><td>{{ s.counts.blunder ?? 0 }}</td>
              </tr>
            }
          </tbody>
        </table>
        <button class="small danger" (click)="reset()">Effacer ces statistiques</button>
      </details>
    }
    <p class="hint">Pour sauvegarder ou transférer tes statistiques : onglet Paramètres (⚙).</p>
  `,
  styles: [`
    .best-t { font-style: normal; font-size: .72rem; color: var(--best); margin-left: .3rem; }
    :host { display: grid; gap: 1rem; }
    .batch-ask, .batch-run, .empty, .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .8rem 1rem; }
    .batch-ask p, .empty p { margin: 0; }
    .batch-ask { display: grid; gap: .6rem; }
    .batch-run { display: grid; gap: .5rem; }
    .batch-run progress { width: 100%; accent-color: var(--accent); }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; }
    .hint { color: var(--muted); font-size: .82rem; margin: 0; }
    .muted { color: var(--muted); }
    .empty h2 { margin: 0 0 .4rem; font-family: var(--serif); font-weight: 600; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: .6rem; }
    .tile { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .7rem .8rem; display: grid; gap: .15rem; }
    .k { color: var(--muted); font-size: .8rem; }
    .v { font-family: var(--serif); font-size: 1.7rem; font-variant-numeric: tabular-nums; }
    .d { font-size: .78rem; color: var(--muted); } .d.up { color: var(--best); } .d.down { color: var(--blunder); }
    .card { display: grid; gap: .6rem; }
    h3 { margin: 0; font-size: 1rem; }
    .legend { display: flex; gap: .4rem .9rem; flex-wrap: wrap; font-size: .78rem; color: var(--muted); }
    .legend span { display: inline-flex; align-items: center; gap: .35rem; }
    .dot { width: .6rem; height: .6rem; border-radius: 50%; display: inline-block; }
    .dot.win { background: var(--best); } .dot.draw { background: var(--good); } .dot.loss { background: var(--blunder); }
    .ln { width: 1rem; height: 2px; background: var(--accent); display: inline-block; }
    .chart { width: 100%; height: auto; display: block; overflow: visible; }
    .grid { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .axis { fill: var(--muted); font-size: 8px; }
    .avg { fill: none; stroke: var(--accent); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
    .pt { cursor: pointer; }
    .hit { fill: transparent; }
    .mark { stroke: var(--panel); stroke-width: 1.5; }
    .mark.win { fill: var(--best); } .mark.draw { fill: var(--good); } .mark.loss { fill: var(--blunder); }
    .pt.sel .mark { stroke: var(--chalk); stroke-width: 2; }
    .sel-info { display: grid; gap: .2rem; font-size: .88rem; justify-items: start; }
    .small { padding: .25rem .6rem; font-size: .82rem; min-height: 0; }
    .bar-row { display: grid; grid-template-columns: 8.5rem 1fr 3rem; gap: .6rem; align-items: center; font-size: .9rem; }
    .track { height: .7rem; background: var(--ink); border-radius: 4px; overflow: hidden; }
    .fill { display: block; height: 100%; background: var(--accent); border-radius: 0 4px 4px 0; }
    .bv { text-align: right; font-variant-numeric: tabular-nums; }
    .weak { font-style: normal; font-size: .7rem; color: var(--mistake); margin-left: .3rem; }
    .tip { margin: 0; font-size: .88rem; border-left: 3px solid var(--accent); padding-left: .6rem; }
    .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1rem; }
    table { width: 100%; border-collapse: collapse; font-size: .85rem; font-variant-numeric: tabular-nums; }
    th { text-align: left; color: var(--muted); font-weight: 500; font-size: .75rem; padding: .25rem .3rem; border-bottom: 1px solid var(--line); }
    td { padding: .35rem .3rem; border-bottom: 1px solid rgba(59, 74, 94, .5); }
    td:not(:first-child), th:not(:first-child) { white-space: nowrap; text-align: right; }
    td small { color: var(--muted); }
    tbody tr { cursor: default; }
    td.win { color: var(--best); } td.loss { color: var(--blunder); } td.draw { color: var(--muted); }
    summary { cursor: pointer; font-weight: 600; }
    .danger { justify-self: start; color: var(--blunder); }
    @media (max-width: 600px) { .bar-row { grid-template-columns: 6.8rem 1fr 2.6rem; font-size: .85rem; } }
  `],
})
export class ProgressComponent implements OnDestroy {
  username = input.required<string>();
  games = input<ChessComGame[]>([]);
  open = output<ChessComGame>();

  private otb = inject(OtbGamesService);
  private statsService = inject(StatsService);
  private reviews = inject(ReviewService);
  private book = inject(OpeningBookService);
  private prefetch = inject(PrefetchService);
  private notify = inject(NotifyService);
  private ctrl?: AbortController;

  readonly w = W;
  readonly h = H;
  readonly pad = PAD;
  readonly batchDepth = BATCH_DEPTH;
  readonly outcomeLabel = OUTCOME_LABELS;
  abs = Math.abs;

  selected = signal<GameStat | null>(null);
  batch = signal<{ game: number; games: number; done: number; total: number } | null>(null);

  stats = computed(() => {
    this.statsService.all();
    return this.statsService.forUser(this.username());
  });
  reversed = computed(() => [...this.stats()].reverse());

  /** Parties chargées pas encore analysées (les plus récentes d'abord). */
  pending = computed(() => {
    const done = new Set(this.stats().map((s) => s.id));
    return this.games().filter((g) => !done.has(g.url));
  });
  private batchStart = 0;
  batchEta = computed(() => {
    const b = this.batch();
    return b ? etaLabel(this.batchStart, (b.game - 1 + (b.total ? b.done / b.total : 0)) / b.games) : '';
  });
  batchSizes = computed(() => {
    const n = this.pending().length;
    return [...new Set([Math.min(5, n), Math.min(20, n), n])].filter((x) => x > 0);
  });

  avgAcc = computed(() => mean(this.stats().map((s) => s.accuracy)));
  blundersPerGame = computed(() => mean(this.stats().map((s) => s.counts.blunder ?? 0)));
  /** Parties analysées avant l'ajout des coups manqués : non comptées ; null s'il n'y en a pas d'autres. */
  missesPerGame = computed(() => {
    const known = this.stats().flatMap((s) => (s.counts.miss == null ? [] : [s.counts.miss]));
    return known.length ? mean(known) : null;
  });
  score = computed(() => {
    const s = this.stats();
    return Math.round((mean(s.map((x) => (x.outcome === 'win' ? 1 : x.outcome === 'draw' ? 0.5 : 0))) || 0) * 100);
  });
  /** Niveau estimé (perte moyenne par coup, calibrée comme dans le bilan) sur les 10 dernières parties analysées. */
  level = computed(() => {
    const last = this.stats().filter((s) => s.myRating > 0).slice(-10);
    if (last.length < 3) return null;
    const est = mean(last.map((s) => gameRating(s.acpl, s.myRating, 40, calibration(s.depth))));
    return { est: Math.round(est / 10) * 10, rating: Math.round(mean(last.map((s) => s.myRating))) };
  });

  /** Évolution : précision des 10 dernières parties moins celle des précédentes. */
  trend = computed(() => {
    const s = this.stats();
    if (s.length < 12) return null;
    const last = s.slice(-10);
    const before = s.slice(0, -10).slice(-20);
    return mean(last.map((x) => x.accuracy)) - mean(before.map((x) => x.accuracy));
  });

  /** Sortie de la théorie : coup moyen, qui sort le premier et évolution des chances de gain juste après. */
  afterBook = computed(() => {
    const list = this.stats().filter((s) => s.afterBook);
    if (list.length < 3) return null;
    const ab = list.map((s) => s.afterBook!);
    return {
      delta: Math.round(mean(ab.map((a) => a.delta))),
      move: Math.round(mean(ab.map((a) => Math.ceil((a.ply + 1) / 2)))),
      mine: Math.round((ab.filter((a) => a.byMe).length / ab.length) * 100),
    };
  });

  /** Part des erreurs et gaffes commises la pendule presque vide (parties avec pendules seulement). */
  timeTrouble = computed(() => {
    const withClock = this.stats().filter((s) => s.timeTroubleFaults != null && s.faults != null);
    const total = withClock.reduce((a, s) => a + (s.faults ?? 0), 0);
    if (total < 5) return null;
    const n = withClock.reduce((a, s) => a + (s.timeTroubleFaults ?? 0), 0);
    return { n, total, pct: Math.round((n / total) * 100) };
  });

  private shown = computed(() => this.stats().slice(-40));
  private yRange = computed(() => {
    const lo = Math.min(...this.shown().map((s) => s.accuracy));
    const min = Math.max(0, Math.floor(Math.min(50, lo) / 10) * 10);
    return [min, 100] as const;
  });
  private sx = (i: number) => {
    const n = this.shown().length;
    return PAD.l + (n > 1 ? (i / (n - 1)) * (W - PAD.l - PAD.r) : (W - PAD.l - PAD.r) / 2);
  };
  private sy = (v: number) => {
    const [a, b] = this.yRange();
    return PAD.t + (1 - (v - a) / (b - a)) * (H - PAD.t - PAD.b);
  };
  grid = computed(() => {
    const [a] = this.yRange();
    const out: { v: number; y: number }[] = [];
    for (let v = a; v <= 100; v += a <= 40 ? 20 : 10) out.push({ v, y: this.sy(v) });
    return out;
  });
  points = computed(() => this.shown().map((s, i) => ({ s, x: this.sx(i), y: this.sy(s.accuracy) })));
  avgLine = computed(() =>
    this.shown()
      .map((_, i, arr) => {
        const win = arr.slice(Math.max(0, i - 4), i + 1);
        return `${this.sx(i).toFixed(1)},${this.sy(mean(win.map((x) => x.accuracy))).toFixed(1)}`;
      })
      .join(' '),
  );

  phases = computed(() => {
    const keys: Phase[] = ['opening', 'middlegame', 'endgame'];
    const rows = keys.map((key) => {
      let sum = 0;
      let moves = 0;
      for (const s of this.stats()) {
        sum += s.phases[key].acc * s.phases[key].moves;
        moves += s.phases[key].moves;
      }
      return { key, label: PHASE_LABELS[key], acc: moves ? sum / moves : 0, moves, weak: false };
    });
    const valid = rows.filter((r) => r.moves >= 20);
    if (valid.length >= 2) {
      const worst = valid.reduce((a, b) => (b.acc < a.acc ? b : a));
      worst.weak = true;
    }
    return rows;
  });

  weakTip = computed(() => {
    const tt = this.timeTrouble();
    if (tt && tt.pct >= 40) return `${tt.pct} % de tes fautes arrivent quand ta pendule est presque vide : garde du temps pour la fin de partie.`;
    const w = this.phases().find((p) => p.weak);
    if (!w) return '';
    if (w.key === 'opening') return "Tes ouvertures te coûtent le plus : l'onglet Ouvertures permet de réviser tes lignes.";
    if (w.key === 'endgame') return 'Tu perds le plus de précision en finale : prends ton temps quand il reste peu de pièces.';
    return "Le milieu de jeu est ta phase la moins précise : l'onglet Entraînement reprend tes erreurs.";
  });

  byHour = computed(() => {
    const slots = [
      { key: 'morning', label: 'Matin', from: 6, to: 12 },
      { key: 'afternoon', label: 'Après-midi', from: 12, to: 18 },
      { key: 'evening', label: 'Soirée', from: 18, to: 23 },
      { key: 'night', label: 'Nuit', from: 23, to: 6 },
    ];
    const rows = slots
      .map((sl) => {
        const list = this.stats().filter((s) => {
          if (s.timeClass === OTB) return false; // heure de la partie inconnue
          const h = new Date(s.date * 1000).getHours();
          return sl.from < sl.to ? h >= sl.from && h < sl.to : h >= sl.from || h < sl.to;
        });
        return { key: sl.key, label: sl.label, n: list.length, acc: mean(list.map((x) => x.accuracy)), best: false };
      })
      .filter((r) => r.n >= 3);
    if (rows.length < 2) return null;
    const top = rows.reduce((a, b) => (b.acc > a.acc ? b : a));
    if (top.acc - Math.min(...rows.map((r) => r.acc)) >= 3) top.best = true;
    return { rows };
  });

  byCadence = computed(() => {
    const groups = new Map<string, GameStat[]>();
    for (const s of this.stats()) groups.set(s.timeClass, [...(groups.get(s.timeClass) ?? []), s]);
    return [...groups.entries()]
      .map(([key, list]) => ({ key, label: CLASS_LABELS[key] ?? key, ...this.agg(list) }))
      .sort((a, b) => b.n - a.n);
  });

  byOpening = computed(() => {
    const groups = new Map<string, GameStat[]>();
    for (const s of this.stats()) {
      if (!s.opening) continue;
      const k = `${s.color}|${s.opening}`;
      groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    return [...groups.entries()]
      .map(([key, list]) => ({ key, label: list[0].opening, color: list[0].color, ...this.agg(list) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);
  });

  private agg(list: GameStat[]) {
    return {
      n: list.length,
      score: Math.round(mean(list.map((x) => (x.outcome === 'win' ? 1 : x.outcome === 'draw' ? 0.5 : 0))) * 100),
      acc: mean(list.map((x) => x.accuracy)),
    };
  }

  date(t: number): string {
    return new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }

  gameOf(s: GameStat): ChessComGame | undefined {
    const saved = this.otb.byUrl(s.id);
    return saved ? otbToGame(saved, this.username()) : this.games().find((g) => g.url === s.id);
  }

  reset(): void {
    if (confirm('Effacer les statistiques de progrès de ce pseudo ? Les analyses en cache sont conservées.')) {
      this.statsService.clear(this.username());
      this.selected.set(null);
    }
  }

  async runBatch(n: number): Promise<void> {
    this.ctrl?.abort();
    this.prefetch.cancel(); // la série reprend ces parties : pas deux analyses en parallèle
    const ctrl = (this.ctrl = new AbortController());
    const list = this.pending().slice(0, n);
    const user = this.username();
    const release = await keepAwake();
    void this.notify.askPermission();
    this.batchStart = Date.now();
    await this.book.load();
    try {
      for (const [k, g] of list.entries()) {
        this.batch.set({ game: k + 1, games: list.length, done: 0, total: 1 });
        let r;
        try {
          r = await this.reviews.analyze(g.pgn, BATCH_DEPTH, (done, total) => this.batch.set({ game: k + 1, games: list.length, done, total }), ctrl.signal, g.url);
        } catch (e) {
          // Une partie illisible n'arrête pas la série : on passe à la suivante.
          if ((e as Error).name === 'AbortError') throw e;
          console.warn('Partie ignorée', g.url, e);
          continue;
        }
        if (ctrl.signal.aborted) return;
        const id = this.book.ready() ? this.book.identify(r.fens) : null;
        // Le point de vue doit être celui du joueur : on ignore une partie où il n'apparaît pas.
        if (outcomeFor(g, user)) this.statsService.record(g, r, user, BATCH_DEPTH, id?.entry.family, id?.ply);
      }
      void this.notify.send('Analyse terminée', `${list.length} partie${list.length > 1 ? 's' : ''} analysée${list.length > 1 ? 's' : ''} : tes statistiques sont à jour.`, { tab: 'progress' });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') console.error(e);
    } finally {
      release();
      if (this.ctrl === ctrl) this.batch.set(null);
    }
  }

  stop(): void {
    this.ctrl?.abort();
    this.batch.set(null);
  }

  ngOnDestroy(): void {
    this.ctrl?.abort();
  }
}
