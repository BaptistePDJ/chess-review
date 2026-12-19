import { Component, computed, inject, input, signal } from '@angular/core';
import { ChessComService } from '../../core/chesscom.service';
import { ChessComGame, outcomeFor } from '../../core/models';

const CLASS_LABELS: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Par jour', classical: 'Classique' };
const W = 320;
const H = 130;
const PAD = { l: 30, r: 8, t: 10, b: 16 };

interface Pt { rating: number; date: number; opponent: string; x: number; y: number }

/** Bilan des 7 derniers jours et courbe du classement chess.com du joueur, par cadence, à partir des parties chargées (aucune analyse requise). */
@Component({
  selector: 'app-rating-chart',
  standalone: true,
  template: `
    @if (week(); as w) {
      <section class="card week" aria-label="Bilan des 7 derniers jours">
        <h3>Tes 7 derniers jours</h3>
        <p class="sum">
          <strong>{{ w.n }}</strong> partie{{ w.n > 1 ? 's' : '' }} ·
          <span class="win">{{ w.win }} V</span> <span class="muted">{{ w.draw }} N</span> <span class="loss">{{ w.loss }} D</span>
          · {{ w.score }}&nbsp;% des points
          @if (w.prev !== null) {
            <span class="muted">(semaine d'avant&nbsp;: {{ w.prev }}&nbsp;%)</span>
          }
        </p>
      </section>
    }
    @if (classes().length) {
      <section class="card">
        <div class="head">
          <h3>Classement {{ site() }}</h3>
          @if (classes().length > 1) {
            <div class="seg" role="group" aria-label="Cadence">
              @for (c of classes(); track c.key) {
                <button [class.on]="current() === c.key" [attr.aria-pressed]="current() === c.key" (click)="pick.set(c.key)">{{ c.label }}</button>
              }
            </div>
          }
        </div>
        @if (summary(); as s) {
          <p class="sum">
            <strong>{{ s.last }}</strong>
            <span [class.up]="s.delta > 0" [class.down]="s.delta < 0">{{ s.delta > 0 ? '▲ +' : s.delta < 0 ? '▼ ' : '' }}{{ s.delta }}</span>
            <span class="muted">sur {{ s.n }} parties · max {{ s.max }}</span>
          </p>
        }
        <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" class="chart" role="img"
             [attr.aria-label]="'Évolution du classement ' + (summary()?.label ?? '') + ', de ' + (summary()?.first ?? '') + ' à ' + (summary()?.last ?? '')"
             (pointermove)="scrub($event)" (pointerdown)="scrub($event)" (pointerleave)="hover.set(-1)">
          @for (g of grid(); track g.v) {
            <line [attr.x1]="pad.l" [attr.x2]="w - pad.r" [attr.y1]="g.y" [attr.y2]="g.y" class="grid" />
            <text [attr.x]="pad.l - 4" [attr.y]="g.y + 3" class="axis" text-anchor="end">{{ g.v }}</text>
          }
          <polyline [attr.points]="line()" class="ln" />
          @if (hovered(); as p) {
            <line [attr.x1]="p.x" [attr.x2]="p.x" [attr.y1]="pad.t" [attr.y2]="h - pad.b" class="cross" />
            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4" class="dot" />
          } @else if (points().length) {
            <circle [attr.cx]="points()[points().length - 1].x" [attr.cy]="points()[points().length - 1].y" r="4" class="dot" />
          }
        </svg>
        <p class="hint" aria-live="polite">
          @if (hovered(); as p) {
            {{ p.rating }} après la partie contre {{ p.opponent }} · {{ day(p.date) }}
          } @else {
            Glisse le doigt sur la courbe pour voir chaque partie.
          }
        </p>
      </section>
    }
    @if (vsLevel(); as lv) {
      <section class="card">
        <h3>Selon le niveau de l'adversaire</h3>
        <p class="legend"><span><i class="sw w"></i>Victoires</span><span><i class="sw d"></i>Nulles</span><span><i class="sw l"></i>Défaites</span></p>
        <div class="levels">
          @for (b of lv; track b.key) {
            <div class="lvl">
              <span class="k">{{ b.label }}</span>
              <span class="bar" role="img" [attr.aria-label]="b.win + ' victoires, ' + b.draw + ' nulles, ' + b.loss + ' défaites'">
                <i class="w" [style.flex-grow]="b.win"></i><i class="d" [style.flex-grow]="b.draw"></i><i class="l" [style.flex-grow]="b.loss"></i>
              </span>
              <span class="v">{{ b.score }}&nbsp;% <small>· {{ b.n }} p.</small></span>
            </div>
          }
        </div>
        <p class="hint">Score (points marqués) selon l'écart de classement avec l'adversaire, sur les parties chargées.</p>
      </section>
    }
  `,
  styles: [`
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border: 1px solid var(--line); border-radius: var(--radius); padding: .8rem; display: grid; gap: .4rem; min-width: 0; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap; }
    h3 { margin: 0; font-size: .95rem; }
    .seg { display: flex; gap: .25rem; flex-wrap: wrap; }
    .seg button { padding: .15rem .55rem; font-size: .78rem; min-height: 0; }
    .seg button.on { background: var(--pop); border-color: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); font-weight: 600; }
    .sum { margin: 0; display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .sum strong { font-size: 1.4rem; }
    :host { display: grid; gap: 1rem; }
    .week .sum { font-size: .9rem; }
    .levels { display: grid; gap: .45rem; }
    .lvl { display: grid; grid-template-columns: minmax(0, 8.5rem) minmax(0, 1fr) 5.4rem; align-items: center; gap: .6rem; font-size: .85rem; }
    .lvl .k { color: var(--muted); }
    .lvl .v { font-weight: 600; white-space: nowrap; text-align: right; } .lvl small { font-weight: 400; color: var(--muted); }
    .bar { display: flex; gap: 2px; height: .7rem; border-radius: 4px; overflow: hidden; background: var(--panel-2); }
    .bar i { display: block; flex-basis: 0; min-width: 0; }
    .legend { margin: 0; display: flex; gap: .8rem; font-size: .75rem; color: var(--muted); }
    .legend span { display: inline-flex; align-items: center; gap: .3rem; }
    .sw { width: .6rem; height: .6rem; border-radius: 2px; display: inline-block; }
    .sw.w { background: var(--best); } .sw.d { background: var(--good); } .sw.l { background: var(--blunder); }
    .bar .w { background: var(--best); } .bar .d { background: var(--good); } .bar .l { background: var(--blunder); }
    .win { color: var(--win-ink); } .loss { color: var(--loss-ink); }
    .up { color: var(--win-ink); } .down { color: var(--loss-ink); }
    .muted, .hint { color: var(--muted); font-size: .8rem; }
    .hint { margin: 0; min-height: 1.2em; }
    .chart { width: 100%; height: auto; display: block; overflow: visible; touch-action: pan-y; cursor: crosshair; }
    .grid { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .axis { fill: var(--muted); font-size: 8px; }
    .ln { fill: none; stroke: var(--accent); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
    .cross { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
    .dot { fill: var(--accent); stroke: var(--panel); stroke-width: 2; }
  `],
})
export class RatingChartComponent {
  private chesscom = inject(ChessComService);
  site = () => this.chesscom.siteName();
  games = input<ChessComGame[]>([]);
  username = input.required<string>();

  readonly w = W;
  readonly h = H;
  readonly pad = PAD;

  pick = signal('');
  hover = signal(-1);

  /** Parties classées du joueur, par cadence, dans l'ordre chronologique. */
  private byClass = computed(() => {
    const me = this.username().toLowerCase();
    const map = new Map<string, { rating: number; date: number; opponent: string }[]>();
    for (const g of this.games()) {
      if (g.rated === false || g.rules !== 'chess') continue;
      const white = g.white.username.toLowerCase() === me;
      if (!white && g.black.username.toLowerCase() !== me) continue;
      const mine = white ? g.white : g.black;
      const opp = white ? g.black : g.white;
      if (!mine.rating) continue;
      const list = map.get(g.time_class) ?? [];
      list.push({ rating: mine.rating, date: g.end_time, opponent: opp.username });
      map.set(g.time_class, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.date - b.date);
    return map;
  });

  classes = computed(() =>
    [...this.byClass().entries()]
      .filter(([, l]) => l.length >= 3)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([key]) => ({ key, label: CLASS_LABELS[key] ?? key })),
  );

  current = computed(() => {
    const keys = this.classes().map((c) => c.key);
    return keys.includes(this.pick()) ? this.pick() : (keys[0] ?? '');
  });

  private series = computed(() => this.byClass().get(this.current()) ?? []);

  private range = computed(() => {
    const r = this.series().map((s) => s.rating);
    const lo = Math.min(...r);
    const hi = Math.max(...r);
    // Pas « rond » donnant 2 à 4 graduations.
    const step = [25, 50, 100, 200, 500].find((s) => (hi - lo) / s <= 3) ?? 1000;
    const a = Math.floor(lo / step) * step;
    const b = Math.max(a + step, Math.ceil(hi / step) * step);
    return { a, b, step };
  });

  points = computed<Pt[]>(() => {
    const s = this.series();
    const { a, b } = this.range();
    const n = s.length;
    return s.map((p, i) => ({
      ...p,
      x: PAD.l + (n > 1 ? (i / (n - 1)) * (W - PAD.l - PAD.r) : (W - PAD.l - PAD.r) / 2),
      y: PAD.t + (1 - (p.rating - a) / (b - a)) * (H - PAD.t - PAD.b),
    }));
  });

  line = computed(() => this.points().map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));

  grid = computed(() => {
    const { a, b, step } = this.range();
    const out: { v: number; y: number }[] = [];
    for (let v = a; v <= b; v += step) out.push({ v, y: PAD.t + (1 - (v - a) / (b - a)) * (H - PAD.t - PAD.b) });
    return out;
  });

  summary = computed(() => {
    const s = this.series();
    if (!s.length) return null;
    const first = s[0].rating;
    const last = s[s.length - 1].rating;
    return {
      first, last, delta: last - first, n: s.length,
      max: Math.max(...s.map((x) => x.rating)),
      label: CLASS_LABELS[this.current()] ?? this.current(),
    };
  });

  /** Parties des 7 derniers jours (toutes cadences) comparées aux 7 jours précédents. */
  week = computed(() => {
    const me = this.username().toLowerCase();
    const now = Date.now() / 1000;
    const mine = this.games().filter((g) => g.white.username.toLowerCase() === me || g.black.username.toLowerCase() === me);
    const tally = (from: number, to: number) => {
      const t = { n: 0, win: 0, draw: 0, loss: 0 };
      for (const g of mine) {
        if (g.end_time < from || g.end_time >= to) continue;
        t.n++;
        t[outcomeFor(g, me)]++;
      }
      return { ...t, score: t.n ? Math.round(((t.win + t.draw / 2) / t.n) * 100) : 0 };
    };
    const cur = tally(now - 7 * 86400, Infinity);
    if (!cur.n) return null;
    const prev = tally(now - 14 * 86400, now - 7 * 86400);
    return { ...cur, prev: prev.n >= 3 ? prev.score : null };
  });

  /** Score contre des adversaires plus forts, de même niveau (±100) ou plus faibles. */
  vsLevel = computed(() => {
    const me = this.username().toLowerCase();
    const buckets = [
      { key: 'up', label: 'Plus fort (+100)', n: 0, win: 0, draw: 0, loss: 0, score: 0 },
      { key: 'eq', label: 'Même niveau', n: 0, win: 0, draw: 0, loss: 0, score: 0 },
      { key: 'down', label: 'Moins fort (−100)', n: 0, win: 0, draw: 0, loss: 0, score: 0 },
    ];
    for (const g of this.games()) {
      const white = g.white.username.toLowerCase() === me;
      if (!white && g.black.username.toLowerCase() !== me) continue;
      const mine = white ? g.white : g.black;
      const opp = white ? g.black : g.white;
      if (!mine.rating || !opp.rating) continue;
      const diff = opp.rating - mine.rating;
      const b = buckets[diff > 100 ? 0 : diff < -100 ? 2 : 1];
      b.n++;
      b[outcomeFor(g, me)]++;
    }
    const used = buckets.filter((b) => b.n > 0);
    if (used.length < 2 || used.reduce((a, b) => a + b.n, 0) < 8) return null;
    return used.map((b) => ({ ...b, score: Math.round(((b.win + b.draw / 2) / b.n) * 100) }));
  });

  hovered = computed(() => this.points()[this.hover()] ?? null);

  scrub(e: PointerEvent): void {
    const svg = e.currentTarget as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    if (!box.width) return;
    const x = ((e.clientX - box.left) / box.width) * W;
    const pts = this.points();
    let best = -1;
    let dist = Infinity;
    pts.forEach((p, i) => {
      const d = Math.abs(p.x - x);
      if (d < dist) { dist = d; best = i; }
    });
    this.hover.set(best);
  }

  day(t: number): string {
    return new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
}
