import { Component, ElementRef, HostListener, NO_ERRORS_SCHEMA, OnDestroy, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Side } from '../../core/models';
import { Pixels, Point, Quad, orderCorners, validQuad, warpBoard } from '../../core/scan/geometry';
import { PIECES, buildFen, castlingRights, gridOf, problemWith, rotate } from '../../core/scan/position';
import { Photo, ScanService } from '../../core/scan/scan.service';
import { SharedImage } from '../../core/share-target.service';
import { PositionGridComponent, pieceClass, pieceLabel } from './position-grid.component';

const START = gridOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
const EMPTY = Array<string>(64).fill('');
/** Taille d'une case dans l'image de comparaison. */
const CROP_SQ = 72;
/** En dessous de cette certitude, la case est entourée pour être vérifiée. */
const DOUBT = 0.9;
/** En dessous, on montre d'abord le cadre à l'utilisateur au lieu de lire directement. */
const FOUND = 0.55;

/** Position prête à être analysée. */
export interface ScannedPosition { fen: string; bottom: Side }

/** Scanner un échiquier : photo ou image, cadre, vérification des pièces, trait, puis analyse. */
@Component({
  selector: 'app-scan',
  standalone: true,
  imports: [PositionGridComponent],
  schemas: [NO_ERRORS_SCHEMA],
  template: `
    <div class="bar"><button class="nowrap" (click)="closed.emit()">← Retour</button>@if (step() === 'edit') { <h2>Vérifie la position</h2> }</div>

    @switch (step()) {
      @case ('start') {
        <section class="card">
          <h2>Scanner un échiquier</h2>
          <p>Prends en photo un échiquier, un diagramme de livre ou un écran. L'appli lit la position, tu la vérifies, puis tu l'analyses.</p>
          <label class="pick main">📷 Prendre une photo
            <input type="file" accept="image/*" capture="environment" (change)="onFile($event)" /></label>
          <label class="pick">🖼 Choisir une image ou une capture d'écran
            <input type="file" accept="image/*" (change)="onFile($event)" /></label>
          <button (click)="byHand()">✎ Placer les pièces à la main</button>
          <ul class="tips">
            <li><b>Écran ou livre</b> : cadre tout l'échiquier, bien à plat.</li>
            <li><b>Vrai échiquier</b> : photographie d'en haut, légèrement de biais, les quatre coins visibles.</li>
          </ul>
          <p class="hint">La photo reste sur ton téléphone.</p>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </section>
      }
      @case ('reading') {
        <section class="card" role="status">
          <h2>{{ readingLabel() }}</h2>
          @if (photo(); as p) { <img class="wait" [src]="p.url" alt="" /> }
          <div class="pulse" aria-hidden="true"></div>
        </section>
      }
      @case ('corners') {
        @if (photo(); as p) {
          <section class="card">
            <h2>Ajuste le cadre</h2>
            <div class="frame">
              <svg #svg [attr.viewBox]="'0 0 ' + p.pixels.width + ' ' + p.pixels.height" (pointermove)="drag($event)" (pointerup)="drop()" (pointercancel)="drop()">
                <image [attr.href]="p.url" [attr.width]="p.pixels.width" [attr.height]="p.pixels.height" />
                <path class="veil" [attr.d]="veil()" fill-rule="evenodd" />
                <path class="lines" [attr.d]="gridLines()" />
                @for (c of quad(); track $index) {
                  <g [attr.transform]="'translate(' + c.x + ' ' + c.y + ') scale(' + unit() + ')'" (pointerdown)="grab($index, $event)">
                    <circle r="26" class="hit" /><circle r="11" class="knob" />
                  </g>
                }
              </svg>
              @if (held(); as h) {
                <svg class="loupe" [class.right]="h.x < p.pixels.width / 2" [attr.viewBox]="loupeBox()" aria-hidden="true">
                  <image [attr.href]="p.url" [attr.width]="p.pixels.width" [attr.height]="p.pixels.height" />
                  <path class="lines" [attr.d]="gridLines()" />
                </svg>
              }
            </div>
            <button class="primary" (click)="readBoard()">Lire la position</button>
            <p class="hint">{{ error() || 'Place les quatre points sur les coins des 64 cases, sans la bordure.' }}</p>
            <button (click)="step.set('start')">Autre photo</button>
          </section>
        }
      }
      @case ('edit') {
        <section class="edit">
          <div class="board">
            @if (crop() && showPhoto()) {
              <div class="photo"><img [src]="crop()" alt="Échiquier photographié" [style.transform]="'rotate(' + cropAngle() + 'deg)'" /></div>
            }
            <app-position-grid [class.ghost]="showPhoto()" [grid]="grid()" [bottom]="bottom()" [editable]="true" [selected]="selected()"
                               [doubts]="doubts()" [hidePieces]="showPhoto()" (tap)="onSquare($event)" />
          </div>
          <div class="tools">
            @if (crop()) {
              <button [class.on]="showPhoto()" [attr.aria-pressed]="showPhoto()" (click)="showPhoto.set(!showPhoto())">👁 Photo</button>
              <button (click)="showCorners()">Cadre</button>
            } @else {
              <button (click)="fill(false)">Vider</button>
              <button (click)="fill(true)">Départ</button>
            }
            <button (click)="swapSides()" title="Les Blancs sont de l'autre côté">⇅ Côtés</button>
            <button (click)="quarter()" title="Tourner d'un quart de tour">⟳ 90°</button>
          </div>
          <div class="palette cg-wrap" role="group" aria-label="Pièce à poser">
            @for (p of palette; track p) {
              <button [class.on]="tool() === p" [attr.aria-pressed]="tool() === p" [attr.aria-label]="label(p)" (click)="onTool(p)"><piece [class]="cls(p)"></piece></button>
            }
            <button class="erase" [class.on]="tool() === ''" [attr.aria-pressed]="tool() === ''" aria-label="Vider la case" (click)="onTool('')">✕</button>
          </div>
          <div class="turn" role="group" aria-label="À qui de jouer ?">
            <b>À qui de jouer ?</b>
            <button [class.on]="turn() === 'w'" [attr.aria-pressed]="turn() === 'w'" (click)="turn.set('w')">♔ Blancs</button>
            <button [class.on]="turn() === 'b'" [attr.aria-pressed]="turn() === 'b'" (click)="turn.set('b')">♚ Noirs</button>
          </div>
          <button class="primary go" [disabled]="!ready()" (click)="analyze()">Analyser la position</button>
          <button class="go" [disabled]="!ready()" (click)="practice()">🤖 Jouer contre Stockfish</button>
          <p class="note" role="status" [class.warn]="!!problem()">{{ note() }}</p>
          @if (possibleCastling().length) {
            <fieldset>
              <legend>Roques encore possibles</legend>
              @for (c of possibleCastling(); track c.id) {
                <label><input type="checkbox" [checked]="!lostCastling().has(c.id)" (change)="toggleCastling(c.id)" /> {{ c.label }}</label>
              }
            </fieldset>
          }
        </section>
      }
    }
  `,
  styles: [`
    :host { display: grid; gap: .8rem; max-width: 560px; }
    .nowrap { white-space: nowrap; }
    .bar { display: flex; align-items: center; gap: .8rem; }
    .card { background: var(--panel); border-radius: 24px; box-shadow: 0 5px 0 var(--depth); padding: 1.1rem; display: grid; gap: .8rem; }
    h2 { margin: 0; font-size: 1.35rem; }
    p { margin: 0; }
    .pick { position: relative; display: flex; align-items: center; justify-content: center; min-height: 3.2rem; padding: .5rem 1rem; border-radius: 16px;
            background: var(--panel-2); font-weight: 700; box-shadow: 0 3px 0 var(--depth); text-align: center; cursor: pointer; }
    .pick.main { background: var(--accent); color: var(--on-accent); box-shadow: 0 3px 0 var(--accent-deep); min-height: 3.8rem; font-size: 1.1rem; }
    .pick input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
    .pick:focus-within { outline: 3px solid var(--gold); outline-offset: 2px; }
    .tips { margin: 0; padding-left: 1.1rem; display: grid; gap: .3rem; font-size: .92rem; }
    .hint { color: var(--muted); font-size: .88rem; }
    .error { color: var(--loss-ink); }
    .wait { width: 100%; max-height: 55vh; object-fit: contain; border-radius: 14px; opacity: .6; }
    .pulse { height: 6px; border-radius: 9px; background: linear-gradient(90deg, var(--panel-2), var(--accent), var(--panel-2)); background-size: 200% 100%; animation: run 1.1s linear infinite; }
    @keyframes run { from { background-position: 200% 0; } to { background-position: 0 0; } }
    @media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
    .frame { position: relative; justify-self: center; width: 100%; }
    .frame > svg:first-child { display: block; width: 100%; max-height: 62vh; border-radius: 12px; user-select: none; }
    .veil { fill: rgba(14, 11, 32, .5); }
    .lines { fill: none; stroke: #ffd25a; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
    g { touch-action: none; cursor: grab; }
    .hit { fill: transparent; } .knob { fill: rgba(255, 122, 26, .45); stroke: #fff; stroke-width: 3; }
    .loupe { position: absolute; top: .4rem; left: .4rem; width: 7.5rem; height: 7.5rem; border-radius: 50%; border: 3px solid #fff; background: #000; pointer-events: none; }
    .loupe.right { left: auto; right: .4rem; }
    .edit { display: grid; gap: .6rem; }
    .board { position: relative; border-radius: 6px; overflow: hidden; }
    .photo { position: absolute; inset: 0; overflow: hidden; }
    .photo img { display: block; width: 100%; height: 100%; }
    .ghost { position: relative; opacity: .001; }
    .tools { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .4rem; }
    .tools button { padding: .45rem .2rem; font-size: .88rem; white-space: nowrap; }
    .palette { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: .3rem; }
    .palette button { position: relative; aspect-ratio: 1; padding: 0; min-height: 0; background: #a99bd6; border: 2px solid transparent; }
    .palette piece { position: absolute; inset: 6%; width: 88%; height: 88%; background-size: cover; }
    .palette .erase { grid-row: 1 / 3; grid-column: 7; aspect-ratio: auto; background: var(--panel-2); font-size: 1.2rem; }
    button.on { outline: 3px solid var(--gold); outline-offset: 0; }
    .turn { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: .4rem; align-items: center; background: var(--panel); border-radius: 18px; padding: .6rem .7rem; }
    .turn button { min-height: 2.9rem; padding: .4rem .3rem; }
    .turn button.on { background: var(--pop); color: var(--on-pop); outline: none; box-shadow: 0 3px 0 var(--pop-deep); }
    .go { min-height: 3.2rem; font-size: 1.05rem; }
    .note { min-height: 2.7em; font-size: .92rem; color: var(--muted); }
    .note.warn { color: var(--loss-ink); }
    fieldset { border: 2px solid var(--line); border-radius: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: .3rem .6rem; padding: .5rem .8rem .7rem; font-size: .9rem; min-width: 0; }
    fieldset label { display: flex; gap: .4rem; align-items: center; min-height: 2rem; }
  `],
})
export class ScanComponent implements OnInit, OnDestroy {
  /** Position à reprendre (« Modifier la position »). */
  initial = input<ScannedPosition | null>(null);
  /** Image reçue d'une autre appli : lue aussitôt, à la place de ce qui est affiché. */
  shared = input<SharedImage | null>(null);
  analyzed = output<ScannedPosition>();
  /** Jouer la position contre Stockfish. */
  practiced = output<ScannedPosition>();
  closed = output<void>();

  private scan = inject(ScanService);
  readonly palette = [...PIECES];
  readonly cls = pieceClass;
  readonly label = pieceLabel;

  step = signal<'start' | 'reading' | 'corners' | 'edit'>('start');
  readingLabel = signal('');
  error = signal('');
  photo = signal<Photo | null>(null);

  // ---------- cadre ----------
  quad = signal<Quad>([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  private svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  private heldIndex = signal<number | null>(null);
  private offset: Point = { x: 0, y: 0 };
  held = computed(() => { const i = this.heldIndex(); return i === null ? null : this.quad()[i]; });
  /** Pixels de la photo par pixel d'écran : les poignées gardent leur taille au doigt. */
  unit = signal(1);

  // ---------- position ----------
  /** Position vue du côté des Blancs (a8 → h1). */
  grid = signal<string[]>(EMPTY);
  bottom = signal<Side>('w');
  turn = signal<Side | null>(null);
  doubts = signal<ReadonlySet<number>>(new Set());
  private sidesSure = signal(true);
  selected = signal<number | null>(null);
  tool = signal<string | null>(null);
  crop = signal('');
  showPhoto = signal(false);
  /** Quarts de tour antihoraires entre la photo et la vue des Blancs. */
  private turns = signal(0);
  lostCastling = signal<ReadonlySet<string>>(new Set());
  private job = 0;

  constructor() {
    effect(() => {
      const s = this.shared();
      if (s) untracked(() => void this.load(s.blob));
    });
  }

  ngOnInit(): void {
    const p = this.initial();
    if (p) {
      this.edit(gridOf(p.fen), p.bottom);
      this.turn.set(p.fen.split(' ')[1] as Side);
      const kept = p.fen.split(' ')[2];
      this.lostCastling.set(new Set([...castlingRights(this.grid())].filter((c) => !kept.includes(c))));
    } else {
      this.scan.warmup();
    }
  }

  ngOnDestroy(): void {
    this.job++;
  }

  onFile(e: Event): void {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = ''; // la même image peut être choisie deux fois
    if (file) void this.load(file);
  }

  private async load(file: Blob | null): Promise<void> {
    const job = ++this.job;
    this.error.set('');
    this.photo.set(null);
    this.readingLabel.set('Recherche de l’échiquier…');
    this.step.set('reading');
    let photo: Photo;
    try {
      if (!file) throw new Error('Image partagée illisible.');
      photo = await this.scan.open(file);
    } catch {
      if (job !== this.job) return;
      this.error.set('Cette image ne s’ouvre pas. Essaie avec une photo JPEG ou PNG.');
      this.step.set('start');
      return;
    }
    if (job !== this.job) return;
    this.photo.set(photo);
    const { width: w, height: h } = photo.pixels;
    try {
      const found = await this.scan.findCorners(photo.pixels);
      if (job !== this.job) return;
      if (found) this.quad.set(found.quad);
      if (found && found.confidence >= FOUND) return void this.readBoard();
      if (!found) {
        const s = Math.min(w, h) * 0.4;
        this.quad.set([{ x: w / 2 - s, y: h / 2 - s }, { x: w / 2 + s, y: h / 2 - s }, { x: w / 2 + s, y: h / 2 + s }, { x: w / 2 - s, y: h / 2 + s }]);
      }
      this.error.set(found ? 'Je ne suis pas sûr du cadre : place les points sur les coins des 64 cases, sans la bordure.'
        : 'Je n’ai pas trouvé l’échiquier : place les points sur les coins des 64 cases, sans la bordure.');
      this.showCorners();
    } catch (err) {
      this.fail(job, err);
    }
  }

  private fail(job: number, err: unknown): void {
    if (job !== this.job) return;
    console.error(err);
    this.error.set('La reconnaissance n’a pas pu démarrer. Réessaie, ou place les pièces à la main.');
    this.step.set('start');
  }

  showCorners(): void {
    this.step.set('corners');
    setTimeout(() => this.measure());
  }

  /** Échelle de la photo à l'écran (les poignées et la loupe en dépendent). */
  @HostListener('window:resize')
  measure(): void {
    const m = this.svg()?.nativeElement.getScreenCTM();
    if (m?.a) this.unit.set(1 / m.a);
  }

  async readBoard(): Promise<void> {
    const photo = this.photo();
    if (!photo) return;
    const quad = orderCorners(this.quad());
    if (!validQuad(quad, 24)) {
      this.error.set('Ce cadre est trop petit ou se croise : replace les quatre points.');
      this.showCorners();
      return;
    }
    const job = ++this.job;
    this.error.set('');
    this.readingLabel.set('Lecture des pièces…');
    this.step.set('reading');
    try {
      const r = await this.scan.read(photo.pixels, quad);
      if (job !== this.job) return;
      const sure = rotate(r.sure, r.turns);
      // Vu du côté des Noirs, l'échiquier reste dans le sens de la photo : plus facile à comparer.
      this.edit(rotate(r.grid, r.turns), r.turns === 2 ? 'b' : 'w');
      this.turns.set(r.turns);
      this.sidesSure.set(r.turnsSure);
      this.doubts.set(new Set(sure.flatMap((s, i) => (s < DOUBT ? [i] : []))));
      this.crop.set(cropUrl(warpBoard(photo.pixels, quad, CROP_SQ)));
    } catch (err) {
      this.fail(job, err);
    }
  }

  private edit(grid: string[], bottom: Side): void {
    this.grid.set(grid);
    this.bottom.set(bottom);
    this.doubts.set(new Set());
    this.sidesSure.set(true);
    this.lostCastling.set(new Set());
    this.turn.set(null);
    this.selected.set(null);
    this.tool.set(null);
    this.crop.set('');
    this.showPhoto.set(false);
    this.turns.set(0);
    this.step.set('edit');
    window.scrollTo({ top: 0 });
  }

  byHand(): void {
    this.edit(START, 'w');
  }

  fill(start: boolean): void {
    this.grid.set(start ? START : EMPTY);
    this.doubts.set(new Set());
  }

  // ---------- déplacement des coins ----------
  private toPhoto(e: PointerEvent): Point {
    const el = this.svg()!.nativeElement;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(el.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  }

  grab(i: number, e: PointerEvent): void {
    e.preventDefault();
    this.svg()!.nativeElement.setPointerCapture(e.pointerId);
    const p = this.toPhoto(e);
    const c = this.quad()[i];
    this.offset = { x: c.x - p.x, y: c.y - p.y };
    this.heldIndex.set(i);
  }

  drag(e: PointerEvent): void {
    const i = this.heldIndex();
    const photo = this.photo();
    if (i === null || !photo) return;
    const p = this.toPhoto(e);
    const { width, height } = photo.pixels;
    const c = { x: Math.min(width, Math.max(0, p.x + this.offset.x)), y: Math.min(height, Math.max(0, p.y + this.offset.y)) };
    this.quad.update((q) => q.map((o, k) => (k === i ? c : o)) as Quad);
  }

  drop(): void {
    this.heldIndex.set(null);
  }

  private path = (q: Point[]) => `M${q.map((p) => `${p.x} ${p.y}`).join('L')}Z`;
  veil = computed(() => {
    const p = this.photo()?.pixels;
    return p ? `M0 0H${p.width}V${p.height}H0Z${this.path(this.quad())}` : '';
  });
  /** Quadrillage 8×8 dans le cadre : on voit tout de suite s'il tombe sur les cases. */
  gridLines = computed(() => gridPath(this.quad()));
  loupeBox = computed(() => {
    const h = this.held();
    const r = 45 * this.unit();
    return h ? `${h.x - r} ${h.y - r} ${2 * r} ${2 * r}` : '0 0 1 1';
  });

  // ---------- correction des pièces ----------
  onSquare(i: number): void {
    if (this.showPhoto()) return this.showPhoto.set(false);
    const tool = this.tool();
    if (tool !== null) return this.place(i, tool);
    this.selected.set(this.selected() === i ? null : i);
  }

  onTool(p: string): void {
    const s = this.selected();
    if (s === null) return this.tool.set(this.tool() === p ? null : p);
    this.place(s, p);
    this.selected.set(null);
  }

  private place(i: number, p: string): void {
    this.grid.update((g) => g.map((x, k) => (k === i ? p : x)));
    this.doubts.update((d) => new Set([...d].filter((k) => k !== i)));
  }

  /** Les Blancs étaient de l'autre côté : l'image à l'écran ne bouge pas, les coordonnées si. */
  swapSides(): void {
    this.turnBy(2);
    this.bottom.set(this.bottom() === 'w' ? 'b' : 'w');
  }

  quarter(): void {
    this.turnBy(1);
  }

  private turnBy(t: number): void {
    const marks = rotate(Array.from({ length: 64 }, (_, i) => this.doubts().has(i)), t);
    this.grid.set(rotate(this.grid(), t));
    this.doubts.set(new Set(marks.flatMap((m, i) => (m ? [i] : []))));
    this.turns.update((x) => (x + t) % 4);
    this.selected.set(null);
    this.sidesSure.set(true);
  }

  cropAngle = computed(() => -90 * (this.turns() + (this.bottom() === 'b' ? 2 : 0)));

  // ---------- trait, roques, validité ----------
  possibleCastling = computed(() => {
    const names: Record<string, string> = { K: 'Blancs, petit', Q: 'Blancs, grand', k: 'Noirs, petit', q: 'Noirs, grand' };
    return [...castlingRights(this.grid())].map((id) => ({ id, label: names[id] }));
  });

  toggleCastling(id: string): void {
    const s = new Set(this.lostCastling());
    if (!s.delete(id)) s.add(id);
    this.lostCastling.set(s);
  }

  problem = computed(() => problemWith(this.grid(), this.turn()));
  ready = computed(() => !!this.turn() && !this.problem());
  note = computed(() => {
    const p = this.problem();
    if (p) return p;
    const n = this.doubts().size;
    const todo = [
      n ? `${n} case${n > 1 ? 's' : ''} à vérifier, entourée${n > 1 ? 's' : ''} en orange.` : '',
      this.sidesSure() ? '' : `Vérifie aussi le sens : j'ai supposé les ${this.bottom() === 'w' ? 'Blancs' : 'Noirs'} en bas (sinon, touche « Côtés »).`,
    ].filter(Boolean);
    if (todo.length) return todo.join(' ');
    return this.turn() ? 'Touche une case pour la corriger.' : 'Indique à qui c’est de jouer.';
  });

  analyze(): void {
    const p = this.position();
    if (p) this.analyzed.emit(p);
  }

  practice(): void {
    const p = this.position();
    if (p) this.practiced.emit(p);
  }

  private position(): ScannedPosition | null {
    const turn = this.turn();
    if (!turn || this.problem()) return null;
    const rights = [...castlingRights(this.grid())].filter((c) => !this.lostCastling().has(c)).join('');
    return { fen: buildFen(this.grid(), turn, rights), bottom: this.bottom() };
  }
}

/** Lignes du quadrillage, en perspective (interpolation projective des bords). */
function gridPath(q: Quad): string {
  const [a, b, c, d] = q;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const at = (u: number, v: number) => {
    const w = g * u + h * v + 1;
    return `${((b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v + a.x) / w} ${((b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v + a.y) / w}`;
  };
  let out = '';
  for (let i = 0; i <= 8; i++) out += `M${at(i / 8, 0)}L${at(i / 8, 1)}M${at(0, i / 8)}L${at(1, i / 8)}`;
  return out;
}

/** Zone de jeu de l'échiquier redressé, en image. */
function cropUrl(board: Pixels): string {
  const full = document.createElement('canvas');
  full.width = board.width;
  full.height = board.height;
  full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(board.data), board.width, board.height), 0, 0);
  const out = document.createElement('canvas');
  out.width = out.height = 8 * CROP_SQ;
  out.getContext('2d')!.drawImage(full, -CROP_SQ, -2 * CROP_SQ);
  return out.toDataURL('image/jpeg', 0.9);
}
