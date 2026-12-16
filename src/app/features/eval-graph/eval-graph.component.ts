import { Component, computed, input, output } from '@angular/core';

/** Courbe d'avantage : la zone claire monte quand les Blancs sont mieux. */
@Component({
  selector: 'app-eval-graph',
  standalone: true,
  template: `
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" (click)="onClick($event)" role="img"
         aria-label="Courbe d'évaluation de la partie">
      <rect width="100" height="40" fill="#141b24" />
      <polygon [attr.points]="area()" fill="#e9edf2" />
      <line x1="0" x2="100" y1="20" y2="20" stroke="#6b7c92" stroke-width="1" vector-effect="non-scaling-stroke" />
      <line [attr.x1]="cursorX()" [attr.x2]="cursorX()" y1="0" y2="40" stroke="#e9c46a" stroke-width="2"
            vector-effect="non-scaling-stroke" />
    </svg>
  `,
  styles: [`
    :host { display: block; }
    svg { display: block; width: 100%; height: 90px; cursor: pointer; border-radius: 6px; }
  `],
})
export class EvalGraphComponent {
  /** Probabilité de gain des Blancs (0–100) pour chaque position. */
  points = input.required<number[]>();
  current = input<number>(0);
  select = output<number>();

  private x = (i: number) => (this.points().length > 1 ? (i / (this.points().length - 1)) * 100 : 0);

  area = computed(() => {
    const line = this.points().map((p, i) => `${this.x(i)},${(40 - p * 0.4).toFixed(2)}`);
    return ['0,40', ...line, '100,40'].join(' ');
  });
  cursorX = computed(() => this.x(this.current()));

  onClick(e: MouseEvent): void {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const n = this.points().length;
    if (n < 2) return;
    this.select.emit(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - rect.left) / rect.width) * (n - 1)))));
  }
}
