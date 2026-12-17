import { AfterViewInit, Component, ElementRef, OnDestroy, computed, effect, input, output, signal, viewChild, NO_ERRORS_SCHEMA } from '@angular/core';
import { Chess } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import { MOVE_LABELS, MoveClass } from '../../core/models';

const SYMBOLS: Record<MoveClass, string> = {
  brilliant: '!!', great: '!', best: '★', excellent: '✓', good: '✓', book: '📖', inaccuracy: '?!', mistake: '?', blunder: '??',
};

@Component({
  selector: 'app-board',
  standalone: true,
  // <piece> : élément de chessground, réutilisé pour dessiner les pièces du choix de promotion.
  schemas: [NO_ERRORS_SCHEMA],
  template: `
    <div #host class="board"></div>
    @if (badgePos(); as b) {
      <div class="slot" [style.left.%]="b.left" [style.top.%]="b.top">
        <span class="badge" [class]="b.cls" role="img" [attr.aria-label]="b.label">{{ b.symbol }}</span>
      </div>
    }
    @if (promo(); as p) {
      <div class="promo-veil" (click)="cancelPromo()"></div>
      <div class="promo cg-wrap" [style.left.%]="p.left" [class.down]="p.down" role="dialog" aria-label="Choisir la pièce de promotion">
        @for (r of promoRoles; track r.role) {
          <button class="promo-pc" [attr.aria-label]="r.label" (click)="pickPromo(r.role)">
            <piece [class]="p.color + ' ' + r.name"></piece>
          </button>
        }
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
    .promo-veil { position: absolute; inset: 0; background: rgba(10, 14, 20, .55); z-index: 20; }
    .promo { position: absolute; top: 0; width: 12.5%; z-index: 21; display: grid; gap: 2px; }
    .promo.down { top: auto; bottom: 0; flex-direction: column-reverse; display: flex; }
    .promo-pc { aspect-ratio: 1; padding: 0; border-radius: 50%; background: #e9edf2; border: 2px solid var(--accent, #e9c46a);
                position: relative; min-height: 0; }
    .promo-pc:hover { background: #fff; }
    .promo-pc piece { position: absolute; inset: 6%; width: 88%; height: 88%; background-size: cover; }
    .brilliant { --c: var(--brilliant, #2ec4b6); } .great { --c: var(--great, #5b9bd5); }
    .best { --c: var(--best, #7fb069); } .excellent { --c: var(--excellent, #a9c97e); color: #1c2a10; }
    .good { --c: var(--good, #8fa3b8); } .book { --c: var(--book, #a88b6a); } .inaccuracy { --c: var(--inaccuracy, #f2c14e); color: #2b2100; }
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
  /** Flèche rouge : menace de l'adversaire. */
  threat = input<[string, string] | null>(null);
  /** Pastille d'évaluation affichée sur la case d'arrivée du dernier coup. */
  badge = input<{ square: string; cls: MoveClass } | null>(null);
  /** Émis quand l'utilisateur joue un coup sur l'échiquier. */
  moved = output<{ from: string; to: string; promotion?: string }>();

  /** Promotion en attente : le joueur choisit la pièce. */
  promo = signal<{ from: string; to: string; color: 'white' | 'black'; left: number; down: boolean } | null>(null);
  readonly promoRoles = [
    { role: 'q', name: 'queen', label: 'Dame' }, { role: 'n', name: 'knight', label: 'Cavalier' },
    { role: 'r', name: 'rook', label: 'Tour' }, { role: 'b', name: 'bishop', label: 'Fou' },
  ];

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
    const threat = this.threat();
    const shapes = [
      ...(arrow ? [{ orig: arrow[0] as Key, dest: arrow[1] as Key, brush: 'green' }] : []),
      ...(threat ? [{ orig: threat[0] as Key, dest: threat[1] as Key, brush: 'red' }] : []),
    ];
    return {
      fen: this.fen(),
      orientation: this.orientation(),
      turnColor: turn,
      lastMove: (last ?? undefined) as [Key, Key] | undefined,
      drawable: { autoShapes: shapes },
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
      animation: { enabled: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches, duration: 200 },
      draggable: { enabled: true, showGhost: true },
      movable: { ...config.movable, events: { after: (from, to) => this.afterMove(from, to) } },
    });
    // chessground mémorise la position de l'échiquier et ne la recalcule qu'au défilement ou au redimensionnement :
    // si un élément au-dessus apparaît (nom de l'ouverture, bandeau…), un toucher viserait la mauvaise case.
    // On l'oublie juste avant chaque appui (phase de capture, avant le gestionnaire de chessground).
    const el = this.host().nativeElement;
    const forget = () => this.cg?.state.dom.bounds.clear();
    el.addEventListener('mousedown', forget, { capture: true, passive: true });
    el.addEventListener('touchstart', forget, { capture: true, passive: true });
  }

  private afterMove(from: string, to: string): void {
    let piece;
    try {
      piece = new Chess(this.fen()).get(from as never);
    } catch {
      piece = undefined;
    }
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      const file = 'abcdefgh'.indexOf(to[0]);
      const white = this.orientation() === 'white';
      const color = piece.color === 'w' ? 'white' : 'black';
      // La colonne de choix part de la case de promotion, vers le centre du plateau.
      this.promo.set({ from, to, color, left: (white ? file : 7 - file) * 12.5, down: (to[1] === '8') !== white });
      return;
    }
    this.moved.emit({ from, to });
  }

  pickPromo(role: string): void {
    const p = this.promo();
    this.promo.set(null);
    if (p) this.moved.emit({ from: p.from, to: p.to, promotion: role });
  }

  cancelPromo(): void {
    this.promo.set(null);
    this.cg?.set(this.config()); // remet la position d'avant le coup
  }

  ngOnDestroy(): void {
    this.cg?.destroy();
  }
}
