import { Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { keepAwake } from '../../core/wake-lock';
import { PrefetchService } from '../../core/prefetch.service';
import { ChessComService } from '../../core/chesscom.service';
import { isDue, reschedule } from '../../core/srs';
import { SoundService } from '../../core/sound.service';
import { StreakService } from '../../core/streak.service';
import { Chess, Square } from 'chess.js';
import { evalText, explainAttempt, explainBest, pieceName } from '../../core/explain';
import { ChessComGame, MOVE_LABELS, MoveClass, PositionEval, TrainingProblem } from '../../core/models';
import { ProblemMove, explainPlayed, problemMoves, winDrop, withArticle } from '../../core/problem-moves';
import { ReviewService } from '../../core/review.service';
import { PROBLEM_TYPES, ProblemType, ScanProgress, TRAINING_PRESETS, TrainingPreset, TrainingService, matchesType } from '../../core/training.service';
import { PracticeStart } from '../../core/practice';
import { BoardComponent } from '../board/board.component';
import { DailyPuzzleComponent } from '../daily-puzzle/daily-puzzle.component';
import { EndgamesComponent } from '../endgames/endgames.component';
import { MoveIconComponent } from '../pixel/pixel-art';
import { etaLabel } from '../../core/eta';
import { NotifyService } from '../../core/notify.service';

type Phase = 'idle' | 'scanning' | 'solving' | 'done';
type Status = 'asking' | 'checking' | 'wrong' | 'right' | 'alt' | 'revealed';
type Outcome = 'first' | 'retry' | 'failed';

const PREFS_KEY = 'chess-review:training:prefs';

function loadPrefs(): { count?: number; preset?: string; type?: string } {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

@Component({
  selector: 'app-training',
  standalone: true,
  imports: [BoardComponent, DailyPuzzleComponent, EndgamesComponent, MoveIconComponent],
  template: `
    @if (phase() === 'idle') {
      <div class="card intro">
        @if (streakService.streak() || streakService.today()) {
          <p class="streak" role="status">
            🔥 <b>{{ streakService.streak() }}</b> jour{{ streakService.streak() > 1 ? 's' : '' }} d'affilée
            · {{ streakService.today() }} exercice{{ streakService.today() > 1 ? 's' : '' }} réussi{{ streakService.today() > 1 ? 's' : '' }} aujourd'hui
          </p>
        }
        <h2>Travaille tes erreurs</h2>
        <p>
          On analyse tes dernières parties, gagnées ou perdues, on repère tes gaffes, tes erreurs et tes coups manqués, puis tu retrouves le meilleur coup
          position par position, comme un problème. Si tu rates, une explication te dit pourquoi.
        </p>
        <div class="seg" role="group" aria-label="Nombre de parties">
          @for (n of counts; track n) {
            <button [class.on]="count() === n" (click)="setCount(n)">{{ n }} parties</button>
          }
        </div>
        <div class="seg" role="group" aria-label="Type de fautes à travailler">
          @for (t of types; track t.id) {
            <button [class.on]="type() === t.id" [attr.aria-pressed]="type() === t.id" (click)="setType(t.id)">{{ t.label }}</button>
          }
        </div>
        <div class="seg" role="group" aria-label="Précision de l'analyse">
          @for (pr of presets; track pr.id) {
            <button [class.on]="presetId() === pr.id" (click)="setPreset(pr.id)">{{ pr.label }}</button>
          }
        </div>
        <button class="primary" (click)="startScan()">Analyser et s'entraîner</button>
        @if (missedOfType().length) {
          <div class="review-box">
            @if (dueMissed().length; as n) {
              <span><strong>{{ n }}</strong> problème{{ n > 1 ? 's' : '' }} raté{{ n > 1 ? 's' : '' }} à revoir
                @if (missedOfType().length > n) { <small class="muted">· {{ missedOfType().length - n }} programmé{{ missedOfType().length - n > 1 ? 's' : '' }} plus tard</small> }</span>
              <button (click)="reviewMissed()">Revoir mes ratés</button>
            } @else {
              <span>Rien à revoir aujourd'hui · {{ missedOfType().length }} problème{{ missedOfType().length > 1 ? 's' : '' }} programmé{{ missedOfType().length > 1 ? 's' : '' }}
                <small class="muted">(prochain {{ nextDue() }})</small></span>
            }
          </div>
        }
        @if (faults(); as f) {
          <div class="faults">
            <h3>Tes fautes typiques <small class="muted">(sur {{ f.total }} {{ typeNoun(f.total) }} · touche une ligne pour t'y entraîner)</small></h3>
            @for (k of f.kinds; track k.kind) {
              <button class="fault" (click)="trainFaults(k.problems)" [attr.aria-label]="k.label + ', ' + k.pct + ' %, entraînement sur ces positions'">
                <span>{{ k.label }}</span><span class="fbar"><i [style.width.%]="k.pct"></i></span><b>{{ k.pct }}&nbsp;%</b>
              </button>
            }
          </div>
        }
        <p class="muted">
          « Rapide » suffit pour s'entraîner et se fait en quelques minutes ; les niveaux supérieurs fiabilisent le meilleur
          coup au prix d'une analyse plus longue. Les parties déjà analysées sont gardées en cache : la fois suivante est
          quasi instantanée.
        </p>
        @if (error()) { <p class="error">{{ error() }}</p> }
      </div>
      <app-daily-puzzle />
      <app-endgames [games]="games()" [username]="username()" />
    } @else if (phase() === 'scanning') {
      <div class="card">
        @if (progress(); as p) {
          <p>Analyse de tes parties : partie {{ p.game }} / {{ p.games }} · position {{ p.done }} / {{ p.total }}</p>
        } @else {
          <p>Récupération des parties sur {{ site() }}…</p>
        }
        <progress [value]="scanPercent()" max="100"></progress>
        @if (scanEta(); as eta) { <p class="muted eta">{{ eta }}</p> }
        <p class="muted">{{ problems().length }} problème(s) trouvé(s) jusqu'ici.</p>
        <div class="actions">
          <button class="primary" (click)="stopAndStart()" [disabled]="!problems().length">Arrêter et commencer</button>
          <button (click)="cancelScan()">Annuler</button>
        </div>
      </div>
    } @else if (phase() === 'solving' && current()) {
      <div class="layout">
        <section class="left">
          <div class="muted">Problème {{ index() + 1 }} / {{ problems().length }}</div>
          <app-board
            [fen]="boardFen()" [orientation]="orientation()" [lastMove]="lastMove()"
            [interactive]="interactive()" [dests]="dests()" [badge]="badge()" (moved)="onMove($event)" />
        </section>

        <section class="right">
          <div class="card solve">
            <p class="ctx">
              Contre <strong>{{ current()!.opponent }}</strong> · coup {{ moveNumber() }} ·
              tu jouais les {{ current()!.color === 'w' ? 'blancs' : 'noirs' }}
            </p>

            @switch (status()) {
              @case ('asking') {
                <h3>À toi de jouer</h3>
              }
              @case ('checking') { <h3 class="muted-t">Un instant…</h3> }
              @case ('right') { <h3 class="ok">Bravo, c'est le meilleur coup !</h3> }
              @case ('alt') { <h3 class="ok">Très bon coup !</h3> }
              @case ('wrong') { <h3 class="ko">Ce n'est pas le meilleur coup</h3> }
              @case ('revealed') { <h3>Solution</h3> }
            }

            <!-- Boutons juste sous le titre : ils restent en place quelle que soit la longueur des explications. -->
            <div class="actions slot">
              @if (status() === 'asking') {
                <button (click)="showHint.set(true)">Indice</button>
                <button (click)="reveal()">Voir la solution</button>
                <button (click)="next()">Passer</button>
              } @else if (status() === 'wrong') {
                <button class="primary" (click)="retry()">Réessayer</button>
                <button (click)="reveal()">Voir la solution</button>
                <button (click)="next()">Passer</button>
              } @else if (resolved()) {
                <button class="primary" (click)="next()">{{ isLast() ? 'Terminer' : 'Suivant →' }}</button>
                @if (lineText()) { <button (click)="playLine()" [disabled]="linePlaying()">▶ Voir la suite</button> }
                <button (click)="playFrom()">🤖 Jouer la position</button>
              } @else {
                <p class="muted">Analyse de ton coup…</p>
              }
            </div>

            <p class="played">
              <app-move-icon [cls]="current()!.cls" />
              <span>Dans la partie : <strong>{{ current()!.playedSan }}</strong>, {{ withArticle(current()!.cls) }}
                <small class="muted">(−{{ drop() }}&nbsp;% de chances de gain)</small></span>
            </p>

            @if (status() === 'asking') {
              <p>Trouve le meilleur coup.</p>
              @if (showHint()) { <p class="hint">{{ hintText() }}</p> }
            }
            @for (l of feedback(); track $index) { <p>{{ l }}</p> }

            @if (solution().length) {
              <p class="sub">{{ status() === 'revealed' ? 'Pourquoi ce coup ?' : 'Pourquoi ?' }}</p>
              <ul>
                @for (l of solution(); track $index) { <li>{{ l }}</li> }
              </ul>
            }

            @if (resolved()) {
              <p class="sub">Pourquoi {{ current()!.playedSan }} était {{ withArticle(current()!.cls) }} ?</p>
              <ul>
                @for (l of playedWhy(); track $index) { <li>{{ l }}</li> }
              </ul>

              <p class="sub">Les coups possibles <small class="muted">(touche un coup pour le voir)</small></p>
              <div class="moves">
                @for (m of moves(); track m.uci) {
                  <button class="mv" [class.on]="shownMove() === m.uci" [attr.aria-pressed]="shownMove() === m.uci" (click)="showMove(m)">
                    <app-move-icon [cls]="m.cls" />
                    <b>{{ m.san }}</b>
                    <span class="what">{{ labels[m.cls] }}@if (m.tags.includes('game')) { <em>ta partie</em> }@if (m.tags.includes('attempt')) { <em>ton essai</em> }</span>
                    <span class="ev">{{ evalOf(m) }}</span>
                  </button>
                }
                @if (searching()) { <p class="muted">Recherche des autres coups…</p> }
              </div>
            }

            @if (resolved() && lineText()) {
              <p class="line"><span class="muted">Suite du moteur :</span> {{ lineText() }}</p>
            }
          </div>
        </section>
      </div>
    } @else if (phase() === 'done') {
      <div class="card intro">
        <h2>Séance terminée</h2>
        <p class="score">{{ summary().first }} / {{ problems().length }} <small>trouvés du premier coup</small></p>
        <ul>
          <li>{{ summary().retry }} trouvé(s) après un nouvel essai</li>
          <li>{{ summary().failed }} à revoir (solution affichée ou passé)</li>
        </ul>
        <div class="actions">
          <button class="primary" (click)="restart()">Refaire la séance</button>
          @if (dueMissed().length) { <button (click)="reviewMissed()">Revoir mes ratés ({{ dueMissed().length }})</button> }
          <button (click)="newScan()">Nouvelle analyse</button>
        </div>
      </div>
    }
  `,
  styles: [`
    .faults { display: grid; gap: .35rem; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: .7rem .8rem; }
    .faults h3 { margin: 0 0 .2rem; font-size: .95rem; } .faults h3 small { font-weight: 400; font-size: .75rem; }
    .fault { width: 100%; text-align: left; background: none; box-shadow: none; border-color: transparent; padding: .25rem .3rem; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 6rem) 2.8rem; gap: .5rem; align-items: center; font-size: .82rem; }
    .fault b { text-align: right; }
    .fbar { height: .55rem; background: var(--panel-2); border-radius: 4px; overflow: hidden; }
    .fbar i { display: block; height: 100%; background: var(--mistake, #e58f2a); border-radius: 4px; }
    .streak { margin: 0 0 .4rem; font-size: .9rem; color: var(--muted); } .streak b { color: var(--accent-ink); font-size: 1.05rem; }
    :host { display: block; }
    app-daily-puzzle { display: block; margin-top: 1rem; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: 1rem; display: grid; gap: .7rem; align-content: start; }
    .intro { max-width: 640px; }
    h2, h3 { margin: 0; font-family: var(--serif); font-weight: 600; }
    p, ul { margin: 0; }
    ul { padding-left: 1.2rem; display: grid; gap: .3rem; }
    .review-box { display: flex; gap: .6rem; align-items: center; justify-content: space-between; flex-wrap: wrap;
                  border: 1px dashed var(--line); border-radius: 14px; padding: .6rem .8rem; }
    .muted, .ctx { color: var(--muted); font-size: .9rem; }
    .line { font-size: .88rem; } .line { font-family: ui-monospace, Menlo, Consolas, monospace; }
    .line .muted { font-family: var(--sans); }
    .ok { color: var(--best); } .ko { color: var(--blunder); }
    .sub { font-weight: 600; margin-top: .3rem; }
    .hint { color: var(--accent-ink); }
    .played { display: flex; gap: .5rem; align-items: center; font-size: .92rem; }
    .moves { display: grid; gap: .3rem; }
    .mv { width: 100%; display: grid; grid-template-columns: auto minmax(3.2rem, auto) minmax(0, 1fr) auto; gap: .6rem; align-items: center;
          text-align: left; background: var(--panel-2); border: 1px solid transparent; box-shadow: none; padding: .4rem .6rem; min-height: 2.75rem; font-size: .9rem; }
    .mv.on { border-color: var(--accent); }
    .mv .what { color: var(--muted); font-size: .82rem; font-weight: 400; }
    .mv em { font-style: normal; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 0 .35rem; margin-left: .35rem; white-space: nowrap; }
    .mv .ev { font-variant-numeric: tabular-nums; }
    .error { color: var(--blunder); }
    .seg { display: flex; gap: .4rem; flex-wrap: wrap; }
    .seg button.on { background: var(--pop); border-color: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); font-weight: 600; }
    .actions { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .3rem; }
    .muted-t { color: var(--muted); }
    .slot { min-height: 2.6rem; align-items: center; margin-top: 0; }
    /* Une colonne : hauteur réservée sous l'échiquier, pour que la page ne bouge pas quand le texte change. */
    @media (max-width: 860px) { .solve { min-height: 15rem; } .slot button { padding-inline: .7rem; } }
    progress { width: 100%; accent-color: var(--accent); }
    .layout { display: grid; grid-template-columns: minmax(0, 560px) minmax(280px, 1fr); gap: 1.5rem; align-items: start; }
    @media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
    .left { display: grid; gap: .5rem; }
    .score { font-family: var(--serif); font-size: 2.2rem; }
    .score small { font-size: .9rem; color: var(--muted); font-family: var(--sans); }
  `],
})
export class TrainingComponent implements OnDestroy {
  username = input.required<string>();
  games = input<ChessComGame[]>([]);
  /** Jouer la position du problème contre Stockfish. */
  practice = output<PracticeStart>();

  private training = inject(TrainingService);
  private reviews = inject(ReviewService);
  private scanCtrl?: AbortController;
  private solveCtrl?: AbortController;

  readonly counts = [10, 15, 20];
  readonly presets = TRAINING_PRESETS;
  presetId = signal<TrainingPreset['id']>(
    TRAINING_PRESETS.find((p) => p.id === loadPrefs().preset)?.id ?? 'fast',
  );
  /** Réglage figé au lancement de la séance. */
  private session: TrainingPreset = TRAINING_PRESETS[0];
  readonly labels = MOVE_LABELS;
  readonly types = PROBLEM_TYPES;
  /** Type de fautes choisi : vaut pour la recherche, les ratés à revoir et les fautes typiques. */
  type = signal<ProblemType>(PROBLEM_TYPES.find((t) => t.id === loadPrefs().type)?.id ?? 'all');

  count = signal([10, 15, 20].includes(loadPrefs().count ?? 0) ? loadPrefs().count! : 10);
  phase = signal<Phase>('idle');
  progress = signal<ScanProgress | null>(null);
  problems = signal<TrainingProblem[]>([]);
  error = signal('');

  index = signal(0);
  status = signal<Status>('asking');
  attempts = signal(0);
  outcomes = signal<Record<number, Outcome>>({});
  boardFen = signal('');
  lastMove = signal<[string, string] | null>(null);
  badge = signal<{ square: string; cls: MoveClass } | null>(null);
  feedback = signal<string[]>([]);
  solution = signal<string[]>([]);
  showHint = signal(false);

  current = computed(() => this.problems()[this.index()] ?? null);
  orientation = computed<'white' | 'black'>(() => (this.current()?.color === 'b' ? 'black' : 'white'));
  interactive = computed(() => this.phase() === 'solving' && this.status() === 'asking');
  resolved = computed(() => ['right', 'alt', 'revealed'].includes(this.status()));
  isLast = computed(() => this.index() >= this.problems().length - 1);
  moveNumber = computed(() => Math.ceil((this.current()?.ply ?? 1) / 2));
  scanPercent = computed(() => {
    const p = this.progress();
    return p ? Math.round(((p.game - 1 + p.done / p.total) / p.games) * 100) : 0;
  });
  private scanStart = 0;
  scanEta = computed(() => etaLabel(this.scanStart, this.scanPercent() / 100));
  summary = computed(() => {
    const vals = Object.values(this.outcomes());
    return {
      first: vals.filter((o) => o === 'first').length,
      retry: vals.filter((o) => o === 'retry').length,
      failed: this.problems().length - vals.filter((o) => o !== 'failed').length,
    };
  });
  hintText = computed(() => {
    const p = this.current();
    const piece = p ? new Chess(p.fen).get(p.bestUci.slice(0, 2) as Square) : null;
    return piece ? `Le coup à trouver est joué par ${pieceName(piece.type)}.` : '';
  });
  dests = computed(() => {
    const dests = new Map<string, string[]>();
    const fen = this.boardFen();
    if (!fen) return dests;
    for (const m of new Chess(fen).moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    return dests;
  });

  private sound = inject(SoundService);
  streakService = inject(StreakService);
  private prefetch = inject(PrefetchService);
  private chesscom = inject(ChessComService);
  site = () => this.chesscom.siteName();
  private notify = inject(NotifyService);

  constructor() {
    // Carillon / vibration selon le verdict.
    effect(() => {
      const st = this.status();
      if (st === 'right' || st === 'alt') untracked(() => {
        this.sound.feedback(true);
        this.streakService.solved(`pb:${this.current()?.id ?? ''}`);
      });
      else if (st === 'wrong') untracked(() => this.sound.feedback(false));
    });
    // Nouveau pseudo : on repart de zéro.
    effect(() => {
      this.username();
      untracked(() => {
        this.reset();
        this.loadMissed();
      });
    });
  }

  setCount(n: number): void {
    this.count.set(n);
    this.savePrefs();
  }

  setPreset(id: TrainingPreset['id']): void {
    this.presetId.set(id);
    this.savePrefs();
  }

  setType(t: ProblemType): void {
    this.type.set(t);
    this.error.set('');
    this.savePrefs();
  }

  typeNoun(n: number): string {
    const s = n > 1 ? 's' : '';
    return { all: `faute${s} repérée${s}`, blunder: `gaffe${s} repérée${s}`, mistake: `erreur${s} repérée${s}`, miss: `coup${s} manqué${s} repéré${s}` }[this.type()];
  }

  private savePrefs(): void {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ count: this.count(), preset: this.presetId(), type: this.type() }));
    } catch {
      /* stockage indisponible */
    }
  }

  private reset(): void {
    this.scanCtrl?.abort();
    this.solveCtrl?.abort();
    this.phase.set('idle');
    this.progress.set(null);
    this.problems.set([]);
    this.error.set('');
    this.index.set(0);
  }

  // ---------- analyse ----------
  async startScan(): Promise<void> {
    this.reset();
    this.prefetch.cancel(); // le moteur se consacre à la recherche d'exercices
    this.session = this.presets.find((p) => p.id === this.presetId()) ?? TRAINING_PRESETS[0];
    this.phase.set('scanning');
    const ctrl = (this.scanCtrl = new AbortController());
    const release = await keepAwake();
    void this.notify.askPermission();
    this.scanStart = Date.now();
    try {
      await this.training.scan(
        this.username(),
        this.count(),
        this.session,
        this.type(),
        (p) => this.progress.set(p),
        (found) => {
          this.problems.update((a) => [...a, ...found]);
          this.refreshTypes(found);
        },
        ctrl.signal,
      );
      if (!this.problems().length) {
        this.error.set(this.type() === 'all'
          ? 'Aucune faute à travailler trouvée dans ces parties.'
          : 'Aucune faute de ce type trouvée dans ces parties. Essaie « Toutes mes fautes » ou davantage de parties.');
        this.phase.set('idle');
        return;
      }
      const n = this.problems().length;
      void this.notify.send('Exercices prêts', `${n} exercice${n > 1 ? 's' : ''} tiré${n > 1 ? 's' : ''} de tes parties t'attend${n > 1 ? 'ent' : ''}.`, { tab: 'training' });
      this.startSolving();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // arrêt volontaire, géré par les boutons
      const status = (e as { status?: number }).status;
      this.error.set(status === 404 ? 'Utilisateur introuvable.' : ((e as Error).message || "L'analyse a échoué."));
      this.phase.set('idle');
    } finally {
      release();
      if (this.scanCtrl === ctrl) this.progress.set(null);
    }
  }

  stopAndStart(): void {
    this.scanCtrl?.abort();
    if (this.problems().length) this.startSolving();
  }

  cancelScan(): void {
    this.scanCtrl?.abort();
    this.problems.set([]);
    this.phase.set('idle');
  }

  // ---------- résolution ----------
  private startSolving(): void {
    this.problems.update((a) => shuffle([...a]));
    this.outcomes.set({});
    this.phase.set('solving');
    this.loadProblem(0);
  }

  // ---------- coups de la position : meilleur, autres bons coups, essais, coup de la partie ----------
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly withArticle = withArticle;
  private attempted = signal<ProblemMove[]>([]);
  /** Recherche MultiPV lancée une fois l'exercice résolu (null : pas encore de réponse). */
  private search = signal<PositionEval | null>(null);
  searching = signal(false);
  shownMove = signal('');
  drop = computed(() => (this.current() ? winDrop(this.current()!).drop : 0));
  playedWhy = computed(() => (this.current() ? explainPlayed(this.current()!) : []));
  moves = computed(() => {
    const p = this.current();
    return p ? problemMoves(p, this.search(), this.attempted(), this.reviews) : [];
  });
  evalOf = (m: ProblemMove): string => evalText({ ...m.eval, bestMove: '' }, this.current()!.color);

  private async findOthers(): Promise<void> {
    const p = this.current();
    const signal = this.solveCtrl?.signal;
    if (!p) return;
    this.searching.set(true);
    try {
      const depth = Math.max(10, Math.min(16, p.evalBefore.depth ?? this.session.deep));
      const found = await this.reviews.evaluate(p.fen, depth, signal, { multiPv: 4, priority: true });
      if (!signal?.aborted) this.search.set(found);
    } catch {
      /* moteur indisponible ou exercice quitté : la liste garde les coups déjà connus */
    } finally {
      if (!signal?.aborted) this.searching.set(false);
    }
  }

  /** Affiche un coup de la liste sur l'échiquier, depuis la position de l'exercice. */
  showMove(m: ProblemMove): void {
    const p = this.current();
    if (!p) return;
    this.stopLine();
    const mv = new Chess(p.fen).move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
    this.boardFen.set(mv.after);
    this.lastMove.set([mv.from, mv.to]);
    this.badge.set({ square: mv.to, cls: m.cls });
    this.shownMove.set(m.uci);
    // Sur téléphone, la liste est loin sous l'échiquier : on le ramène à l'écran.
    const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.host.nativeElement.querySelector('app-board')?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }

  // ---------- suite du moteur ----------
  linePlaying = signal(false);
  private lineTimer?: ReturnType<typeof setInterval>;

  /** Variante principale du moteur depuis la position du problème (meilleur coup puis suite). */
  lineText = computed(() => {
    const p = this.current();
    const pv = p?.evalBefore.pv ?? [];
    if (!p || pv.length < 2) return '';
    const g = new Chess(p.fen);
    const out: string[] = [];
    const startPly = p.ply - 1;
    for (const [k, u] of pv.slice(0, 8).entries()) {
      try {
        const mv = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        const ply = startPly + k + 1;
        out.push(ply % 2 ? `${Math.ceil(ply / 2)}. ${mv.san}` : k === 0 ? `${ply / 2}... ${mv.san}` : mv.san);
      } catch {
        break;
      }
    }
    return out.join(' ');
  });

  /** Rejoue la suite du moteur sur l'échiquier, un coup toutes les 0,9 s. */
  playLine(): void {
    const p = this.current();
    const pv = p?.evalBefore.pv ?? [];
    if (!p || !pv.length) return;
    this.stopLine();
    const g = new Chess(p.fen);
    this.boardFen.set(p.fen);
    this.lastMove.set(p.lastMove);
    this.badge.set(null);
    this.shownMove.set('');
    this.linePlaying.set(true);
    let k = 0;
    this.lineTimer = setInterval(() => {
      const u = pv[k++];
      if (!u || k > 8) return this.stopLine();
      try {
        const mv = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        this.boardFen.set(mv.after);
        this.lastMove.set([mv.from, mv.to]);
      } catch {
        this.stopLine();
      }
    }, 900);
  }

  private stopLine(): void {
    clearInterval(this.lineTimer);
    this.linePlaying.set(false);
  }

  private loadProblem(i: number): void {
    this.stopLine();
    this.solveCtrl?.abort();
    this.solveCtrl = new AbortController();
    this.index.set(i);
    this.attempts.set(0);
    this.attempted.set([]);
    this.search.set(null);
    this.searching.set(false);
    this.resetBoard();
  }

  private resetBoard(): void {
    const p = this.current();
    if (!p) return;
    this.boardFen.set(p.fen);
    this.lastMove.set(p.lastMove);
    this.badge.set(null);
    this.feedback.set([]);
    this.solution.set([]);
    this.showHint.set(false);
    this.shownMove.set('');
    this.status.set('asking');
  }

  retry(): void {
    this.resetBoard();
  }

  async onMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): Promise<void> {
    const p = this.current();
    if (!p || this.status() !== 'asking') return;
    let mv;
    try {
      mv = new Chess(p.fen).move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? '');
    const idx = this.index();
    this.attempts.update((n) => n + 1);
    this.boardFen.set(mv.after);
    this.lastMove.set([mv.from, mv.to]);

    if (uci === p.bestUci) {
      this.resolve('right', { square: mv.to, cls: 'best' }, [], explainBest(p));
      return;
    }

    this.status.set('checking');
    try {
      const after = uci === p.playedUci
        ? p.evalAfterPlayed
        : await this.reviews.evaluate(mv.after, this.session.deep, this.solveCtrl?.signal, 1);
      if (this.index() !== idx) return;
      // Même coup que dans la partie : même verdict (« coup manqué » dépend du coup adverse précédent).
      const replayed = uci === p.playedUci;
      const cls = replayed ? p.cls : this.reviews.judge(p.evalBefore, after, p.color, uci, p.fen).cls;
      this.attempted.update((a) => [...a.filter((x) => x.uci !== uci), { uci, san: mv.san, cls: cls === 'best' ? 'excellent' : cls, eval: after, tags: ['attempt'] }]);
      if (cls === 'best' || cls === 'excellent' || cls === 'great' || cls === 'brilliant') {
        this.resolve(
          'alt', { square: mv.to, cls },
          [`${mv.san} est aussi un très bon coup, mais le moteur préférait ${p.bestSan}.`],
          explainBest(p).slice(1),
        );
      } else {
        this.badge.set({ square: mv.to, cls });
        this.feedback.set([
          ...(replayed ? ["C'est le coup que tu avais joué dans la partie."] : []),
          ...explainAttempt({ fen: p.fen, color: p.color, attemptUci: uci, evalBefore: p.evalBefore, evalAfter: after }),
        ]);
        this.status.set('wrong');
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      this.feedback.set(["Impossible d'analyser ce coup."]);
      this.status.set('wrong');
    }
  }

  private resolve(status: Status, badge: { square: string; cls: MoveClass }, feedback: string[], solution: string[]): void {
    this.badge.set(badge);
    this.feedback.set(feedback);
    this.solution.set(solution);
    this.status.set(status);
    const outcome: Outcome = this.attempts() <= 1 ? 'first' : 'retry';
    this.outcomes.update((o) => ({ ...o, [this.index()]: outcome }));
    this.remember(outcome);
    void this.findOthers();
  }

  // ---------- problèmes ratés (révision espacée simple) ----------
  /** Problèmes ratés ou trouvés après plusieurs essais : ils reviennent jusqu'à être trouvés du premier coup. */
  missed = signal<TrainingProblem[]>([]);

  private missedKey(): string {
    return `chess-review:training:missed:${this.username()}`;
  }

  /** Exercices ajoutés depuis un bilan de partie (même onglet : pas d'événement « storage »). */
  @HostListener('window:chess-review-missed')
  onMissedChanged(): void {
    this.loadMissed();
  }

  private loadMissed(): void {
    try {
      this.missed.set(JSON.parse(localStorage.getItem(this.missedKey()) ?? '[]'));
    } catch {
      this.missed.set([]);
    }
  }

  /** Ratés à revoir maintenant (révision espacée : les autres reviendront plus tard). */
  missedOfType = computed(() => this.missed().filter((p) => matchesType(p, this.type())));
  dueMissed = computed(() => this.missedOfType().filter((p) => isDue(p)));
  /** Répartition des fautes repérées par type (à partir de 5, ou dès la première si un type est choisi), relue après chaque recherche et chaque révision. */
  faults = computed(() => {
    this.missed();
    if (this.phase() !== 'idle' || !this.username()) return null;
    const kinds = this.training.faultProfile(this.username(), this.type());
    const total = kinds.reduce((a, k) => a + k.n, 0);
    return total >= (this.type() === 'all' ? 5 : 1) ? { total, kinds } : null;
  });
  nextDue = computed(() => {
    const next = Math.min(...this.missedOfType().map((p) => p.due ?? 0));
    const days = Math.max(1, Math.round((next - Date.now()) / 86_400_000));
    return days <= 1 ? 'demain' : `dans ${days} jours`;
  });

  /** Ratés analysés avant le type « coup manqué » : ils reprennent le type trouvé par la nouvelle analyse. */
  private refreshTypes(found: TrainingProblem[]): void {
    const fresh = new Map(found.map((p) => [p.id, p.cls]));
    if (!this.missed().some((p) => !p.typed && fresh.has(p.id))) return;
    this.missed.update((a) => a.map((p) => (!p.typed && fresh.has(p.id) ? { ...p, cls: fresh.get(p.id)!, typed: true } : p)));
    this.saveMissed();
  }

  private saveMissed(): void {
    try {
      localStorage.setItem(this.missedKey(), JSON.stringify(this.missed()));
      window.dispatchEvent(new Event('chess-review-missed'));
    } catch {
      /* stockage plein : liste non persistée */
    }
  }

  private remember(outcome: Outcome): void {
    const p = this.current();
    if (!p) return;
    const prev = this.missed().find((x) => x.id === p.id);
    const rest = this.missed().filter((x) => x.id !== p.id);
    // Problème nouveau trouvé du premier coup : rien à revoir. Sinon, replanifié (ou retiré une fois maîtrisé).
    const next = !prev && outcome === 'first' ? null : reschedule(prev ?? p, outcome);
    const list = next ? [...rest, next].slice(-60) : rest;
    this.missed.set(list);
    this.saveMissed();
  }

  /** Séance sur un type de faute (au plus 12 positions, les plus récentes). */
  trainFaults(list: TrainingProblem[]): void {
    if (!list.length) return;
    this.reset();
    this.problems.set([...list].sort((a, b) => b.gameEndTime - a.gameEndTime).slice(0, 12));
    this.startSolving();
  }

  reviewMissed(): void {
    const list = this.dueMissed();
    if (!list.length) return;
    this.reset();
    this.problems.set([...list]);
    this.startSolving();
  }

  reveal(): void {
    const p = this.current();
    if (!p) return;
    try {
      const d = new Chess(p.fen).move({ from: p.bestUci.slice(0, 2), to: p.bestUci.slice(2, 4), promotion: p.bestUci[4] });
      this.boardFen.set(d.after);
      this.lastMove.set([d.from, d.to]);
      this.badge.set({ square: d.to, cls: 'best' });
    } catch {
      /* position inattendue : on affiche seulement l'explication */
    }
    this.solution.set(explainBest(p));
    this.status.set('revealed');
    this.outcomes.update((o) => ({ ...o, [this.index()]: 'failed' }));
    this.remember('failed');
    void this.findOthers();
  }

  next(): void {
    const i = this.index();
    if (!this.outcomes()[i]) {
      this.outcomes.update((o) => ({ ...o, [i]: 'failed' }));
      this.remember('failed');
    }
    if (i + 1 >= this.problems().length) {
      this.solveCtrl?.abort();
      this.phase.set('done');
    } else {
      this.loadProblem(i + 1);
    }
  }

  playFrom(): void {
    const p = this.current();
    if (!p) return;
    this.stopLine();
    this.practice.emit({ fen: p.fen, color: p.color, origin: `Ta partie contre ${p.opponent}, coup ${this.moveNumber()}` });
  }

  restart(): void {
    this.startSolving();
  }

  newScan(): void {
    this.reset();
  }

  ngOnDestroy(): void {
    this.scanCtrl?.abort();
    this.solveCtrl?.abort();
    this.stopLine();
  }
}
