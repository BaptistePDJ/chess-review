import { Component, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { Chess } from 'chess.js';
import { EndgameGoal, goalFor } from '../../core/endgames';
import { ChessComGame, Side } from '../../core/models';
import { OPPONENT_LEVELS, OpponentLevel, OpponentService, levelName, levelOf } from '../../core/opponent.service';
import { PracticeResult, PracticeSave, PracticeStart, goalMet, practiceGame, replay, resultOf, savePractice, takeback } from '../../core/practice';
import { ReviewService } from '../../core/review.service';
import { SoundService } from '../../core/sound.service';
import { StreakService } from '../../core/streak.service';
import { BoardComponent } from '../board/board.component';

/** Profondeur de l'objectif de départ et des indices (toujours à pleine force). */
const DEPTH = 14;
/** Temps de réponse minimal : un coup instantané se suit mal à l'œil. */
const REPLY_MS = 450;

type State = 'setup' | 'play' | 'thinking' | 'failed' | 'done';

/** Jouer une position contre Stockfish : choix du niveau et du camp, partie, puis bilan. */
@Component({
  selector: 'app-practice',
  standalone: true,
  imports: [BoardComponent],
  template: `
    <div class="bar"><button (click)="closed.emit()">← Retour</button><h2>Contre Stockfish</h2></div>
    <div class="layout">
      <div class="board">
        <app-board [fen]="fen()" [orientation]="color() === 'w' ? 'white' : 'black'" [lastMove]="lastMove()"
                   [interactive]="state() === 'play'" [dests]="dests()" [arrow]="hint()" (moved)="onMove($event)" />
      </div>
      <section class="card">
        @if (state() === 'setup') {
          <p class="muted">{{ start().origin }} · trait aux {{ fen().split(' ')[1] === 'w' ? 'Blancs' : 'Noirs' }}</p>
          <div class="choice side" role="group" aria-label="Ton camp">
            <b>Ton camp</b>
            <div class="sides">
              <button [class.on]="color() === 'w'" [attr.aria-pressed]="color() === 'w'" (click)="setColor('w')">♔ Blancs</button>
              <button [class.on]="color() === 'b'" [attr.aria-pressed]="color() === 'b'" (click)="setColor('b')">♚ Noirs</button>
            </div>
          </div>
          <div class="choice" role="group" aria-label="Niveau de Stockfish">
            <b>Niveau de Stockfish</b>
            <div class="levels">
              @for (l of levels; track l.id) {
                <button [class.on]="level().id === l.id" [attr.aria-pressed]="level().id === l.id" (click)="setLevel(l)">
                  {{ l.label }}<small>{{ l.elo ? '≈ ' + l.elo : 'pleine force' }}</small></button>
              }
            </div>
          </div>
          <button class="primary go" (click)="begin()">Jouer</button>
        } @else {
          <p class="status" role="status" [class.ok]="success() === true" [class.ko]="success() === false">{{ status() }}</p>
          <div class="actions">
            <button (click)="undo()" [disabled]="!canUndo()">↶ Reprendre</button>
            @if (state() === 'done') {
              <button (click)="reset()">Rejouer</button>
              <button class="primary" (click)="review()" [disabled]="!moves().length">Voir le bilan</button>
            } @else if (state() === 'failed') {
              <button class="primary" (click)="reply()">Relancer</button>
            } @else {
              <button (click)="showHint()" [disabled]="hinting() || state() !== 'play'">💡 Indice</button>
              @if (resigning()) { <button class="ko" (click)="resign()">Confirmer</button> }
              @else { <button (click)="resigning.set(true)">Abandonner</button> }
            }
          </div>
          <p class="goal">{{ goalText() }}</p>
          <p class="muted">Niveau {{ levelName(level()) }} · {{ start().origin }}@if (hints()) { · {{ hints() }} indice{{ hints() > 1 ? 's' : '' }} }</p>
          @if (moveText()) { <p class="moves">{{ moveText() }}</p> }
        }
      </section>
    </div>
  `,
  styles: [`
    :host { display: grid; gap: .8rem; }
    .bar { display: flex; align-items: center; gap: .8rem; } .bar button { white-space: nowrap; }
    h2 { margin: 0; font-size: 1.35rem; }
    p { margin: 0; }
    .layout { display: grid; grid-template-columns: minmax(0, 560px) minmax(280px, 1fr); gap: 1.2rem; align-items: start; }
    .card { background: var(--panel); border-radius: var(--radius); box-shadow: 0 4px 0 var(--depth); padding: 1rem; display: grid; gap: .8rem; }
    @media (max-width: 860px) { .layout { grid-template-columns: minmax(0, 1fr); gap: .8rem; } }
    .muted { color: var(--muted); font-size: .9rem; }
    .choice { display: grid; gap: .4rem; } .side { grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: .8rem; }
    .sides, .actions { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: .4rem; }
    .actions button { padding-inline: .3rem; font-size: .92rem; }
    .levels { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .35rem; }
    .levels button { display: grid; padding: .35rem 0; font-size: .88rem; justify-items: center; }
    .levels small { font-weight: 400; font-size: .76rem; opacity: .8; }
    button.on { background: var(--pop); border-color: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); }
    /* Toujours visible, même quand les niveaux dépassent de l'écran. */
    .go { min-height: 3.2rem; font-size: 1.05rem; position: sticky; bottom: calc(.8rem + env(safe-area-inset-bottom)); }
    .status { font-weight: 700; min-height: 1.4em; }
    .ok { color: var(--win-ink); } .ko { color: var(--loss-ink); }
    .goal { min-height: 1.4em; }
    .moves { font-size: .92rem; line-height: 1.6; max-height: 8em; overflow: auto; }
  `],
})
export class PracticeComponent implements OnInit, OnDestroy {
  start = input.required<PracticeStart>();
  /** Partie à reprendre (sinon, choix du niveau et du camp). */
  resume = input<PracticeSave | null>(null);
  /** Pseudo du joueur, pour le bilan. */
  player = input('');
  closed = output<void>();
  reviewed = output<ChessComGame>();

  private opponent = inject(OpponentService);
  private reviews = inject(ReviewService);
  private sound = inject(SoundService);
  private streak = inject(StreakService);
  readonly levels = OPPONENT_LEVELS;
  readonly levelName = levelName;

  color = signal<Side>('w');
  level = signal<OpponentLevel>(this.opponent.level());
  state = signal<State>('setup');
  moves = signal<string[]>([]);
  goal = signal<EndgameGoal | null>(null);
  result = signal<PracticeResult | null>(null);
  hint = signal<[string, string] | null>(null);
  hinting = signal(false);
  hints = signal(0);
  resigning = signal(false);
  /** Coups en attente du moteur (réponse, indice) : annulés dès que la position change. */
  private ctrl = new AbortController();
  private goalCtrl = new AbortController();

  /** Partie rejouée à chaque coup : l'historique complet sert aux répétitions. */
  private game = computed(() => replay(this.start().fen, this.moves()));
  fen = computed(() => this.game().fen());
  private history = computed(() => this.game().history({ verbose: true }));
  lastMove = computed<[string, string] | null>(() => {
    const m = this.history().at(-1);
    return m ? [m.from, m.to] : null;
  });
  dests = computed(() => {
    const d = new Map<string, string[]>();
    for (const m of this.game().moves({ verbose: true })) d.set(m.from, [...(d.get(m.from) ?? []), m.to]);
    return d;
  });
  private startTurn = computed(() => this.start().fen.split(' ')[1]);
  /** Après un abandon, c'est déjà à toi de jouer : la partie reprend là où elle s'est arrêtée. */
  private resigned = computed(() => this.state() === 'done' && !resultOf(this.game(), this.color()));
  canUndo = computed(() => this.resigned() || takeback(this.startTurn(), this.moves().length, this.color()) > 0);
  success = computed(() => {
    const r = this.result();
    const g = this.goal();
    if (!r) return null;
    return g ? goalMet(g, r.end, this.color()) : r.end === 'win' ? true : r.end === 'loss' ? false : null;
  });
  status = computed(() => {
    const r = this.result();
    if (r) return `${r.reason} : ${r.end === 'win' ? 'tu as gagné !' : r.end === 'loss' ? 'Stockfish gagne.' : 'partie nulle.'}`;
    if (this.state() === 'failed') return "Stockfish n'a pas répondu.";
    return this.state() === 'thinking' ? 'Stockfish réfléchit…' : 'À toi de jouer.';
  });
  goalText = computed(() => {
    const g = this.goal();
    if (!g) return this.result() ? '' : 'Évaluation de la position…';
    if (this.result()) return this.success() ? 'Objectif atteint, bravo !' : g === 'win' ? "La victoire t'a échappé." : "La nulle t'a échappé.";
    return g === 'win' ? 'Objectif : gagner cette position.' : 'Objectif : tenir au moins la nulle.';
  });
  moveText = computed(() =>
    this.history().map((m, i) => {
      const n = m.before.split(' ')[5];
      return m.color === 'w' ? `${n}. ${m.san}` : i === 0 ? `${n}... ${m.san}` : m.san;
    }).join(' '));

  ngOnInit(): void {
    const s = this.resume();
    if (!s) {
      this.color.set(this.start().color);
      return;
    }
    this.color.set(s.start.color);
    this.level.set(levelOf(s.level));
    this.moves.set(s.moves);
    this.goal.set(s.goal);
    this.hints.set(s.hints);
    this.play();
  }

  ngOnDestroy(): void {
    this.ctrl.abort();
    this.goalCtrl.abort();
  }

  setColor(c: Side): void {
    this.color.set(c);
  }

  setLevel(l: OpponentLevel): void {
    this.level.set(l);
    this.opponent.setLevel(l.id);
  }

  begin(): void {
    this.save();
    this.play();
  }

  /** Retour au choix du niveau, depuis la même position. */
  reset(): void {
    this.cancel();
    this.goalCtrl.abort();
    this.moves.set([]);
    this.result.set(null);
    this.goal.set(null);
    this.hints.set(0);
    this.state.set('setup');
  }

  /** (Re)prend la partie dans la position actuelle. */
  private play(): void {
    this.cancel();
    if (!this.goal()) void this.setGoal();
    const r = resultOf(this.game(), this.color());
    if (r) this.finish(r);
    else if (this.game().turn() === this.color()) this.state.set('play');
    else void this.reply();
  }

  private cancel(): void {
    this.ctrl.abort();
    this.ctrl = new AbortController();
    this.hint.set(null);
    this.resigning.set(false);
  }

  private async setGoal(): Promise<void> {
    this.goalCtrl.abort();
    const { signal: stop } = (this.goalCtrl = new AbortController());
    try {
      const ev = await this.reviews.evaluate(this.start().fen, DEPTH, stop, { multiPv: 1, priority: true });
      if (stop.aborted) return;
      this.goal.set(goalFor(this.color() === 'w' ? ev.cp : -ev.cp));
      if (!this.result()) this.save();
    } catch {
      /* annulé, ou moteur indisponible : partie sans objectif */
    }
  }

  onMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): void {
    if (this.state() !== 'play') return;
    let san;
    try {
      san = new Chess(this.fen()).move({ from, to, promotion: promotion ?? 'q' }).san;
    } catch {
      return;
    }
    this.add(san);
  }

  private add(san: string): void {
    this.moves.update((m) => [...m, san]);
    this.sound.move(san);
    this.save();
    this.play();
  }

  async reply(): Promise<void> {
    const { signal: stop } = this.ctrl;
    this.state.set('thinking');
    try {
      const fen = this.fen();
      const [uci] = await Promise.all([
        this.opponent.move(fen, this.level(), stop),
        new Promise((r) => setTimeout(r, REPLY_MS)),
      ]);
      if (stop.aborted) return;
      this.add(new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    } catch {
      if (!stop.aborted) this.state.set('failed');
    }
  }

  undo(): void {
    if (!this.canUndo()) return;
    if (!this.resigned()) {
      const n = takeback(this.startTurn(), this.moves().length, this.color());
      this.moves.update((m) => m.slice(0, -n));
    }
    this.result.set(null);
    this.save();
    this.play();
  }

  async showHint(): Promise<void> {
    const { signal: stop } = this.ctrl;
    this.hinting.set(true);
    try {
      const ev = await this.reviews.evaluate(this.fen(), DEPTH, stop, { multiPv: 1, priority: true });
      if (stop.aborted || !ev.bestMove) return;
      this.hint.set([ev.bestMove.slice(0, 2), ev.bestMove.slice(2, 4)]);
      this.hints.update((n) => n + 1);
      this.save();
    } catch {
      /* annulé, ou moteur indisponible : pas d'indice */
    } finally {
      this.hinting.set(false);
    }
  }

  resign(): void {
    this.cancel();
    this.finish({ end: 'loss', reason: 'Abandon' });
  }

  private finish(r: PracticeResult): void {
    this.result.set(r);
    this.state.set('done');
    savePractice(null);
    const ok = this.success();
    if (ok !== null) this.sound.feedback(ok);
    if (ok) this.streak.solved(`practice:${this.start().fen}`);
  }

  private snapshot(): PracticeSave {
    return { start: { ...this.start(), color: this.color() }, level: this.level().id, moves: this.moves(), goal: this.goal(), hints: this.hints() };
  }

  private save(): void {
    savePractice(this.snapshot());
  }

  review(): void {
    this.reviewed.emit(practiceGame(this.snapshot(), this.result(), this.player() || 'Toi'));
  }
}
