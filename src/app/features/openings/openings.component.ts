import { Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Chess } from 'chess.js';
import { ideasOf } from '../../core/opening-ideas';
import { BookNode, Family, OpeningBookService } from '../../core/opening-book.service';
import { ChessComGame, MoveClass } from '../../core/models';
import { OpeningLeak, Repertoire, groupLeaks, leakOf, repertoireOf } from '../../core/opening-leaks';
import { StatsService } from '../../core/stats.service';
import { ReviewService } from '../../core/review.service';
import { BoardComponent } from '../board/board.component';
import { OpeningPlanComponent } from './opening-plan.component';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

type View = 'browse' | 'study' | 'drill';
type Side = 'w' | 'b';
type DrillPhase = 'setup' | 'play' | 'done';
type DrillStatus = 'user' | 'opp' | 'miss' | 'line';

interface Replay { fens: string[]; sans: string[]; moves: { from: string; to: string }[] }

function replay(ucis: string[]): Replay {
  const g = new Chess();
  const out: Replay = { fens: [g.fen()], sans: [], moves: [] };
  for (const u of ucis) {
    try {
      const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      out.fens.push(g.fen());
      out.sans.push(m.san);
      out.moves.push({ from: m.from, to: m.to });
    } catch {
      break;
    }
  }
  return out;
}

function sanOf(fen: string, uci: string): string {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
}

function mainFrom(node: BookNode): string[] {
  const out: string[] = [];
  for (let n = node; n.children.length; ) {
    n = n.children[0];
    out.push(n.uci);
  }
  return out;
}

@Component({
  selector: 'app-openings',
  standalone: true,
  imports: [BoardComponent, OpeningPlanComponent],
  template: `
    @if (!book.ready()) {
      @if (book.failed()) {
        <p class="error">Impossible de charger le livre d'ouvertures (assets/openings.json).</p>
      } @else {
        <p class="muted">Chargement du livre d'ouvertures…</p>
      }
    } @else if (view() === 'browse') {
      <div class="card intro">
        <h2>Travaille tes ouvertures</h2>
        <p>
          Choisis une famille d'ouvertures et le camp que tu joues. Tu peux <strong>étudier</strong> les lignes (noms, idées
          des coups, réponses possibles de l'adversaire), puis <strong>t'entraîner</strong> : l'adversaire joue des coups de
          théorie, à toi de retrouver les bons.
        </p>
        <input
          class="search" placeholder="Rechercher (ex. Sicilian, Ruy Lopez, B90)…" aria-label="Rechercher une ouverture"
          [value]="query()" (input)="query.set($any($event.target).value)" />
      </div>

      @if (!query() && mine().length) {
        <div class="card mine">
          <h3>Tes ouvertures</h3>
          <p class="muted" style="margin:0;font-size:.85rem">D'après tes parties analysées : touche-en une pour t'entraîner.</p>
          <div class="mine-list">
            @for (m of mine(); track m.key) {
              <button class="mine-item" (click)="setColor(m.family, m.color); openDrill(m.family)">
                {{ m.family.name }} <small>{{ m.color === 'w' ? 'Blancs' : 'Noirs' }} · {{ m.n }} p. · {{ m.score }} %</small>
              </button>
            }
          </div>
        </div>
      }

      @if (!query() && repertoire(); as rep) {
        <div class="card rep">
          <h3>Ton répertoire</h3>
          <p class="muted" style="margin:0;font-size:.85rem">D'après tes parties chargées : nombre de parties et score.</p>
          @if (rep.white.length) {
            <div class="rep-row"><span class="k">Avec les Blancs</span>
              <span class="moves">@for (l of rep.white; track l.move) { <span class="mv"><b>1. {{ l.move }}</b> {{ l.n }} p. · {{ l.score }}&nbsp;%</span> }</span>
            </div>
          }
          @for (b of rep.black; track b.vs) {
            <div class="rep-row"><span class="k">Contre 1. {{ b.vs }}</span>
              <span class="moves">@for (l of b.replies; track l.move) { <span class="mv"><b>1… {{ l.move }}</b> {{ l.n }} p. · {{ l.score }}&nbsp;%</span> }</span>
            </div>
          }
        </div>
      }

      @if (!query() && leaks().length) {
        <div class="card leaks">
          <h3>Tes sorties de théorie fréquentes</h3>
          <p class="muted" style="margin:0;font-size:.85rem">D'après tes parties chargées : là où tu quittes le livre le plus souvent.</p>
          @for (l of leaks(); track l.family + l.path.join() + l.played) {
            <button class="leak" (click)="openLeak(l)">
              <span><b>{{ l.family }}</b> · {{ l.color === 'w' ? 'Blancs' : 'Noirs' }}, coup {{ l.moveNo }}</span>
              <span>Tu joues <b class="played">{{ l.played }}</b> ({{ l.n }} fois, {{ l.score }}&nbsp;% des points) · la théorie : <b class="main">{{ l.main }}</b></span>
            </button>
          }
        </div>
      }

      <div class="list">
        @for (f of filtered(); track f.name) {
          <div class="fam">
            <div class="fam-head">
              <strong>{{ f.name }}</strong>
              <small>{{ f.count }} lignes · {{ f.eco }}</small>
            </div>
            <div class="fam-actions">
              <div class="seg" role="group" [attr.aria-label]="'Camp pour ' + f.name">
                <button [class.on]="colorOf(f) === 'w'" (click)="setColor(f, 'w')">Blancs</button>
                <button [class.on]="colorOf(f) === 'b'" (click)="setColor(f, 'b')">Noirs</button>
              </div>
              <button (click)="openStudy(f)">Étudier</button>
              <button class="primary" (click)="openDrill(f)">S'entraîner</button>
            </div>
          </div>
        } @empty {
          <p class="muted">Aucune ouverture ne correspond à cette recherche.</p>
        }
        @if (!query() && book.families().length > filtered().length) {
          <p class="muted">Les {{ filtered().length }} familles les plus riches sont affichées : utilise la recherche pour les autres.</p>
        }
      </div>
      <p class="muted src">Données : base lichess-org/chess-openings (domaine public, CC0).</p>
    } @else if (view() === 'study' && family()) {
      <div class="bar">
        <button (click)="view.set('browse')">← Ouvertures</button>
        <strong class="title">{{ family()!.name }} · {{ color() === 'w' ? 'Blancs' : 'Noirs' }}</strong>
        <button class="primary" (click)="openDrill(family()!)">S'entraîner sur cette ouverture</button>
      </div>
      <div class="layout">
        <section class="left">
          <app-board [fen]="studyFen()" [orientation]="color() === 'w' ? 'white' : 'black'" [lastMove]="studyLast()" />
          <div class="controls">
            <button (click)="go(0)" aria-label="Début">⏮</button>
            <button (click)="go(idx() - 1)" aria-label="Précédent">◀</button>
            <button (click)="go(idx() + 1)" aria-label="Suivant">▶</button>
            <button (click)="go(999)" aria-label="Fin">⏭</button>
          </div>
        </section>

        <section class="right">
          <div class="card ideas">
            <h3>{{ studyName().name }}</h3>
            @if (studyName().eco) { <p class="muted">Code ECO {{ studyName().eco }}</p> }
            @if (ideas().length) {
              <ul>
                @for (i of ideas(); track $index) { <li>{{ i }}</li> }
              </ul>
            } @else if (idx() === 0) {
              <p class="muted">Avance coup par coup pour découvrir la ligne et les idées de chaque coup.</p>
            }
          </div>

          <div class="card">
            <label class="muted">Ligne étudiée
              <select (change)="pickLine($any($event.target).value)">
                <option value="">Ligne principale</option>
                @for (l of lineChoices(); track l.entry.name + l.entry.ucis.length; let i = $index) {
                  <option [value]="i">{{ l.entry.name }}</option>
                }
              </select>
            </label>
            <div class="tokens">
              @for (t of tokens(); track t.ply) {
                <button class="tok" [class.on]="t.ply === idx()" (click)="go(t.ply)">{{ t.label }}</button>
              }
            </div>
          </div>

          <app-opening-plan [family]="family()!.name" [color]="color()" [open]="true" />

          <div class="card">
            <h3>Continuations dans le livre</h3>
            @for (c of continuations(); track c.node.uci) {
              <button class="next" (click)="follow(c.node)">
                <strong>{{ c.san }}</strong>
                <span>{{ c.node.label || '—' }}</span>
                <small>{{ c.node.weight }} lignes</small>
              </button>
            } @empty {
              <p class="muted">Fin de la théorie répertoriée pour cette ligne.</p>
            }
          </div>
        </section>
      </div>
    } @else if (view() === 'drill' && family()) {
      <div class="bar">
        <button (click)="leaveDrill()">← Ouvertures</button>
        <strong class="title">{{ family()!.name }} · {{ color() === 'w' ? 'Blancs' : 'Noirs' }}</strong>
        @if (dPhase() === 'play') { <span class="muted count">Ligne {{ lineNo() + 1 }} / {{ sessionSize() }}</span> }
      </div>

      @if (dPhase() === 'setup') {
        <div class="card intro">
          <h3>Entraînement</h3>
          <p>
            L'adversaire joue des coups de théorie ; à toi de jouer ceux du répertoire de {{ family()!.name }} avec les
            {{ color() === 'w' ? 'blancs' : 'noirs' }}. Les positions où tu te trompes reviennent plus souvent.
          </p>
          <div class="seg" role="group" aria-label="Nombre de lignes">
            @for (n of sizes; track n) {
              <button [class.on]="sessionSize() === n" (click)="sessionSize.set(n)">{{ n }} lignes</button>
            }
          </div>
          @if (weakCount() > 0) { <p class="muted">{{ weakCount() }} position(s) à revoir en priorité.</p> }
          <div class="actions"><button class="primary" (click)="startDrill()">Commencer</button></div>
        </div>
      } @else if (dPhase() === 'play') {
        <div class="layout">
          <section class="left">
            <app-board
              [fen]="dFen()" [orientation]="color() === 'w' ? 'white' : 'black'" [lastMove]="dLast()"
              [interactive]="dInteractive()" [dests]="dDests()" [badge]="dBadge()" (moved)="onDrillMove($event)" />
          </section>
          <section class="right">
            <div class="card drill">
              <!-- Titre puis consigne ou boutons : toujours à la même place. Les textes de longueur variable viennent après. -->
              @switch (dStatus()) {
                @case ('user') { <h3>À toi de jouer</h3> }
                @case ('opp') { <h3 class="wait">L'adversaire joue…</h3> }
                @case ('miss') { <h3 class="ko">Pas dans le répertoire</h3> }
                @case ('line') { <h3 class="ok">Ligne terminée !</h3> }
              }
              <div class="actions slot">
                @if (dStatus() === 'miss') {
                  <button class="primary" (click)="retry()">Réessayer</button>
                  <button (click)="showMove()">Montrer le coup</button>
                } @else if (dStatus() === 'line') {
                  <button class="primary" (click)="nextLine()">{{ lineNo() + 1 >= sessionSize() ? 'Terminer' : 'Ligne suivante →' }}</button>
                } @else if (dStatus() === 'user') {
                  <p>Joue le prochain coup de la théorie.</p>
                }
              </div>
              <p class="muted">{{ dName() || family()!.name }}</p>
              @for (l of dFeedback(); track $index) { <p>{{ l }}</p> }
            </div>
          </section>
        </div>
      } @else {
        <div class="card intro">
          <h3>Séance terminée</h3>
          <p class="score">{{ perfect() }} / {{ results().length }} <small>lignes sans erreur</small></p>
          @if (weak().length) {
            <p class="sub">À revoir</p>
            <ul>
              @for (w of weak(); track $index) {
                <li>Après <em>{{ w.after }}</em> : attendu {{ w.expected }} (tu as joué {{ w.played }})</li>
              }
            </ul>
          }
          <div class="actions">
            <button class="primary" (click)="startDrill()">Refaire une séance</button>
            <button (click)="openStudy(family()!)">Étudier la ligne</button>
          </div>
        </div>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: 1rem; display: grid; gap: .7rem; align-content: start; }
    .intro { max-width: 680px; }
    h2, h3 { margin: 0; font-family: var(--serif); font-weight: 600; }
    p, ul { margin: 0; } ul { padding-left: 1.2rem; display: grid; gap: .3rem; }
    .muted { color: var(--muted); font-size: .9rem; } .src { margin-top: .8rem; font-size: .8rem; }
    .error, .ko { color: var(--blunder); } .ok { color: var(--best); }
    .sub { font-weight: 600; }
    .search { background: var(--ink); border: 1px solid var(--line); border-radius: 12px; padding: .55rem .7rem; width: 100%; max-width: 28rem; }
    .list { display: grid; gap: .5rem; margin-top: 1rem; }
    .fam { display: flex; justify-content: space-between; gap: .8rem; flex-wrap: wrap; align-items: center;
           background: var(--panel); border-radius: 14px; padding: .7rem .9rem; }
    .fam-head { display: grid; } small { color: var(--muted); }
    .fam-actions { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
    .seg { display: flex; gap: 0; }
    .seg button { border-radius: 0; }
    .seg button:first-child { border-radius: 12px 0 0 12px; }
    .seg button:last-child { border-radius: 0 12px 12px 0; border-left: 0; }
    @media (max-width: 600px) {
      .fam-actions { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr); width: 100%; }
      .fam { min-width: 0; }
      .fam-actions > button { padding-inline: .4rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .mine { display: grid; gap: .5rem; margin-top: .8rem; }
    .mine h3 { margin: 0; font-size: .95rem; }
    .mine-list { display: flex; gap: .4rem; flex-wrap: wrap; }
    .mine-item { display: inline-flex; gap: .4rem; align-items: center; font-size: .85rem; }
    .leaks { display: grid; gap: .4rem; }
    .rep { display: grid; gap: .45rem; }
    .rep-row { display: grid; gap: .2rem; font-size: .85rem; }
    .rep-row .k { color: var(--muted); font-size: .78rem; }
    .moves { display: flex; flex-wrap: wrap; gap: .3rem; }
    .mv { background: var(--panel-2); border-radius: 12px; padding: .15rem .45rem; white-space: nowrap; }
    .leak { display: grid; gap: .15rem; text-align: left; font-size: .85rem; justify-items: start; }
    .leak .played { color: var(--loss-ink); } .leak .main { color: var(--win-ink); }
    .mine-item small { color: var(--muted); }
    .seg button.on { background: var(--pop); border-color: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); font-weight: 600; }
    .bar { display: flex; gap: .8rem; align-items: center; flex-wrap: wrap; margin-bottom: 1rem; }
    .title { flex: 1; font-family: var(--serif); font-size: 1.1rem; }
    .layout { display: grid; grid-template-columns: minmax(0, 520px) minmax(280px, 1fr); gap: 1.5rem; align-items: start; }
    @media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
    .left, .right { display: grid; gap: .8rem; align-content: start; }
    .controls { display: grid; grid-template-columns: repeat(4, 1fr); gap: .4rem; }
    .tokens { display: flex; flex-wrap: wrap; gap: .15rem; }
    .tok { background: transparent; box-shadow: none; border: 0; padding: .2rem .4rem; border-radius: 4px; }
    .tok.on { background: var(--panel-2); outline: 1px solid var(--accent); }
    select { background: var(--ink); border: 1px solid var(--line); border-radius: 12px; padding: .4rem .5rem; width: 100%; margin-top: .3rem; }
    .next { display: grid; grid-template-columns: 4rem 1fr auto; gap: .6rem; align-items: center; text-align: left; margin-top: .3rem; }
    .actions { display: flex; gap: .5rem; flex-wrap: wrap; }
    .wait { color: var(--muted); }
    .count { white-space: nowrap; min-width: 4.8rem; text-align: right; }
    .slot { min-height: 2.6rem; align-items: center; }
    /* Une colonne : hauteur réservée sous l'échiquier, pour que la page ne bouge pas quand le texte change à chaque coup. */
    @media (max-width: 860px) { .title { font-size: 1rem; } .ideas { min-height: 12rem; } .drill { min-height: 15rem; } }
    .score { font-family: var(--serif); font-size: 2.2rem; } .score small { font-size: .9rem; color: var(--muted); font-family: var(--sans); }
  `],
})
export class OpeningsComponent implements OnDestroy {
  readonly book = inject(OpeningBookService);
  private reviews = inject(ReviewService);
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly sizes = [5, 10, 20];

  view = signal<View>('browse');
  query = signal('');
  family = signal<Family | null>(null);
  private colors = signal<Record<string, Side>>({});
  color = signal<Side>('w');

  private stats = inject(StatsService);

  /** Familles jouées dans les parties analysées du pseudo chargé (à défaut, du dernier analysé), les plus jouées d'abord. */
  mine = computed(() => {
    const all = this.stats.all();
    const user = this.username() || all[all.length - 1]?.user;
    if (!user) return [];
    const fams = new Map(this.book.families().map((f) => [f.name, f]));
    const groups = new Map<string, { family: Family; color: Side; n: number; pts: number }>();
    for (const s of all) {
      const family = s.user === user ? fams.get(s.opening) : undefined;
      if (!family) continue;
      const key = `${s.color}|${family.name}`;
      const g = groups.get(key) ?? { family, color: s.color, n: 0, pts: 0 };
      g.n++;
      g.pts += s.outcome === 'win' ? 1 : s.outcome === 'draw' ? 0.5 : 0;
      groups.set(key, g);
    }
    return [...groups.entries()]
      .map(([key, g]) => ({ key, family: g.family, color: g.color, n: g.n, score: Math.round((g.pts / g.n) * 100) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 6);
  });

  filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.book.families();
    if (!q) return all.slice(0, 40);
    return all.filter((f) => f.name.toLowerCase().includes(q) || f.eco.toLowerCase().includes(q)).slice(0, 60);
  });

  // ---------- étude ----------
  path = signal<string[]>([]);
  idx = signal(0);
  line = computed(() => replay(this.path()));
  studyFen = computed(() => this.line().fens[this.idx()] ?? START_FEN);
  studyLast = computed<[string, string] | null>(() => {
    const m = this.line().moves[this.idx() - 1];
    return m ? [m.from, m.to] : null;
  });
  private studyNodes = computed(() => {
    const f = this.family();
    if (!f) return [] as BookNode[];
    const out = [this.book.tree(f.name)];
    for (let i = 1; i <= this.path().length; i++) {
      const n = this.book.nodeAt(f.name, this.path().slice(0, i));
      if (!n) break;
      out.push(n);
    }
    return out;
  });
  studyNode = computed(() => this.studyNodes()[this.idx()] ?? null);
  studyName = computed(() => {
    const nodes = this.studyNodes().slice(0, this.idx() + 1);
    for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].name) return { name: nodes[i].name!, eco: nodes[i].eco ?? '' };
    return { name: this.family()?.name ?? '', eco: '' };
  });
  ideas = computed(() => (this.idx() > 0 ? ideasOf(this.line().fens[this.idx() - 1], this.path()[this.idx() - 1]) : []));
  tokens = computed(() =>
    this.line().sans.map((san, i) => ({ ply: i + 1, label: i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san })),
  );
  continuations = computed(() => {
    const node = this.studyNode();
    const fen = this.studyFen();
    return node ? node.children.map((c) => ({ node: c, san: sanOf(fen, c.uci) })) : [];
  });
  lineChoices = computed(() => {
    const f = this.family();
    return f ? this.book.mainLines(f.name) : [];
  });

  // ---------- entraînement ----------
  sessionSize = signal(5);
  dPhase = signal<DrillPhase>('setup');
  dStatus = signal<DrillStatus>('user');
  lineNo = signal(0);
  dNode = signal<BookNode | null>(null);
  dFen = signal(START_FEN);
  dLast = signal<[string, string] | null>(null);
  dName = signal('');
  dFeedback = signal<string[]>([]);
  dBadge = signal<{ square: string; cls: MoveClass } | null>(null);
  results = signal<{ name: string; misses: number }[]>([]);
  weak = signal<{ after: string; expected: string; played: string }[]>([]);
  private lineMisses = 0;
  private missedHere = false;
  private missToken = 0;
  private timer?: ReturnType<typeof setTimeout>;

  dInteractive = computed(() => this.dPhase() === 'play' && this.dStatus() === 'user');
  dDests = computed(() => {
    const dests = new Map<string, string[]>();
    for (const m of new Chess(this.dFen()).moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    return dests;
  });
  perfect = computed(() => this.results().filter((r) => r.misses === 0).length);
  weakCount = computed(() => {
    const f = this.family();
    return f ? Object.keys(this.book.stats(this.statsKey(f))).length : 0;
  });

  /** Demande venue d'un bilan : étudier une famille d'ouvertures avec une couleur. */
  request = input<{ family: string; color: Side; n: number } | null>(null);
  games = input<ChessComGame[]>([]);
  username = input('');

  /** Premiers coups réellement joués (Blancs) et réponses (Noirs), sur les parties chargées. */
  repertoire = computed<Repertoire | null>(() => {
    if (!this.username()) return null;
    const rep = repertoireOf(this.games(), this.username());
    return rep.white.length || rep.black.length ? rep : null;
  });

  /** Écarts répétés par rapport au livre, calculés sur les parties chargées (sans analyse), par petits lots. */
  leaks = signal<OpeningLeak[]>([]);
  private leakRun = 0;
  private scanLeaks(games: ChessComGame[], user: string): void {
    const run = ++this.leakRun;
    const hits: ReturnType<typeof leakOf>[] = [];
    let i = 0;
    const step = () => {
      if (run !== this.leakRun) return;
      const end = Math.min(games.length, i + 15); // ≈ 15 parties par tranche : pas de saccade
      for (; i < end; i++) hits.push(leakOf(games[i], user, this.book));
      if (i < games.length) setTimeout(step, 0);
      else this.leaks.set(groupLeaks(hits));
    };
    step();
  }

  /** Étudie la ligne principale à partir de la position où le joueur sort de la théorie. */
  openLeak(l: OpeningLeak): void {
    const f = this.book.families().find((x) => x.name === l.family);
    const node = f ? this.book.nodeAt(f.name, [...l.path, l.mainUci]) : null;
    if (!f || !node) return;
    this.setColor(f, l.color);
    this.clearTimer();
    this.family.set(f);
    this.color.set(l.color);
    this.path.set([...l.path, l.mainUci, ...mainFrom(node)]);
    this.idx.set(l.path.length);
    this.view.set('study');
  }

  constructor() {
    void this.book.load();
    effect(() => {
      const games = this.games();
      const user = this.username();
      const ready = this.book.families().length > 0;
      untracked(() => (ready && user ? this.scanLeaks(games, user) : this.leaks.set([])));
    });
    effect(() => {
      const r = this.request();
      const fams = this.book.families();
      if (!r || !fams.length) return;
      const f = fams.find((x) => x.name === r.family);
      if (!f) return;
      untracked(() => {
        this.setColor(f, r.color);
        this.openStudy(f);
      });
    });
  }

  // ---------- navigation générale ----------
  colorOf(f: Family): Side {
    return this.colors()[f.name] ?? f.suggested;
  }

  setColor(f: Family, c: Side): void {
    this.colors.update((m) => ({ ...m, [f.name]: c }));
  }

  openStudy(f: Family): void {
    this.clearTimer();
    this.family.set(f);
    this.color.set(this.colorOf(f));
    this.path.set(mainFrom(this.book.tree(f.name)));
    this.idx.set(0);
    this.view.set('study');
  }

  openDrill(f: Family): void {
    this.clearTimer();
    this.family.set(f);
    this.color.set(this.colorOf(f));
    this.dPhase.set('setup');
    this.view.set('drill');
  }

  leaveDrill(): void {
    this.clearTimer();
    this.view.set('browse');
  }

  // ---------- étude ----------
  go(i: number): void {
    this.idx.set(Math.max(0, Math.min(this.path().length, i)));
  }

  pickLine(value: string): void {
    const f = this.family();
    if (!f) return;
    if (value === '') {
      this.path.set(mainFrom(this.book.tree(f.name)));
      this.idx.set(0);
    } else {
      const choice = this.lineChoices()[+value];
      if (!choice) return;
      this.path.set([...choice.entry.ucis]);
      this.idx.set(choice.entry.ucis.length);
    }
  }

  /** Suit une continuation du livre, puis prolonge par sa ligne principale. */
  follow(child: BookNode): void {
    const base = this.path().slice(0, this.idx());
    this.path.set([...base, child.uci, ...mainFrom(child)]);
    this.idx.set(base.length + 1);
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (this.view() !== 'study' || this.el.nativeElement.offsetParent === null) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') this.go(this.idx() - 1);
    else if (e.key === 'ArrowRight') this.go(this.idx() + 1);
  }

  // ---------- entraînement ----------
  private statsKey(f: Family): string {
    return `${f.name}|${this.color()}`;
  }

  startDrill(): void {
    this.results.set([]);
    this.weak.set([]);
    this.lineNo.set(0);
    this.dPhase.set('play');
    this.startLine();
  }

  private startLine(): void {
    this.clearTimer();
    const f = this.family()!;
    this.lineMisses = 0;
    this.dFen.set(START_FEN);
    this.dLast.set(null);
    this.dBadge.set(null);
    this.dFeedback.set([]);
    this.dName.set('');
    this.setNode(this.book.tree(f.name));
  }

  private setNode(node: BookNode): void {
    this.dNode.set(node);
    this.missedHere = false;
    if (node.name) this.dName.set(node.name);

    if (!node.children.length) {
      this.dStatus.set('line');
      this.dFeedback.set([`${node.name ?? node.label}${node.eco ? ` (${node.eco})` : ''}`, this.lineMisses ? `${this.lineMisses} erreur(s) sur cette ligne.` : 'Sans faute !']);
      this.results.update((r) => [...r, { name: node.name ?? node.label, misses: this.lineMisses }]);
      return;
    }
    const whiteToMove = node.depth % 2 === 0;
    if (whiteToMove === (this.color() === 'w')) {
      this.dStatus.set('user');
      this.dFeedback.set([]);
    } else {
      this.dStatus.set('opp');
      this.timer = setTimeout(() => this.playOpponent(), 550);
    }
  }

  private weakness(key: string, prefix: string): number {
    let n = 0;
    for (const [path, misses] of Object.entries(this.book.stats(key))) {
      if (path === prefix || path.startsWith(prefix + ' ')) n += misses;
    }
    return n;
  }

  private playOpponent(): void {
    const node = this.dNode();
    const f = this.family();
    if (!node || !f) return;
    const key = this.statsKey(f);
    const weights = node.children.map((c) => c.weight * (1 + 2 * this.weakness(key, c.path)));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    let chosen = node.children[0];
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosen = node.children[i];
        break;
      }
    }
    this.apply(node, chosen);
  }

  private apply(from: BookNode, child: BookNode): void {
    const g = new Chess(this.dFen());
    const m = g.move({ from: child.uci.slice(0, 2), to: child.uci.slice(2, 4), promotion: child.uci[4] });
    this.dFen.set(g.fen());
    this.dLast.set([m.from, m.to]);
    this.setNode(child);
  }

  onDrillMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): void {
    const node = this.dNode();
    const f = this.family();
    if (!node || !f || this.dStatus() !== 'user') return;
    const fenBefore = this.dFen();
    let mv;
    try {
      mv = new Chess(fenBefore).move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? '');
    const child = node.children.find((c) => c.uci === uci);

    if (child) {
      if (!this.missedHere) this.book.recordHit(this.statsKey(f), node.path);
      this.dBadge.set({ square: mv.to, cls: 'best' });
      this.apply(node, child);
      return;
    }

    // Hors répertoire
    this.lineMisses++;
    this.missToken++;
    if (!this.missedHere) {
      this.book.recordMiss(this.statsKey(f), node.path);
      const expected = node.children.slice(0, 4).map((c) => sanOf(fenBefore, c.uci)).join(', ');
      this.weak.update((w) => [...w, { after: this.describePath(node), expected, played: mv.san }]);
    }
    this.missedHere = true;
    this.dFen.set(mv.after);
    this.dLast.set([mv.from, mv.to]);
    this.dBadge.set({ square: mv.to, cls: 'mistake' });
    this.dStatus.set('miss');
    this.dFeedback.set([
      `${mv.san} ne fait pas partie du répertoire.`,
      `Coups de théorie : ${node.children.slice(0, 5).map((c) => `${sanOf(fenBefore, c.uci)} (${c.label || '—'})`).join(' · ')}`,
    ]);
    void this.checkPlayable(fenBefore, mv.after, uci, mv.color, this.missToken);
  }

  /** Nuance : un coup hors livre peut rester tout à fait correct selon le moteur. */
  private async checkPlayable(before: string, after: string, uci: string, color: Side, token: number): Promise<void> {
    try {
      const [b, a] = await Promise.all([
        this.reviews.evaluate(before, 10, undefined, 1),
        this.reviews.evaluate(after, 10, undefined, 1),
      ]);
      if (this.missToken !== token || this.dStatus() !== 'miss') return;
      const { cls } = this.reviews.judge(b, a, color, uci, before);
      if (['brilliant', 'great', 'best', 'excellent', 'good'].includes(cls)) {
        this.dFeedback.update((l) => [...l, 'Le moteur juge pourtant ce coup correct : il sort simplement du répertoire étudié.']);
      }
    } catch {
      /* moteur indisponible : on ignore la nuance */
    }
  }

  private describePath(node: BookNode): string {
    const sans = replay(node.path ? node.path.split(' ') : []).sans;
    if (!sans.length) return 'le début de la partie';
    const last = sans.length;
    return `${Math.ceil(last / 2)}${last % 2 ? '.' : '...'} ${sans[last - 1]}`;
  }

  retry(): void {
    const node = this.dNode();
    if (!node) return;
    this.missToken++;
    const g = replay(node.path ? node.path.split(' ') : []);
    this.dFen.set(g.fens[g.fens.length - 1]);
    const last = g.moves[g.moves.length - 1];
    this.dLast.set(last ? [last.from, last.to] : null);
    this.dBadge.set(null);
    this.dFeedback.set([]);
    this.dStatus.set('user');
  }

  showMove(): void {
    const node = this.dNode();
    if (!node?.children.length) return;
    this.missToken++;
    const g = replay(node.path ? node.path.split(' ') : []);
    this.dFen.set(g.fens[g.fens.length - 1]);
    this.dBadge.set(null);
    this.apply(node, node.children[0]);
  }

  nextLine(): void {
    if (this.lineNo() + 1 >= this.sessionSize()) {
      this.dPhase.set('done');
      return;
    }
    this.lineNo.update((n) => n + 1);
    this.startLine();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }
}
