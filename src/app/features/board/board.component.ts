import { AfterViewInit, Component, ElementRef, OnDestroy, computed, effect, input, output, viewChild } from '@angular/core';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import { MOVE_LABELS, MoveClass } from '../../core/models';

const SYMBOLS: Record<MoveClass, string> = {
  brilliant: '!!', great: '!', best: '★', excellent: '✓', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??',
};

@Component({
  selector: 'app-board',
  standalone: true,
  template: `
    <div #host class="board"></div>
    @if (badgePos(); as b) {
      <div class="slot" [style.left.%]="b.left" [style.top.%]="b.top">
        <span class="badge" [class]="b.cls" role="img" [attr.aria-label]="b.label">{{ b.symbol }}</span>
      </div>
    }
  `,
  styles: [`
    :host { display: block; width: 100%; aspect-ratio: 1; position: relative; container-type: inline-size; }
    .board { width: 100%; height: 100%; }
    .slot { position: absolute; width: 12.5%; height: 12.5%; pointer-events: none; z-index: 10; }
    .badge {
      position: absolute; right: -12%; top: -12%; width: 52%; height: 52%; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      background: var(--c, #888); color: #fff; font: 700 3.4cqw/1 system-ui, sans-serif;
      border: 1.5px solid rgba(255, 255, 255, .92); animation: pop 160ms ease-out;
    }
    @keyframes pop { from { transform: scale(.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .badge { animation: none; } }
    .brilliant { --c: var(--brilliant, #2ec4b6); } .great { --c: var(--great, #5b9bd5); }
    .best { --c: var(--best, #7fb069); } .excellent { --c: var(--excellent, #a9c97e); color: #1c2a10; }
    .good { --c: var(--good, #8fa3b8); } .inaccuracy { --c: var(--inaccuracy, #f2c14e); color: #2b2100; }
    .mistake { --c: var(--mistake, #e8893a); } .blunder { --c: var(--blunder, #d1453b); }
  `],
})
export class BoardComponent implements AfterViewInit, OnDestroy {
  fen = input.required<string>();
  orientation = input<'white' | 'black'>('white');
  lastMove = input<[string, string] | null>(null);
  /** Quand vrai, les coups légaux (`dests`) peuvent être joués à la souris / au doigt. */
  interactive = input(false);
  dests = input<Map<string, string[]>>(new Map());
  /** Flèche du meilleur coup du moteur (origine, destination). */
  arrow = input<[string, string] | null>(null);
  /** Pastille d'évaluation affichée sur la case d'arrivée du dernier coup. */
  badge = input<{ square: string; cls: MoveClass } | null>(null);
  /** Émis quand l'utilisateur joue un coup sur l'échiquier. */
  moved = output<{ from: string; to: string }>();

  private host = viewChild.required<ElementRef<HTMLElement>>('host');
  private cg?: Api;

  badgePos = computed(() => {
    const b = this.badge();
    if (!b) return null;
    const file = 'abcdefgh'.indexOf(b.square[0]);
    const rank = parseInt(b.square[1], 10);
    const white = this.orientation() === 'white';
    return {
      left: (white ? file : 7 - file) * 12.5,
      top: (white ? 8 - rank : rank - 1) * 12.5,
      cls: b.cls,
      symbol: SYMBOLS[b.cls],
      label: MOVE_LABELS[b.cls],
    };
  });

  constructor() {
    effect(() => {
      // Les signaux doivent être lus AVANT le `?.` : sinon, tant que le plateau n'est pas
      // créé, l'effet ne suit aucun signal et ne se relance jamais.
      const config = this.config();
      this.cg?.set(config);
    });
  }

  private config(): Config {
    const interactive = this.interactive();
    const turn = this.fen().split(' ')[1] === 'w' ? 'white' : 'black';
    const last = this.lastMove();
    const arrow = this.arrow();
    return {
      fen: this.fen(),
      orientation: this.orientation(),
      turnColor: turn,
      lastMove: (last ?? undefined) as [Key, Key] | undefined,
      drawable: { autoShapes: arrow ? [{ orig: arrow[0] as Key, dest: arrow[1] as Key, brush: 'green' }] : [] },
      premovable: { enabled: false },
      movable: {
        free: false,
        color: interactive ? turn : undefined,
        dests: interactive ? (this.dests() as Map<Key, Key[]>) : new Map(),
        showDests: true,
      },
    };
  }

  ngAfterViewInit(): void {
    const config = this.config();
    this.cg = Chessground(this.host().nativeElement, {
      ...config,
      coordinates: true,
      animation: { enabled: true, duration: 200 },
      draggable: { enabled: true, showGhost: true },
      movable: { ...config.movable, events: { after: (from, to) => this.moved.emit({ from, to }) } },
    });
  }

  ngOnDestroy(): void {
    this.cg?.destroy();
  }
}
