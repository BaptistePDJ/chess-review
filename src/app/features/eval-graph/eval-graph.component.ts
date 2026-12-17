import { Component, computed, input, output } from '@angular/core';

export interface GraphMark { ply: number; cls: string; mine: boolean }

/** Courbe d'avantage : la zone claire monte quand les Blancs sont mieux. Glisser le doigt parcourt la partie. */
@Component({
  selector: 'app-eval-graph',
  standalone: true,
  template: `
    <div class="wrap" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Courbe d'évaluation de la partie">
        <rect width="100" height="40" fill="#141b24" />
        <polygon [attr.points]="area()" fill="#e9edf2" />
        <line x1="0" x2="100" y1="20" y2="20" stroke="#6b7c92" stroke-width="1" vector-effect="non-scaling-stroke" />
        <line [attr.x1]="cursorX()" [attr.x2]="cursorX()" y1="0" y2="40" stroke="#e9c46a" stroke-width="2"
              vector-effect="non-scaling-stroke" />
      </svg>
      @for (m of dots(); track m.ply) {
        <i class="mk" [class]="m.cls" [class.mine]="m.mine" [style.left.%]="m.x" [style.top.%]="m.y"></i>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .wrap { position: relative; touch-action: pan-y; cursor: pointer; user-select: none; }
    svg { display: block; width: 100%; height: 90px; border-radius: 6px; }
    .mk { position: absolute; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; pointer-events: none;
          box-shadow: 0 0 0 1.5px #141b24; opacity: .55; }
    .mk.mine { width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; opacity: 1; }
    .mk.blunder { background: var(--blunder); } .mk.mistake { background: var(--mistake); } .mk.inaccuracy { background: var(--inaccuracy); }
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
