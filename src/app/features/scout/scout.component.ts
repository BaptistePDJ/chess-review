import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, input, output, signal, viewChild, ElementRef } from '@angular/core';
import { ChessComService } from '../../core/chesscom.service';
import { etaLabel } from '../../core/eta';
import { ChessComGame, Side, outcomeFor } from '../../core/models';
import { OpeningBookService } from '../../core/opening-book.service';
import { repertoireOf } from '../../core/opening-leaks';
import { PrefetchService } from '../../core/prefetch.service';
import { ReviewService } from '../../core/review.service';
import { ScoutedGame, gamesAt, nextMoves, planAgainst, scoutGame, scoutReport } from '../../core/scouting';
import { GameStat, PHASE_LABELS, Phase, statOf } from '../../core/stats.service';
import { keepAwake } from '../../core/wake-lock';
import { BoardComponent } from '../board/board.component';

const RECENT_KEY = 'chess-review:scouted';
const CLASS_LABELS: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Par jour', classical: 'Classique' };
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ENGINE_GAMES = 10;
const ENGINE_DEPTH = 12;

/** Préparation contre un adversaire : ses ouvertures, ses points faibles et quoi jouer contre lui. */
@Component({
  selector: 'app-scout',
  standalone: true,
  imports: [BoardComponent],
  template: `
    <button class="back" (click)="closed.emit()">← Parties</button>
    <section class="card">
      <h2>Préparer un adversaire</h2>
      <form class="search" (submit)="$event.preventDefault(); load(q.value)">
        <input #q [value]="name()" [placeholder]="'Pseudo ' + chesscom.siteName()" [attr.aria-label]="'Pseudo ' + chesscom.siteName() + ' de l’adversaire'"
               autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" />
        <button type="submit" class="primary" [disabled]="loading()">Étudier</button>
      </form>
      @if (!name() || error()) {
        @if (suggestions().length) {
          <div class="chips" role="group" aria-label="Adversaires récents">
            @for (s of suggestions(); track s) { <button (click)="load(s)">{{ s }}</button> }
          </div>
        } @else {
          <p class="muted">Ses ouvertures, ses points faibles et quoi jouer contre lui, d'après ses parties publiques.</p>
        }
      }
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (loading()) { <p class="muted" role="status">{{ progress() || 'Chargement de ses parties…' }}</p> }
    </section>

    @if (report(); as r) {
      <section class="card">
        <h3>{{ displayName() }}@if (rating(); as e) { <small> · {{ e }}</small> }</h3>
        @if (cadences().length > 1) {
          <div class="chips" role="group" aria-label="Cadence">
            <button [class.on]="!cadence()" [attr.aria-pressed]="!cadence()" (click)="setCadence('')">Toutes</button>
            @for (c of cadences(); track c.key) {
              <button [class.on]="cadence() === c.key" [attr.aria-pressed]="cadence() === c.key" (click)="setCadence(c.key)">{{ c.label }} <small>{{ c.n }}</small></button>
            }
          </div>
        }
        <div class="tiles">
          <div><span class="k">Score</span><b>{{ r.all.score }} %</b><small>{{ r.all.n }} parties</small></div>
          <div><span class="k">Blancs</span><b>{{ r.white.n ? r.white.score + ' %' : '—' }}</b><small>{{ r.white.n }} parties</small></div>
          <div><span class="k">Noirs</span><b>{{ r.black.n ? r.black.score + ' %' : '—' }}</b><small>{{ r.black.n }} parties</small></div>
        </div>
        <p class="muted">Depuis le {{ since() }}.@if (versus(); as v) { Contre toi : {{ v.win }} V · {{ v.draw }} N · {{ v.loss }} D. }</p>
      </section>

      <section class="card">
        <h3>Ton plan</h3>
        @if (plan().white; as m) {
          <button class="line" (click)="explore('b', m.path)">
            <span class="k">Tu as les Blancs</span>
            <span><b>{{ m.label }}</b> : il y marque {{ m.score }}&nbsp;% ({{ m.n }} parties).
              @if (m.reply; as rep) { Il répond surtout <b>{{ rep.label }}</b> ({{ rep.pct }}&nbsp;%). }
              @if (!m.mine && username()) { <em>Pas dans ton répertoire habituel.</em> }</span>
          </button>
        }
        @for (b of plan().black; track b.vs) {
          <button class="line" (click)="explore('w', b.move?.path ?? [])">
            <span class="k">Tu as les Noirs, il joue {{ b.vs }} ({{ b.pct }}&nbsp;%)</span>
            @if (b.move; as m) {
              <span><b>{{ m.label }}</b> : il y marque {{ m.score }}&nbsp;% ({{ m.n }} parties).
                @if (m.reply; as rep) { Il continue surtout par <b>{{ rep.label }}</b> ({{ rep.pct }}&nbsp;%). }
                @if (!m.mine && username()) { <em>Pas dans ton répertoire habituel.</em> }</span>
            } @else { <span>Pas assez de parties pour conseiller une réponse.</span> }
          </button>
        }
        @if (!plan().white && !plan().black.length) { <p class="muted">Pas assez de parties pour conseiller un premier coup.</p> }
      </section>

      <section class="card">
        <h3>Ses points faibles</h3>
        @for (i of r.weak; track i.title) {
          <div class="insight weak">
            <b>{{ i.title }}</b><span>{{ i.detail }}</span>
            @if (i.family) { <button class="small" (click)="study.emit({ family: i.family, color: i.color === 'w' ? 'b' : 'w' })">Étudier cette ouverture</button> }
          </div>
        } @empty { <p class="muted">Rien de net dans ses résultats{{ r.all.n < 30 ? ' : il a peu de parties récentes' : '' }}.</p> }
        @if (r.leaks.length) {
          <h4>Où il quitte la théorie</h4>
          @for (l of r.leaks; track l.family + l.path.join() + l.played) {
            <button class="line" (click)="explore(l.color, l.path)">
              <span class="k">{{ l.family }} · {{ l.color === 'w' ? 'Blancs' : 'Noirs' }}, coup {{ l.moveNo }}</span>
              <span>Il joue <b>{{ l.played }}</b> au lieu de <b>{{ l.main }}</b> ({{ l.n }} fois, {{ l.score }}&nbsp;% des points)</span>
            </button>
          }
        }
        @if (r.strong.length) {
          <h4>À éviter</h4>
          @for (i of r.strong; track i.title) { <div class="insight strong"><b>{{ i.title }}</b><span>{{ i.detail }}</span></div> }
        }
      </section>

      <section class="card">
        <h3>Phase la plus faible</h3>
        @if (engine(); as e) {
          <p class="muted" role="status">Partie {{ e.game }}/{{ e.games }}. {{ eta() }}</p>
          <progress [value]="fraction()" max="1" aria-label="Analyse de ses parties"></progress>
          <button class="small" (click)="stopEngine()">Arrêter</button>
        } @else if (phases()) {
          @if (phases(); as ph) {
            @for (p of ph.rows; track p.key) {
              <div class="phase">
                <span>{{ p.label }} @if (p.weak) { <em class="flag">point faible</em> }</span>
                <span class="track"><i [style.width.%]="p.acc"></i></span>
                <span class="num">{{ p.moves ? p.acc.toFixed(0) + ' %' : '—' }}</span>
                <small>ses adversaires : {{ p.oppMoves ? p.opp.toFixed(0) + ' %' : '—' }}</small>
              </div>
            }
            <p class="muted">Précision sur {{ ph.n }} parties analysées, comparée à celle de ses adversaires dans les mêmes parties.</p>
          }
        } @else if (engineList().length) {
          <p class="muted">Stockfish peut analyser ses {{ engineList().length }} dernières parties pour voir où il se trompe : ouverture, milieu de jeu ou finale.</p>
          <button (click)="runEngine()">Analyser {{ engineList().length }} parties</button>
        } @else { <p class="muted">Pas de partie assez longue à analyser.</p> }
      </section>

      <section class="card" #explorer>
        <h3>Ses ouvertures</h3>
        <div class="chips" role="group" aria-label="Camp de l'adversaire">
          <button [class.on]="side() === 'w'" [attr.aria-pressed]="side() === 'w'" (click)="setSide('w')">Il a les Blancs</button>
          <button [class.on]="side() === 'b'" [attr.aria-pressed]="side() === 'b'" (click)="setSide('b')">Il a les Noirs</button>
        </div>
        <div class="layout">
          <div class="left">
            <app-board [fen]="fen()" [orientation]="side() === 'w' ? 'black' : 'white'" [lastMove]="lastMove()"
                       [interactive]="true" [dests]="dests()" (moved)="onMove($event)" />
            <div class="controls">
              <button (click)="path.set([])" [disabled]="!path().length" aria-label="Début">⏮</button>
              <button (click)="path.set(path().slice(0, -1))" [disabled]="!path().length" aria-label="Coup précédent">◀</button>
            </div>
          </div>
          <div class="right">
            <h4>{{ hisTurn() ? 'Il joue' : 'On lui joue' }} <small>({{ here().length }} partie{{ here().length > 1 ? 's' : '' }})</small></h4>
            @for (m of moves(); track m.uci) {
              <button class="move" (click)="follow(m.uci)">
                <b>{{ prefix() }} {{ m.san }}</b>
                <span class="track"><i [style.width.%]="m.n / here().length * 100"></i></span>
                <span class="num">{{ m.n }} p. · {{ m.score }}&nbsp;%</span>
              </button>
            } @empty { <p class="muted">Fin des coups étudiés pour cette ligne.</p> }
            <p class="muted">{{ lineText() }}</p>
            <p class="muted">Nombre de parties et part des points qu'il y marque.</p>
            @if (path().length && here().length) {
              <h4>Ses parties</h4>
              @for (g of here().slice(0, 4); track g.game.url) {
                <button class="game" (click)="open.emit({ game: g.game, viewer: name() })">
                  <span>{{ g.game.white.username }} – {{ g.game.black.username }}</span>
                  <small>{{ g.pts === 1 ? 'Il gagne' : g.pts === 0 ? 'Il perd' : 'Nulle' }} · {{ date(g.game.end_time) }}</small>
                </button>
              }
            }
          </div>
        </div>
        @if (r.families.length) {
          <h4>Ouvertures les plus jouées</h4>
          <ul class="fams">
            @for (f of r.families.slice(0, 8); track f.family + f.color) {
              <li><span>{{ f.family }} <small>{{ f.color === 'w' ? 'Blancs' : 'Noirs' }}</small></span><span class="num">{{ f.n }} p. · {{ f.score }}&nbsp;%</span></li>
            }
          </ul>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
    .back { justify-self: start; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: 1rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: .7rem; }
    h2, h3, h4, p { margin: 0; overflow-wrap: anywhere; } h4 { font-size: .95rem; margin-top: .3rem; }
    small, .muted, .k { color: var(--muted); font-weight: 400; } .muted { font-size: .88rem; } .k { font-size: .8rem; }
    .error { color: var(--loss-ink); }
    .search { display: flex; gap: .5rem; max-width: 30rem; } .search input { flex: 1; min-width: 0; padding: .55rem .8rem; background: var(--ink); }
    .chips { display: flex; flex-wrap: wrap; gap: .4rem; }
    .chips button { padding: .35rem .75rem; font-size: .88rem; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    .chips button.on { background: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); } .chips .on small { color: inherit; }
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; }
    .tiles div { background: var(--panel-2); border-radius: 14px; padding: .55rem .7rem; display: grid; }
    .tiles b { font-family: var(--serif); font-size: 1.4rem; }
    .line { display: grid; gap: .15rem; text-align: left; font-weight: 400; font-size: .92rem; }
    em { font-style: normal; color: var(--inaccuracy); }
    :host-context(.ui-light) em { color: var(--gold); }
    .insight { display: grid; gap: .2rem; justify-items: start; font-size: .92rem; border-left: 4px solid var(--best); padding-left: .7rem; }
    .insight.strong { border-color: var(--mistake); }
    .small { padding: .3rem .7rem; font-size: .85rem; justify-self: start; margin-top: .2rem; }
    progress { width: 100%; accent-color: var(--accent); }
    .phase { display: grid; grid-template-columns: minmax(0, 1fr) 6rem 3rem; gap: .1rem .6rem; align-items: center; font-size: .92rem; }
    .phase small { grid-column: 1 / -1; } .flag { font-size: .78rem; }
    .track { height: .6rem; border-radius: 999px; background: var(--ink); overflow: hidden; } .track i { display: block; height: 100%; background: var(--accent); }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .layout { display: grid; grid-template-columns: minmax(0, 420px) minmax(0, 1fr); gap: 1.2rem; align-items: start; }
    .left, .right { display: grid; grid-template-columns: minmax(0, 1fr); gap: .5rem; align-content: start; }
    .controls { display: grid; grid-template-columns: 1fr 1fr; gap: .4rem; }
    .move { display: grid; grid-template-columns: 5rem minmax(0, 1fr) auto; gap: .6rem; align-items: center; text-align: left; font-weight: 400; font-size: .92rem; }
    .game { display: grid; text-align: left; font-size: .88rem; } .game span { overflow: hidden; text-overflow: ellipsis; }
    .fams { list-style: none; margin: 0; padding: 0; display: grid; gap: .35rem; font-size: .92rem; } .fams li { display: flex; justify-content: space-between; gap: .8rem; }
    /* Une colonne : hauteur réservée, pour que la page ne bouge pas à chaque coup. */
    @media (max-width: 860px) { .layout { grid-template-columns: minmax(0, 1fr); } .right { min-height: 34rem; } }
  `],
})
export class ScoutComponent implements OnInit, OnDestroy {
  readonly chesscom = inject(ChessComService);
  private book = inject(OpeningBookService);
  private reviews = inject(ReviewService);
  private prefetch = inject(PrefetchService);

  /** Pseudo de l'utilisateur et ses parties chargées : le plan part de ce qu'il joue déjà. */
  username = input('');
  games = input<ChessComGame[]>([]);
  /** Adversaire à étudier dès l'ouverture (depuis un bilan). */
  initial = input('');
  closed = output<void>();
  open = output<{ game: ChessComGame; viewer: string }>();
  study = output<{ family: string; color: Side }>();

  name = signal('');
  loading = signal(false);
  progress = signal('');
  error = signal('');
  private scouted = signal<ScoutedGame[]>([]);
  cadence = signal('');
  private run = 0;
  private explorer = viewChild<ElementRef<HTMLElement>>('explorer');
  private recent = signal(readRecent());

  suggestions = computed(() => {
    const me = this.username();
    const met = this.games().map((g) => (g.white.username.toLowerCase() === me ? g.black : g.white).username);
    const seen = new Set<string>();
    return [...this.recent(), ...met].filter((n) => !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase())).slice(0, 8);
  });

  list = computed(() => (this.cadence() ? this.scouted().filter((g) => g.game.time_class === this.cadence()) : this.scouted()));
  report = computed(() => (this.list().length ? scoutReport(this.list()) : null));
  plan = computed(() => {
    const me = this.username();
    return planAgainst(this.list(), me && me !== this.name() ? repertoireOf(this.games(), me) : null);
  });
  cadences = computed(() => {
    const n = new Map<string, number>();
    for (const g of this.scouted()) n.set(g.game.time_class, (n.get(g.game.time_class) ?? 0) + 1);
    return [...n].map(([key, count]) => ({ key, n: count, label: CLASS_LABELS[key] ?? key })).sort((a, b) => b.n - a.n);
  });
  private player = (g: ScoutedGame) => (g.color === 'w' ? g.game.white : g.game.black);
  displayName = computed(() => (this.scouted()[0] ? this.player(this.scouted()[0]).username : this.name()));
  rating = computed(() => (this.list()[0] ? this.player(this.list()[0]).rating : 0));
  since = computed(() => this.date(this.list()[this.list().length - 1]?.game.end_time ?? 0));

  /** Bilan de l'utilisateur contre lui (ses parties chargées et celles de l'adversaire). */
  versus = computed(() => {
    const me = this.username();
    const him = this.name();
    if (!me || me === him) return null;
    const byUrl = new Map([...this.games(), ...this.scouted().map((s) => s.game)].map((g) => [g.url, g]));
    const r = { win: 0, draw: 0, loss: 0 };
    let n = 0;
    for (const g of byUrl.values()) {
      const pair = [g.white.username.toLowerCase(), g.black.username.toLowerCase()];
      if (!pair.includes(me) || !pair.includes(him)) continue;
      r[outcomeFor(g, me)]++;
      n++;
    }
    return n ? r : null;
  });

  ngOnInit(): void {
    if (this.initial()) void this.load(this.initial());
  }

  async load(raw: string): Promise<void> {
    const name = raw.trim().toLowerCase();
    if (!name) return;
    const run = ++this.run;
    this.stopEngine();
    this.name.set(name);
    this.error.set('');
    this.progress.set('');
    this.scouted.set([]);
    this.analysed.set([]);
    this.cadence.set('');
    this.side.set('w');
    this.path.set([]);
    this.loading.set(true);
    try {
      const [games] = await Promise.all([this.chesscom.scoutingGames(name), this.book.load()]);
      const out: ScoutedGame[] = [];
      // Par petits lots : l'écran reste fluide pendant la lecture.
      for (let i = 0; i < games.length; i += 10) {
        if (run !== this.run) return;
        this.progress.set(`Lecture de ses parties : ${i}/${games.length}`);
        await new Promise((r) => setTimeout(r));
        for (const g of games.slice(i, i + 10)) {
          const s = scoutGame(g, name, this.book);
          if (s) out.push(s);
        }
      }
      if (run !== this.run) return;
      this.scouted.set(out);
      if (out.length) this.remember(this.displayName());
      else this.error.set('Aucune partie d’échecs standard trouvée sur ses 12 derniers mois d’activité.');
    } catch (e) {
      if (run !== this.run) return;
      this.error.set(e instanceof HttpErrorResponse && e.status === 404 ? 'Joueur introuvable.' : `Impossible de contacter ${this.chesscom.siteName()}. Vérifie ta connexion.`);
    } finally {
      if (run === this.run) this.loading.set(false);
    }
  }

  private remember(name: string): void {
    const list = [name, ...this.recent().filter((n) => n.toLowerCase() !== name.toLowerCase())].slice(0, 5);
    this.recent.set(list);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* stockage indisponible */ }
  }

  setCadence(c: string): void {
    this.stopEngine();
    this.analysed.set([]);
    this.cadence.set(c);
    this.path.set([]);
  }

  // ---------- explorateur ----------
  side = signal<Side>('w');
  path = signal<string[]>([]);
  here = computed(() => gamesAt(this.list(), this.side(), this.path()));
  private allMoves = computed(() => nextMoves(this.list(), this.side(), this.path()));
  moves = computed(() => this.allMoves().slice(0, 6));
  hisTurn = computed(() => (this.path().length % 2 === 0) === (this.side() === 'w'));
  prefix = computed(() => `${Math.floor(this.path().length / 2) + 1}${this.path().length % 2 ? '…' : '.'}`);
  fen = computed(() => this.here()[0]?.moves.fens[this.path().length] ?? START_FEN);
  lastMove = computed<[string, string] | null>(() => {
    const u = this.path()[this.path().length - 1];
    return u ? [u.slice(0, 2), u.slice(2, 4)] : null;
  });
  lineText = computed(() =>
    (this.here()[0]?.moves.sans.slice(0, this.path().length) ?? []).map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' '));
  dests = computed(() => {
    const d = new Map<string, string[]>();
    for (const m of this.allMoves()) d.set(m.uci.slice(0, 2), [...(d.get(m.uci.slice(0, 2)) ?? []), m.uci.slice(2, 4)]);
    return d;
  });

  setSide(s: Side): void {
    this.side.set(s);
    this.path.set([]);
  }

  explore(color: Side, path: string[]): void {
    this.side.set(color);
    this.path.set(path);
    this.explorer()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  follow(uci: string): void {
    this.path.update((p) => [...p, uci]);
  }

  onMove(e: { from: string; to: string; promotion?: string }): void {
    const m = this.allMoves().find((x) => x.uci.startsWith(e.from + e.to));
    if (m) this.follow(m.uci);
  }

  // ---------- précision par phase (moteur) ----------
  private ctrl?: AbortController;
  private startedAt = 0;
  engine = signal<{ game: number; games: number; part: number } | null>(null);
  private analysed = signal<{ him: GameStat; opp: GameStat }[]>([]);
  engineList = computed(() => this.list().filter((g) => g.length >= 15).slice(0, ENGINE_GAMES));
  fraction = computed(() => {
    const e = this.engine();
    return e ? (e.game - 1 + e.part) / e.games : 0;
  });
  eta = computed(() => etaLabel(this.startedAt, this.fraction()));

  phases = computed(() => {
    const list = this.analysed();
    if (!list.length) return null;
    const avg = (key: Phase, who: 'him' | 'opp') => {
      const moves = list.reduce((a, s) => a + s[who].phases[key].moves, 0);
      return { moves, acc: moves ? list.reduce((a, s) => a + s[who].phases[key].acc * s[who].phases[key].moves, 0) / moves : 0 };
    };
    const rows = (['opening', 'middlegame', 'endgame'] as Phase[]).map((key) => {
      const him = avg(key, 'him');
      const opp = avg(key, 'opp');
      return { key, label: PHASE_LABELS[key], acc: him.acc, moves: him.moves, opp: opp.acc, oppMoves: opp.moves, weak: false };
    });
    // Point faible : là où il est le plus en dessous de ses adversaires (l'ouverture est toujours la phase la plus précise).
    const worst = rows.filter((r) => r.moves >= 20 && r.oppMoves >= 20).sort((a, b) => a.acc - a.opp - (b.acc - b.opp))[0];
    if (worst && list.length >= 5 && worst.acc - worst.opp <= -3) worst.weak = true;
    return { n: list.length, rows };
  });

  async runEngine(): Promise<void> {
    this.stopEngine();
    this.prefetch.cancel();
    const ctrl = (this.ctrl = new AbortController());
    const list = this.engineList();
    const release = await keepAwake();
    this.startedAt = Date.now();
    const done: { him: GameStat; opp: GameStat }[] = [];
    try {
      for (const [i, g] of list.entries()) {
        if (ctrl.signal.aborted) return;
        this.engine.set({ game: i + 1, games: list.length, part: 0 });
        try {
          const r = await this.reviews.analyze(g.game.pgn, ENGINE_DEPTH, (d, t) => {
            if (!ctrl.signal.aborted) this.engine.set({ game: i + 1, games: list.length, part: t ? d / t : 0 });
          }, ctrl.signal, g.game.url);
          const stat = (p: { username: string }) => statOf(g.game, r, p.username.toLowerCase(), ENGINE_DEPTH, g.family);
          const [white, black] = [stat(g.game.white), stat(g.game.black)];
          if (white && black) done.push(g.color === 'w' ? { him: white, opp: black } : { him: black, opp: white });
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
          console.warn('Partie ignorée', g.game.url, e);
        }
      }
    } finally {
      release();
      if (this.ctrl === ctrl) {
        this.engine.set(null);
        this.analysed.set(done);
      }
    }
  }

  stopEngine(): void {
    this.ctrl?.abort();
    this.ctrl = undefined;
    this.engine.set(null);
  }

  date(t: number): string {
    return new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  ngOnDestroy(): void {
    this.run++;
    this.stopEngine();
  }
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
