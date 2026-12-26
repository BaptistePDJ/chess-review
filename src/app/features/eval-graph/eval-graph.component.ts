import { Component, computed, input, output } from '@angular/core';

export interface GraphMark { ply: number; cls: string; mine: boolean }

/** Courbe d'avantage : la zone claire monte quand les Blancs sont mieux. Glisser le doigt parcourt la partie. */
@Component({
  selector: 'app-eval-graph',
  standalone: true,
  template: `
    <div class="wrap" tabindex="0" role="slider" [attr.aria-label]="label()" aria-valuemin="0" [attr.aria-valuemax]="points().length - 1"
         [attr.aria-valuenow]="current()" (keydown)="key($event)" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="40" fill="#0e0b20" />
        <polygon [attr.points]="area()" fill="#f4f1ff" />
        <line x1="0" x2="100" y1="20" y2="20" stroke="#5e5785" stroke-width="1" vector-effect="non-scaling-stroke" />
        @for (b of bounds(); track b.ply) {
          <line [attr.x1]="b.x" [attr.x2]="b.x" y1="0" y2="40" stroke="#5e5785" stroke-width="1" stroke-dasharray="3 3"
                vector-effect="non-scaling-stroke" />
        }
        <line [attr.x1]="cursorX()" [attr.x2]="cursorX()" y1="0" y2="40" stroke="#ffd25a" stroke-width="2"
              vector-effect="non-scaling-stroke" />
      </svg>
      @for (b of bounds(); track b.ply) {
        <span class="phase" [style.left.%]="b.x">{{ b.label }}</span>
      }
      @for (m of dots(); track m.ply) {
        <i class="mk" [class]="m.cls" [class.mine]="m.mine" [style.left.%]="m.x" [style.top.%]="m.y"></i>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
    .wrap { position: relative; touch-action: pan-y; cursor: pointer; user-select: none; }
    svg { display: block; width: 100%; height: 90px; border-radius: 6px; }
    .phase { position: absolute; top: 3px; margin-left: 3px; font-size: .62rem; line-height: 1.3; color: #c9beff; pointer-events: none;
             background: rgba(20, 27, 36, .8); padding: 0 .25rem; border-radius: 3px; white-space: nowrap; }
    .mk { position: absolute; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; pointer-events: none;
          box-shadow: 0 0 0 1.5px #0e0b20; opacity: .55; }
    .mk.mine { width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; opacity: 1; }
    .mk.blunder { background: var(--blunder); } .mk.miss { background: var(--miss); } .mk.mistake { background: var(--mistake); } .mk.inaccuracy { background: var(--inaccuracy); }
    .mk.brilliant { background: var(--brilliant, #26c2a3); } .mk.great { background: var(--great, #5c8bb0); }
  `],
})
export class EvalGraphComponent {
  /** Probabilité de gain des Blancs (0–100) pour chaque position. */
  points = input.required<number[]>();
  current = input<number>(0);
  /** Coups notables à marquer sur la courbe (position après le coup). */
  marks = input<GraphMark[]>([]);
  select = output<number>();
  label = input("Courbe d'évaluation de la partie");
  /** Débuts de phase (milieu de jeu, finale), en demi-coups. */
  phases = input<{ ply: number; label: string }[]>([]);
  bounds = computed(() => {
    const n = this.points().length;
    return this.phases().filter((b) => b.ply > 0 && b.ply < n - 1).map((b) => ({ ...b, x: this.x(b.ply) }));
  });

  /** Clavier : flèches (±1), Page préc./suiv. (±10), Début/Fin. */
  key(e: KeyboardEvent): void {
    const n = this.points().length;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 };
    let target: number | null = null;
    if (e.key in steps) target = this.current() + steps[e.key];
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = n - 1;
    if (target === null) return;
    e.preventDefault();
    e.stopPropagation();
    this.select.emit(Math.max(0, Math.min(n - 1, target)));
  }

  private dragging = false;
  private x = (i: number) => (this.points().length > 1 ? (i / (this.points().length - 1)) * 100 : 0);

  area = computed(() => {
    const line = this.points().map((p, i) => `${this.x(i)},${(40 - p * 0.4).toFixed(2)}`);
    return ['0,40', ...line, '100,40'].join(' ');
  });
  cursorX = computed(() => this.x(this.current()));
  dots = computed(() => {
    const pts = this.points();
    return this.marks()
      .filter((m) => m.ply < pts.length)
      .map((m) => ({ ...m, x: Math.min(99, Math.max(1, this.x(m.ply))), y: Math.min(95, Math.max(5, 100 - pts[m.ply])) }));
  });

  down(e: PointerEvent): void {
    this.dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    this.pick(e);
  }

  move(e: PointerEvent): void {
    if (this.dragging) this.pick(e);
  }

  up(e: PointerEvent): void {
    this.dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  }

  private last = -1;
  private pick(e: PointerEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const n = this.points().length;
    if (n < 2) return;
    const ply = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - rect.left) / rect.width) * (n - 1))));
    if (ply !== this.last || e.type === 'pointerdown') this.select.emit(ply);
    this.last = ply;
  }
}
