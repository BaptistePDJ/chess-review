import { Component, ElementRef, OnInit, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Chess } from 'chess.js';
import { Side } from '../../core/models';
import { OtbGame, OtbGamesService, OtbResult, PlayInput, forcedResult, playAt, replay } from '../../core/otb-games.service';
import { SoundService } from '../../core/sound.service';
import { BoardComponent } from '../board/board.component';

const START = new Chess().fen();

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Saisie d'une partie jouée sur un vrai échiquier : on rejoue les coups des deux camps, puis on l'analyse. */
@Component({
  selector: 'app-otb-entry',
  standalone: true,
  imports: [BoardComponent],
  template: `
    <div class="bar">
      <button class="nowrap" (click)="closed.emit()">← Retour</button>
      <div class="seg" role="group" aria-label="Ta couleur">
        <span>Tu jouais</span>
        <button [class.on]="color() === 'w'" [attr.aria-pressed]="color() === 'w'" aria-label="Les Blancs" (click)="setColor('w')">♔</button>
        <button [class.on]="color() === 'b'" [attr.aria-pressed]="color() === 'b'" aria-label="Les Noirs" (click)="setColor('b')">♚</button>
      </div>
    </div>

    <app-board [fen]="fen()" [orientation]="orientation()" [lastMove]="lastMove()" [interactive]="true" [dests]="dests()" (moved)="onMove($event)" />

    <h2>{{ title() }}</h2>
    <div class="tools">
      <button (click)="go(ply() - 1)" [disabled]="!ply()" aria-label="Coup précédent">◀</button>
      <button (click)="go(ply() + 1)" [disabled]="atEnd()" aria-label="Coup suivant">▶</button>
      <button (click)="go(moves().length)" [disabled]="atEnd()" aria-label="Dernier coup">⏭</button>
      <button class="undo" (click)="undo()" [disabled]="!canUndo()">↶ Annuler</button>
      <button (click)="flipped.set(!flipped())" aria-label="Retourner l'échiquier">⇅</button>
    </div>
    <p class="note" role="status" [class.warn]="!!warning()">{{ note() }}</p>

    @if (rows().length) {
      <div class="moves" #list role="group" aria-label="Coups saisis">
        @for (r of rows(); track r.n) {
          <span class="n">{{ r.n }}.</span>
          @for (c of r.cells; track c.ply) {
            <button [class.on]="c.ply === ply()" [attr.aria-current]="c.ply === ply() ? 'step' : null" (click)="go(c.ply)">{{ c.san }}</button>
          }
        }
      </div>
    }

    <section class="card">
      <div class="result" role="group" aria-label="Résultat de la partie">
        @for (r of results; track r.key) {
          <button [class.on]="result() === r.key" [attr.aria-pressed]="result() === r.key" [disabled]="!!forced() && forced() !== r.key"
                  (click)="setResult(r.key)">{{ r.label }}</button>
        }
      </div>
      <label>Adversaire
        <input [value]="opponent()" (input)="opponent.set($any($event.target).value); store()" placeholder="Facultatif" maxlength="40"
               autocomplete="off" enterkeyhint="done" /></label>
      <label>Date
        <input type="date" [value]="date()" [max]="maxDate" (change)="setDate($any($event.target).value)" /></label>
      <button class="primary" [disabled]="!moves().length || !result()" (click)="finish()">Analyser la partie</button>
      <p class="hint">{{ hint() }}</p>
    </section>
  `,
  styles: [`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: .6rem; max-width: 560px; }
    .nowrap { white-space: nowrap; }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
    .seg { display: flex; align-items: center; gap: .35rem; font-size: .92rem; }
    .seg span { color: var(--muted); }
    .seg button { padding: .2rem .8rem; font-size: 1.3rem; line-height: 1; min-height: 2.6rem; }
    .on { background: var(--pop); color: var(--on-pop); box-shadow: 0 3px 0 var(--pop-deep); }
    h2 { margin: .2rem 0 0; font-size: 1.15rem; }
    p { margin: 0; }
    .tools { display: grid; grid-template-columns: 1fr 1fr 1fr 2.2fr 1fr; gap: .4rem; }
    .tools button { padding: .45rem .2rem; white-space: nowrap; }
    .note { min-height: 2.7em; font-size: .92rem; color: var(--muted); }
    .note.warn { color: var(--loss-ink); }
    .moves { position: relative; display: grid; grid-template-columns: auto 1fr 1fr; gap: .25rem .4rem; align-items: center; max-height: 12.5rem; overflow: auto;
             background: var(--panel); border-radius: var(--radius); padding: .6rem .8rem; }
    .moves .n { grid-column: 1; color: var(--muted); font-size: .9rem; }
    .moves button { background: transparent; box-shadow: none; padding: .2rem .6rem; text-align: left; }
    .moves button.on { background: var(--pop); }
    .card { background: var(--panel); border-radius: 24px; box-shadow: 0 5px 0 var(--depth); padding: 1rem; display: grid; gap: .7rem; }
    .result { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .4rem; }
    .result button { padding: .45rem .2rem; }
    label { display: grid; grid-template-columns: 6rem minmax(0, 1fr); align-items: center; gap: .5rem; }
    label input { min-width: 0; width: 100%; padding: .5rem .7rem; background: var(--ink); }
    .primary { min-height: 3.2rem; font-size: 1.05rem; }
    .hint { color: var(--muted); font-size: .88rem; min-height: 1.3em; }
  `],
})
export class OtbEntryComponent implements OnInit {
  /** Partie à reprendre ou à corriger ; null pour une nouvelle. */
  initial = input<OtbGame | null>(null);
  analyzed = output<OtbGame>();
  closed = output<void>();

  private otb = inject(OtbGamesService);
  private sound = inject(SoundService);
  private list = viewChild<ElementRef<HTMLElement>>('list');

  readonly results: { key: OtbResult; label: string }[] = [
    { key: 'win', label: 'Gagnée' }, { key: 'draw', label: 'Nulle' }, { key: 'loss', label: 'Perdue' },
  ];
  readonly maxDate = today();
  private id = Date.now().toString(36);

  moves = signal<string[]>([]);
  /** Demi-coups joués dans la position affichée. */
  ply = signal(0);
  color = signal<Side>('w');
  opponent = signal('');
  date = signal(today());
  private chosen = signal<OtbResult | ''>('');
  flipped = signal(false);
  warning = signal('');
  private past = signal<{ moves: string[]; ply: number }[]>([]);

  private line = computed(() => replay(this.moves()));
  fen = computed(() => this.line()[this.ply() - 1]?.after ?? START);
  atEnd = computed(() => this.ply() === this.moves().length);
  orientation = computed<'white' | 'black'>(() => ((this.color() === 'w') !== this.flipped() ? 'white' : 'black'));
  lastMove = computed<[string, string] | null>(() => {
    const m = this.line()[this.ply() - 1];
    return m ? [m.from, m.to] : null;
  });
  dests = computed(() => {
    const d = new Map<string, string[]>();
    for (const m of new Chess(this.fen()).moves({ verbose: true })) d.set(m.from, [...(d.get(m.from) ?? []), m.to]);
    return d;
  });
  rows = computed(() => {
    const out: { n: number; cells: { ply: number; san: string }[] }[] = [];
    this.moves().forEach((san, i) => {
      if (i % 2 === 0) out.push({ n: i / 2 + 1, cells: [] });
      out[out.length - 1].cells.push({ ply: i + 1, san });
    });
    return out;
  });
  forced = computed(() => forcedResult(this.line().at(-1)?.after ?? START, this.color()));
  result = computed<OtbResult | ''>(() => this.forced() ?? this.chosen());
  canUndo = computed(() => !!this.past().length || (this.atEnd() && !!this.ply()));

  title = computed(() => {
    const side = this.ply() % 2 ? 'aux Noirs' : 'aux Blancs';
    const g = new Chess(this.fen());
    if (g.isCheckmate()) return 'Échec et mat';
    if (g.isStalemate()) return 'Pat : partie nulle';
    return `Coup ${Math.floor(this.ply() / 2) + 1} : ${side} de jouer`;
  });
  note = computed(() => {
    if (this.warning()) return this.warning();
    if (!this.atEnd()) return 'Pour corriger le coup suivant, joue le bon : la suite est gardée tant qu’elle reste possible.';
    if (!this.ply()) return 'Rejoue la partie en jouant les coups des deux camps.';
    return 'Partie enregistrée au fur et à mesure : tu peux t’arrêter et reprendre plus tard.';
  });
  hint = computed(() => {
    if (!this.moves().length) return 'Joue au moins un coup pour analyser la partie.';
    return this.result() ? '' : 'Indique le résultat pour lancer l’analyse.';
  });

  constructor() {
    // Garde le coup affiché visible dans la liste, sans faire défiler la page.
    effect(() => {
      this.ply();
      this.moves();
      const el = this.list()?.nativeElement;
      if (!el) return;
      requestAnimationFrame(() => {
        const on = el.querySelector<HTMLElement>('button.on');
        if (on) el.scrollTop = on.offsetTop - el.clientHeight / 2;
      });
    });
  }

  ngOnInit(): void {
    const g = this.initial();
    if (!g) return;
    this.id = g.id;
    const moves = g.moves.slice(0, replay(g.moves).length);
    this.moves.set(moves);
    this.ply.set(moves.length);
    this.color.set(g.color);
    this.opponent.set(g.opponent);
    this.date.set(g.date);
    this.chosen.set(g.result);
  }

  onMove(m: PlayInput): void {
    const before = { moves: this.moves(), ply: this.ply() };
    const next = playAt(before.moves, before.ply, m);
    if (!next) return;
    const san = next.moves[before.ply];
    this.sound.move(san);
    this.warning.set('');
    this.ply.set(before.ply + 1);
    if (before.moves[before.ply] === san) return; // coup déjà saisi : on avance simplement
    this.past.update((p) => [...p, before]);
    this.moves.set(next.moves);
    if (next.dropped) {
      const n = next.dropped;
      this.warning.set(`Après cette correction, la suite n’est plus possible : ${n} demi-coup${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''}. « Annuler » les remet.`);
    }
    this.store();
  }

  go(ply: number): void {
    this.warning.set('');
    this.ply.set(Math.max(0, Math.min(this.moves().length, ply)));
  }

  /** Annule la dernière saisie ou correction (ou retire le dernier coup d'une partie rouverte). */
  undo(): void {
    const last = this.past().at(-1);
    this.warning.set('');
    this.past.update((p) => p.slice(0, -1));
    this.moves.set(last ? last.moves : this.moves().slice(0, -1));
    this.ply.set(last ? last.ply : this.moves().length);
    this.store();
  }

  setColor(c: Side): void {
    this.color.set(c);
    this.flipped.set(false);
    this.store();
  }

  setResult(r: OtbResult): void {
    this.chosen.set(r);
    this.store();
  }

  setDate(v: string): void {
    this.date.set(v || today());
    this.store();
  }

  private current(): OtbGame {
    return {
      id: this.id, moves: this.moves(), color: this.color(), opponent: this.opponent().trim(), result: this.result(),
      date: this.date(), updated: Date.now(),
    };
  }

  /** Enregistrement automatique ; une partie sans coup n'est pas gardée. */
  store(): void {
    if (!this.moves().length) this.otb.remove(this.id);
    else if (!this.otb.save(this.current())) this.warning.set('Stockage du téléphone plein : la partie n’est pas enregistrée.');
  }

  finish(): void {
    this.store();
    this.analyzed.emit(this.current());
  }
}
