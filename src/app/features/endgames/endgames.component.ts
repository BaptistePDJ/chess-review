import { Component, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { Chess } from 'chess.js';
import { EndgameGoal, EndgamePosition, findEndgames, goalFor, verdict } from '../../core/endgames';
import { ChessComGame } from '../../core/models';
import { ReviewService } from '../../core/review.service';
import { SoundService } from '../../core/sound.service';
import { StreakService } from '../../core/streak.service';
import { BoardComponent } from '../board/board.component';

/** Demi-coups joués par toi avant le verdict (si ni mat ni nulle avant). */
const MAX_MOVES = 25;
const DEPTH = 14;
const OUTCOME = { win: 'gagnée', draw: 'nulle', loss: 'perdue' } as const;

type State = 'thinking' | 'play' | 'done';

/** Entraînement aux finales : les positions de finale de tes parties, rejouées contre Stockfish. */
@Component({
  selector: 'app-endgames',
  standalone: true,
  imports: [BoardComponent],
  template: `
    @if (list().length) {
      <div class="card">
        @if (current(); as c) {
          <div class="head">
            <h3>Finale contre {{ c.opponent }}</h3>
            <button (click)="back()">← Finales</button>
          </div>
          <p class="goal">
            @if (goal(); as g) {
              <b>{{ g === 'win' ? 'Objectif : gagne cette finale.' : 'Objectif : tiens au moins la nulle.' }}</b>
            } @else { Évaluation de la position… }
            <small class="muted">{{ c.material }} · partie {{ outcomeLabel(c) }}</small>
          </p>
          <div class="board">
            <app-board [fen]="fen()" [orientation]="c.color === 'w' ? 'white' : 'black'" [lastMove]="lastMove()"
                       [interactive]="state() === 'play'" [dests]="dests()" [arrow]="hint()" (moved)="onMove($event)" />
          </div>
          <p class="status" role="status" [class.ok]="success() === true" [class.ko]="success() === false">{{ message() }}</p>
          <div class="actions">
            @if (state() === 'play') { <button (click)="showHint()" [disabled]="hinting()">💡 Indice</button> }
            <button (click)="restart()">Recommencer</button>
            @if (state() === 'done') { <button class="primary" (click)="next()">Finale suivante</button> }
          </div>
        } @else {
          <h3>Finales de tes parties</h3>
          <p class="muted">Rejoue les finales que tu as eues contre Stockfish à pleine force : gagne celles qui étaient
            gagnantes, tiens la nulle dans les autres ({{ maxMoves }} coups maximum).</p>
          <ul>
            @for (e of list(); track e.id) {
              <li><button class="pos" (click)="start(e)">
                <span><b>{{ e.material }}</b><small class="muted">contre {{ e.opponent }} · {{ dateLabel(e.date) }} · partie {{ outcomeLabel(e) }}</small></span>
                @if (results()[e.id] !== undefined) { <span class="res" [class.ok]="results()[e.id]">{{ results()[e.id] ? '✓' : '✗' }}</span> }
              </button></li>
            }
          </ul>
        }
      </div>
    }
  `,
  styles: [`
    .card { background: var(--panel); border-radius: 8px; padding: 1rem; display: grid; gap: .6rem; max-width: 640px; margin-top: 1rem; }
    .head { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
    h3 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .goal { margin: 0; display: grid; gap: .15rem; }
    .board { max-width: 420px; width: 100%; }
    .status { margin: 0; font-weight: 600; min-height: 1.4em; } .ok { color: var(--best); } .ko { color: var(--blunder); }
    .actions { display: flex; gap: .5rem; flex-wrap: wrap; }
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .4rem; }
    .pos { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: .5rem; text-align: left; }
    .pos span { display: grid; gap: .1rem; } .pos small { font-size: .8rem; }
    .res { font-weight: 700; color: var(--blunder); } .res.ok { color: var(--best); }
    .muted { color: var(--muted); }
  `],
})
export class EndgamesComponent implements OnDestroy {
  games = input<ChessComGame[]>([]);
  username = input('');
  private reviews = inject(ReviewService);
  private sound = inject(SoundService);
  private streak = inject(StreakService);
  readonly maxMoves = MAX_MOVES;

  list = computed(() => (this.username() ? findEndgames(this.games(), this.username()) : []));
  current = signal<EndgamePosition | null>(null);
  fen = signal('');
  lastMove = signal<[string, string] | null>(null);
  goal = signal<EndgameGoal | null>(null);
  state = signal<State>('thinking');
  success = signal<boolean | null>(null);
  message = signal('');
  hint = signal<[string, string] | null>(null);
  hinting = signal(false);
  results = signal<Record<string, boolean>>(this.loadResults());
  private moves = 0;
  private ctrl?: AbortController;

  dests = computed(() => {
    const d = new Map<string, string[]>();
    const f = this.fen();
    if (!f) return d;
    for (const m of new Chess(f).moves({ verbose: true })) d.set(m.from, [...(d.get(m.from) ?? []), m.to]);
    return d;
  });

  outcomeLabel(e: EndgamePosition): string {
    return OUTCOME[e.outcome];
  }

  dateLabel(ms: number): string {
    return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }

  async start(e: EndgamePosition): Promise<void> {
    this.ctrl?.abort();
    const ctrl = (this.ctrl = new AbortController());
    this.current.set(e);
    this.fen.set(e.fen);
    this.lastMove.set(null);
    this.goal.set(null);
    this.success.set(null);
    this.hint.set(null);
    this.moves = 0;
    this.state.set('thinking');
    this.message.set('');
    try {
      const ev = await this.reviews.evaluate(e.fen, DEPTH, ctrl.signal, { multiPv: 1, priority: true });
      if (ctrl.signal.aborted) return;
      this.goal.set(goalFor(this.mine(ev.cp)));
      this.state.set('play');
      this.message.set('À toi de jouer.');
    } catch {
      /* annulé */
    }
  }

  restart(): void {
    const c = this.current();
    if (c) void this.start(c);
  }

  back(): void {
    this.ctrl?.abort();
    this.current.set(null);
  }

  next(): void {
    const l = this.list();
    const i = l.findIndex((e) => e.id === this.current()?.id);
    if (i >= 0 && i + 1 < l.length) void this.start(l[i + 1]);
    else this.back();
  }

  async showHint(): Promise<void> {
    const ctrl = this.ctrl;
    this.hinting.set(true);
    try {
      const ev = await this.reviews.evaluate(this.fen(), DEPTH, ctrl?.signal, { multiPv: 1, priority: true });
      if (ev.bestMove && this.state() === 'play') this.hint.set([ev.bestMove.slice(0, 2), ev.bestMove.slice(2, 4)]);
    } catch {
      /* annulé */
    } finally {
      this.hinting.set(false);
    }
  }

  async onMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): Promise<void> {
    const ctrl = this.ctrl;
    const g = new Chess(this.fen());
    let mv;
    try {
      mv = g.move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return;
    }
    this.hint.set(null);
    this.fen.set(mv.after);
    this.lastMove.set([mv.from, mv.to]);
    this.sound.move(mv.san);
    this.moves++;
    if (this.checkEnd(g)) return;
    this.state.set('thinking');
    this.message.set('Stockfish réfléchit…');
    try {
      const [ev] = await Promise.all([
        this.reviews.evaluate(mv.after, DEPTH, ctrl?.signal, { multiPv: 1, priority: true }),
        new Promise((r) => setTimeout(r, 250)),
      ]);
      if (ctrl?.signal.aborted || this.fen() !== mv.after || !ev.bestMove) return;
      const reply = g.move({ from: ev.bestMove.slice(0, 2), to: ev.bestMove.slice(2, 4), promotion: ev.bestMove[4] });
      this.fen.set(reply.after);
      this.lastMove.set([reply.from, reply.to]);
      this.sound.move(reply.san);
      if (this.checkEnd(g)) return;
      if (this.moves >= MAX_MOVES) {
        const end = await this.reviews.evaluate(reply.after, DEPTH, ctrl?.signal, { multiPv: 1, priority: true });
        this.finish(verdict(this.goal() ?? 'draw', { cp: this.mine(end.cp) }, this.current()!.color), `Après ${MAX_MOVES} coups, `);
        return;
      }
      this.state.set('play');
      this.message.set('À toi de jouer.');
    } catch {
      /* annulé */
    }
  }

  /** Mat ou nulle : fin de l'exercice. */
  private checkEnd(g: Chess): boolean {
    const color = this.current()!.color;
    if (g.isCheckmate()) {
      const mateFor = g.turn() === 'w' ? 'b' : 'w';
      this.finish(verdict(this.goal() ?? 'draw', { mateFor }, color), mateFor === color ? 'Échec et mat ! ' : 'Tu es maté. ');
      return true;
    }
    if (g.isDraw() || g.isStalemate()) {
      this.finish(verdict(this.goal() ?? 'draw', { draw: true }, color), 'Partie nulle. ');
      return true;
    }
    return false;
  }

  private finish(ok: boolean, prefix: string): void {
    const c = this.current()!;
    this.state.set('done');
    this.success.set(ok);
    this.message.set(prefix + (ok ? 'Objectif atteint, bravo !' : this.goal() === 'win' ? "La victoire t'a échappé." : 'La finale est perdue.'));
    this.sound.feedback(ok);
    if (ok) this.streak.solved(c.id);
    const next = { ...this.results(), [c.id]: ok };
    this.results.set(next);
    try {
      localStorage.setItem('chess-review:endgames', JSON.stringify(next));
    } catch {
      /* stockage plein */
    }
  }

  /** Centipions du point de vue du joueur (mat = ±10000). */
  private mine(cp: number): number {
    return this.current()?.color === 'b' ? -cp : cp;
  }

  private loadResults(): Record<string, boolean> {
    try {
      return JSON.parse(localStorage.getItem('chess-review:endgames') ?? '{}');
    } catch {
      return {};
    }
  }

  ngOnDestroy(): void {
    this.ctrl?.abort();
  }
}
