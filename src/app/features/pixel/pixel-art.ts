import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MOVE_LABELS, MoveClass } from '../../core/models';

/**
 * Dessins en pixels du thème Arcade : les badges des types de coups et le cavalier du logo.
 * Chaque dessin est une grille de cases (X = rempli), convertie une fois en chemins SVG.
 * Les mêmes grilles servent à scripts/make-icons.mjs pour les icônes Android et le favicon.
 */

/** Rectangles d'une grille, fusionnés par ligne, en chemin SVG (unité = une case). */
function gridPath(rows: string[], ox = 0, oy = 0, char = 'X'): string {
  let d = '';
  rows.forEach((row, y) => {
    const re = new RegExp(`${char}+`, 'g');
    for (const m of row.matchAll(re)) d += `M${ox + (m.index ?? 0)} ${oy + y}h${m[0].length}v1h-${m[0].length}z`;
  });
  return d;
}

// ——— Badges des coups : 14 cases de large, coins en escalier, ombre d'une case dessous ———
const N = 14;
const BODY = Array.from({ length: N - 1 }, (_, y) => {
  const cut = y === 0 || y === N - 2 ? 2 : y === 1 || y === N - 3 ? 1 : 0;
  return '.'.repeat(cut) + 'X'.repeat(N - 2 * cut) + '.'.repeat(cut);
});
const GLYPHS: Record<MoveClass, string[]> = {
  brilliant: ['XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', '.....', 'XX.XX'],
  great: ['XX', 'XX', 'XX', 'XX', 'XX', '..', 'XX'],
  best: ['...X...', '..XXX..', 'XXXXXXX', '.XXXXX.', '..XXX..', '.XX.XX.', 'XX...XX'],
  excellent: ['...XX...', '...XX...', '..XXX...', 'XXXXXXXX', 'XX.XXXXX', 'XX.XXXX.', 'XX.XXXXX', 'XX..XXX.'],
  good: ['......XX', '.....XX.', 'XX..XX..', '.XXXX...', '..XX....'],
  book: ['.XX.....XX.', 'XXXXX.XXXXX', 'XX..X.X..XX', 'XXXXX.XXXXX', 'XX..X.X..XX', 'XXXXX.XXXXX', '....XXX....'],
  inaccuracy: ['.XXX..XX', 'XX.XX.XX', '...XX.XX', '..XX..XX', '..XX..XX', '........', '..XX..XX'],
  miss: ['XX...XX', 'XXX.XXX', '.XXXXX.', '..XXX..', '.XXXXX.', 'XXX.XXX', 'XX...XX'],
  mistake: ['.XXX.', 'XX.XX', '...XX', '..XX.', '..XX.', '.....', '..XX.'],
  blunder: ['.XXX..XXX.', 'XX.XXXX.XX', '...XX...XX', '..XX...XX.', '..XX...XX.', '..........', '..XX...XX.'],
};
/** Couleur de la face et de l'ombre de chaque badge (identiques en clair et en sombre). */
export const MOVE_COLORS: Record<MoveClass, [string, string]> = {
  brilliant: ['#3dd9c1', '#1f9e8b'],
  great: ['#7fa8ff', '#4b6fd1'],
  best: ['#6ee7a8', '#33a96d'],
  excellent: ['#a8e07a', '#6ea43f'],
  good: ['#a49dd0', '#6f67a3'],
  book: ['#c4a27a', '#8c6c47'],
  inaccuracy: ['#ffd25a', '#c99a1f'],
  miss: ['#ff8fd6', '#b9508f'],
  mistake: ['#ff9a4d', '#c8641e'],
  blunder: ['#ff5a6e', '#b8303f'],
};
const BODY_PATH = gridPath(BODY);
const SHADOW_PATH = gridPath(BODY, 0, 1);
const GLYPH_PATHS = Object.fromEntries(
  (Object.keys(GLYPHS) as MoveClass[]).map((k) => {
    const g = GLYPHS[k];
    return [k, gridPath(g, Math.floor((N - g[0].length) / 2), Math.floor((N - 1 - g.length) / 2))];
  }),
) as Record<MoveClass, string>;

/** Badge pixel d'un type de coup. Décoratif par défaut ; `label` le rend lisible par les lecteurs d'écran. */
@Component({
  selector: 'app-move-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 14 14" shape-rendering="crispEdges" [attr.role]="label() ? 'img' : null"
         [attr.aria-label]="label() ? labelText() : null" [attr.aria-hidden]="label() ? null : 'true'">
      <path [attr.d]="shadow" [attr.fill]="colors()[1]" />
      <path [attr.d]="body" [attr.fill]="colors()[0]" />
      <path [attr.d]="glyph()" fill="#14112a" />
    </svg>
  `,
  styles: [`
    :host { display: inline-block; width: 1.15em; height: 1.15em; flex: none; vertical-align: -.2em; }
    svg { display: block; width: 100%; height: 100%; }
  `],
})
export class MoveIconComponent {
  cls = input.required<MoveClass>();
  label = input(false);
  readonly shadow = SHADOW_PATH;
  readonly body = BODY_PATH;
  colors = computed(() => MOVE_COLORS[this.cls()]);
  glyph = computed(() => GLYPH_PATHS[this.cls()]);
  labelText = computed(() => MOVE_LABELS[this.cls()]);
}

// ——— Cavalier du logo : 10 x 12 cases, couleurs de l'échiquier violet ———
export const KNIGHT = [
  '....XX....',
  '...XXXX...',
  '..XXXXXX..',
  '.XXoXXXXX.',
  'XXXXXXXXX.',
  'XXX.XXXXXX',
  '....XXXXXX',
  '...XXXXXX.',
  '..XXXXXXX.',
  '..XXXXXX..',
  '.XXXXXXXX.',
  'XXXXXXXXXX',
];
export const LOGO_COLORS = { back: '#8f78e0', piece: '#ede7ff', shadow: '#5a3fd6' };
// Grille de 16 cases : 3 de marge à gauche et à droite, 2 en haut, ombre de 0,8 case sous la pièce.
const KNIGHT_PATH = gridPath(KNIGHT, 3, 1.6);
const KNIGHT_SHADOW = gridPath(KNIGHT, 3, 2.4);

/** Logo : cavalier pixel sur fond violet arrondi. */
@Component({
  selector: 'app-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="16" height="16" rx="3.7" [attr.fill]="c.back" shape-rendering="geometricPrecision" />
      <path [attr.d]="shadow" [attr.fill]="c.shadow" />
      <path [attr.d]="piece" [attr.fill]="c.piece" />
    </svg>
  `,
  styles: [`:host { display: inline-block; } svg { display: block; width: 100%; height: 100%; }`],
})
export class LogoComponent {
  readonly c = LOGO_COLORS;
  readonly piece = KNIGHT_PATH;
  readonly shadow = KNIGHT_SHADOW;
}
