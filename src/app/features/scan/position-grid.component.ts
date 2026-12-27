import { Component, NO_ERRORS_SCHEMA, computed, input, output } from '@angular/core';
import { Side } from '../../core/models';

const NAMES: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const LABELS: Record<string, string> = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' };
const FEMININE = ['r', 'q'];

/** Classe chessground d'une pièce (« white knight ») à partir de sa lettre FEN. */
export const pieceClass = (p: string): string => `${p === p.toUpperCase() ? 'white' : 'black'} ${NAMES[p.toLowerCase()]}`;
/** Nom français d'une pièce : « tour blanche ». */
export function pieceLabel(p: string): string {
  const t = p.toLowerCase();
  const white = p !== t;
  return `${LABELS[t]} ${FEMININE.includes(t) ? (white ? 'blanche' : 'noire') : (white ? 'blanc' : 'noir')}`;
}

/** Échiquier libre (aucune règle appliquée) : aperçu d'une position enregistrée ou correction d'un scan. */
@Component({
  selector: 'app-position-grid',
  standalone: true,
  schemas: [NO_ERRORS_SCHEMA], // <piece> : élément de chessground, pour réutiliser ses dessins
  template: `
    <div class="grid cg-wrap" [class.mini]="!editable()">
      @for (c of cells(); track c.i) {
        @if (editable()) {
          <button class="sq" [class.dark]="c.dark" [class.sel]="selected() === c.i" [class.doubt]="doubts().has(c.i)"
                  [attr.aria-label]="c.label" [attr.aria-pressed]="selected() === c.i" (click)="tap.emit(c.i)">
            @if (c.piece && !hidePieces()) { <piece [class]="c.piece"></piece> }
            @if (c.rank) { <i class="rank">{{ c.rank }}</i> }
            @if (c.file) { <i class="file">{{ c.file }}</i> }
          </button>
        } @else {
          <span class="sq" [class.dark]="c.dark">@if (c.piece) { <piece [class]="c.piece"></piece> }</span>
        }
      }
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; aspect-ratio: 1; container-type: inline-size; }
    .grid { display: grid; grid-template: repeat(8, 1fr) / repeat(8, 1fr); width: 100%; height: 100%; }
    .sq { position: relative; min-width: 0; min-height: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: var(--sq-light); color: var(--sq-dark); }
    .sq.dark { background: var(--sq-dark); color: var(--sq-light); }
    button.sq:active:not(:disabled) { transform: none; box-shadow: none; }
    .sq piece { position: absolute; inset: 0; width: 100%; height: 100%; background-size: cover; pointer-events: none; }
    .sq.doubt::after { content: ''; position: absolute; inset: 0; border: 3px solid #ff7a1a; box-shadow: inset 0 0 0 1px #14112a; pointer-events: none; }
    .sq.sel { background: var(--gold); }
    .sq.sel::after { content: ''; position: absolute; inset: 0; border: 3px solid var(--pop); }
    .sq:focus-visible { z-index: 1; outline-offset: -3px; }
    i { position: absolute; font: 600 clamp(8px, 2.3cqw, 12px)/1 var(--sans); pointer-events: none; }
    .rank { top: 3px; left: 3px; } .file { right: 3px; bottom: 2px; }
    .mini { pointer-events: none; }
  `],
})
export class PositionGridComponent {
  /** 64 cases vues du côté des Blancs (a8 → h1). */
  grid = input.required<string[]>();
  bottom = input<Side>('w');
  editable = input(false);
  hidePieces = input(false);
  selected = input<number | null>(null);
  /** Cases lues sans certitude. */
  doubts = input<ReadonlySet<number>>(new Set());
  /** Case touchée (index a8 → h1). */
  tap = output<number>();

  cells = computed(() => {
    const flip = this.bottom() === 'b';
    return Array.from({ length: 64 }, (_, k) => {
      const i = flip ? 63 - k : k;
      const file = 'abcdefgh'[i % 8];
      const rank = 8 - (i >> 3);
      const p = this.grid()[i];
      return {
        i, dark: ((i >> 3) + i) % 2 === 1, piece: p ? pieceClass(p) : '',
        rank: k % 8 === 0 ? rank : 0, file: k >= 56 ? file : '',
        label: `${file}${rank}, ${p ? pieceLabel(p) : 'vide'}${this.doubts().has(i) ? ', à vérifier' : ''}`,
      };
    });
  });
}
