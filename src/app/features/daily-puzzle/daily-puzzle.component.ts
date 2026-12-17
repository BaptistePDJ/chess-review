import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { Chess } from 'chess.js';
import { firstValueFrom } from 'rxjs';
import { MoveClass } from '../../core/models';
import { SoundService } from '../../core/sound.service';
import { StreakService } from '../../core/streak.service';
import { BoardComponent } from '../board/board.component';

interface PuzzleApi {
  title: string;
  url: string;
  fen: string;
  pgn: string;
}

interface Step {
  from: string;
  to: string;
  promotion?: string;
  san: string;
}

/** Problème du jour de chess.com (API publique), joué sur l'échiquier de l'appli. */
@Component({
  selector: 'app-daily-puzzle',
  standalone: true,
  imports: [BoardComponent],
  template: `
    @if (puzzle(); as p) {
      <div class="card">
        <div class="head">
          <h3>Problème du jour</h3>
          <a [href]="p.url" target="_blank" rel="noopener">chess.com</a>
        </div>
        <p class="title">{{ p.title }}</p>
        @if (open()) {
          <div class="board">
            <app-board [fen]="fen()" [orientation]="orientation()" [lastMove]="lastMove()" [interactive]="state() === 'play'"
                       [dests]="dests()" [badge]="badge()" (moved)="onMove($event)" />
          </div>
          <p class="status" [class.ok]="state() === 'solved'" [class.ko]="state() === 'wrong'">{{ message() }}</p>
          <div class="actions">
            @if (state() === 'wrong') { <button class="primary" (click)="retry()">Réessayer</button> }
            @if (state() !== 'solved' && state() !== 'shown') { <button (click)="showSolution()">Voir la solution</button> }
            @if (state() === 'solved' || state() === 'shown') { <span class="sol">{{ solutionText() }}</span> }
          </div>
        } @else {
          <button class="primary" (click)="start()">Résoudre ({{ sideLabel() }} jouent)</button>
        }
      </div>
    }
  `,
  styles: [`
    .card { background: var(--panel); border-radius: 8px; padding: 1rem; display: grid; gap: .6rem; max-width: 640px; }
    .head { display: flex; justify-content: space-between; align-items: baseline; }
    h3 { margin: 0; font-family: var(--serif); font-weight: 600; }
    a { color: var(--muted); font-size: .8rem; }
    .title { margin: 0; color: var(--muted); font-size: .9rem; }
    .board { max-width: 420px; width: 100%; }
    .status { margin: 0; font-weight: 600; } .ok { color: var(--best); } .ko { color: var(--blunder); }
    .actions { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; justify-self: start; }
    .sol { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .85rem; }
  `],
})
export class DailyPuzzleComponent implements OnDestroy {
  private http = inject(HttpClient);
  private sound = inject(SoundService);
  streakService = inject(StreakService);

  puzzle = signal<PuzzleApi | null>(null);
  open = signal(false);
  state = signal<'play' | 'wrong' | 'solved' | 'shown'>('play');
  private steps: Step[] = [];
  private startFen = '';
  step = signal(0);
  fen = signal('');
  lastMove = signal<[string, string] | null>(null);
  badge = signal<{ square: string; cls: MoveClass } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  // startFen et steps sont fixés juste avant puzzle.set() : lire puzzle() garde ces valeurs dérivées à jour.
  orientation = computed<'white' | 'black'>(() => (this.puzzle() && this.startFen.split(' ')[1] === 'b' ? 'black' : 'white'));
  sideLabel = computed(() => (this.puzzle() && this.startFen.split(' ')[1] === 'b' ? 'les Noirs' : 'les Blancs'));
  dests = computed(() => {
    const d = new Map<string, string[]>();
    const f = this.fen();
    if (!f) return d;
    for (const m of new Chess(f).moves({ verbose: true })) d.set(m.from, [...(d.get(m.from) ?? []), m.to]);
    return d;
  });
  message = computed(() => {
    switch (this.state()) {
      case 'solved': return 'Bravo, problème résolu !';
      case 'wrong': return "Ce n'est pas le coup attendu.";
      case 'shown': return 'Solution';
      default: return this.step() === 0 ? 'Trouve le meilleur coup.' : 'Bien ! Continue.';
    }
  });
  solutionText = computed(() => (this.puzzle() ? this.steps.map((s) => s.san).join(' ') : ''));

  constructor() {
    effect(() => {
      const st = this.state();
      if (st === 'solved') untracked(() => {
        this.sound.feedback(true);
        this.streakService.solved(`daily:${this.puzzle()?.url ?? ''}`);
      });
      else if (st === 'wrong') untracked(() => this.sound.feedback(false));
    });
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const p = await firstValueFrom(this.http.get<PuzzleApi>('https://api.chess.com/pub/puzzle'));
      const g = new Chess();
      g.loadPgn(p.pgn.replace(/\r/g, ''));
      const history = g.history({ verbose: true });
      if (!history.length) return;
      this.startFen = history[0].before;
      this.steps = history.map((m) => ({ from: m.from, to: m.to, promotion: m.promotion, san: m.san }));
      this.fen.set(this.startFen);
      this.puzzle.set(p);
    } catch {
      /* pas de réseau ou format inattendu : la carte reste cachée */
    }
  }

  start(): void {
    this.open.set(true);
    this.retry();
  }

  /** Reprend depuis la dernière position correcte. */
  retry(): void {
    const g = new Chess(this.startFen);
    let last: [string, string] | null = null;
    for (const s of this.steps.slice(0, this.step())) {
      g.move(s);
      last = [s.from, s.to];
    }
    this.fen.set(g.fen());
    this.lastMove.set(last);
    this.badge.set(null);
    this.state.set('play');
  }

  onMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): void {
    const k = this.step();
    const expected = this.steps[k];
    const g = new Chess(this.fen());
    let mv;
    try {
      mv = g.move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return;
    }
    this.fen.set(mv.after);
    this.lastMove.set([mv.from, mv.to]);
    this.sound.move(mv.san);
    // Un mat est toujours accepté, même s'il diffère de la solution.
    const ok = (expected && mv.from === expected.from && mv.to === expected.to && (mv.promotion ?? '') === (expected.promotion ?? '')) || g.isCheckmate();
    if (!ok) {
      this.badge.set({ square: mv.to, cls: 'mistake' });
      this.state.set('wrong');
      return;
    }
    this.badge.set({ square: mv.to, cls: 'best' });
    if (g.isCheckmate() || k + 1 >= this.steps.length) {
      this.step.set(this.steps.length);
      this.state.set('solved');
      return;
    }
    // Réponse de l'adversaire (coup suivant de la solution).
    this.step.set(k + 1);
    this.timer = setTimeout(() => {
      const reply = this.steps[k + 1];
      const h = new Chess(this.fen());
      try {
        const r = h.move(reply);
        this.fen.set(r.after);
        this.lastMove.set([r.from, r.to]);
        this.badge.set(null);
        this.sound.move(r.san);
        this.step.set(k + 2);
        if (k + 2 >= this.steps.length) this.state.set('solved');
      } catch {
        this.state.set('solved');
      }
    }, 500);
  }

  showSolution(): void {
    clearTimeout(this.timer);
    const g = new Chess(this.startFen);
    this.state.set('shown');
    let i = 0;
    this.fen.set(this.startFen);
    const play = () => {
      const s = this.steps[i++];
      if (!s) return;
      const m = g.move(s);
      this.fen.set(m.after);
      this.lastMove.set([m.from, m.to]);
      this.badge.set(null);
      this.timer = setTimeout(play, 800);
    };
    this.timer = setTimeout(play, 400);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
