import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MOVE_LABELS, MoveClass } from '../../core/models';

/**
 * Dessins du thème Arcade : les badges des types de coups (tracés nets) et le cavalier en pixels du logo.
 * Le cavalier est une grille de cases (X = rempli), convertie une fois en chemins SVG.
 * La même grille sert à scripts/make-icons.mjs pour les icônes Android et le favicon.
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

// ——— Badges des coups : tracés nets (repère 20 x 20), en forme de touche Arcade avec son ombre dessous ———
/** Point d'exclamation centré en `x`. */
const bang = (x: number) => `M${x} 4.4v5.4M${x} 14h.01`;
/** Point d'interrogation centré en `x`, de rayon `r`. */
const ask = (x: number, r: number) =>
  `M${x - r} ${3.9 + r}a${r} ${r} 0 1 1 ${1.55 * r} ${0.84 * r}c${-0.33 * r} ${0.22 * r} ${-0.55 * r} .5 ${-0.55 * r} 1.5M${x} 14h.01`;
/** Dessin de chaque badge : tracé au trait (`width` = épaisseur) ou forme pleine (`width` = 0). */
const GLYPHS: Record<MoveClass, { d: string; width: number }> = {
  brilliant: { d: bang(6.9) + bang(13.1), width: 2.8 },
  great: { d: bang(10), width: 3.2 },
  best: { d: 'M10 2.6l2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.4l-4.3 2.3.9-4.8L3.1 7.6l4.8-.6z', width: 0 },
  excellent: {
    d: 'M3.5 8.3h2.9v6.7H3.5zM7.5 8.3l2.7-5.5c1.5 0 2.3 1.1 2 2.5l-.5 2.2h3.5c1.1 0 1.8 1 1.5 2l-1.1 4.2c-.2.8-.9 1.3-1.7 1.3H7.5z',
    width: 0,
  },
  good: { d: 'M5.2 9.7l3.3 3.3 6.3-7.3', width: 2.8 },
  book: { d: 'M10 5.7C8.3 4.5 6.2 4.2 3.9 4.5v8.8c2.3-.3 4.4 0 6.1 1.2 1.7-1.2 3.8-1.5 6.1-1.2V4.5C13.8 4.2 11.7 4.5 10 5.7zv8.8', width: 1.9 },
  inaccuracy: { d: ask(6.7, 2.5) + bang(14.2), width: 2.5 },
  miss: { d: 'M5.9 5.1l8.2 8.2M14.1 5.1l-8.2 8.2', width: 2.9 },
  mistake: { d: ask(10, 2.9), width: 2.9 },
  blunder: { d: ask(5.9, 2.2) + ask(14.1, 2.2), width: 2.3 },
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

/** Badge d'un type de coup. Décoratif par défaut ; `label` le rend lisible par les lecteurs d'écran. */
@Component({
  selector: 'app-move-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 20 20" [attr.role]="label() ? 'img' : null"
         [attr.aria-label]="label() ? labelText() : null" [attr.aria-hidden]="label() ? null : 'true'">
      <rect y="2" width="20" height="18" rx="5.5" [attr.fill]="colors()[1]" />
      <rect width="20" height="18.2" rx="5.5" [attr.fill]="colors()[0]" />
      <path [attr.d]="glyph().d" [attr.fill]="glyph().width ? 'none' : ink" [attr.stroke]="glyph().width ? ink : 'none'"
            [attr.stroke-width]="glyph().width" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  styles: [`
    :host { display: inline-block; width: 1.35em; height: 1.35em; flex: none; vertical-align: -.3em; }
    svg { display: block; width: 100%; height: 100%; }
  `],
})
export class MoveIconComponent {
  cls = input.required<MoveClass>();
  label = input(false);
  readonly ink = '#14112a';
  colors = computed(() => MOVE_COLORS[this.cls()]);
  glyph = computed(() => GLYPHS[this.cls()]);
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
