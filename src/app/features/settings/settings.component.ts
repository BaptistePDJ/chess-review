import { Component, ElementRef, HostListener, computed, inject, output, signal, viewChild } from '@angular/core';
import { BOARD_THEMES, BoardThemeService, UiTheme, UiThemeService } from '../../core/board-theme.service';
import { EngineService } from '../../core/engine.service';
import { PrefetchService } from '../../core/prefetch.service';
import { NotifyService } from '../../core/notify.service';
import { ReviewService } from '../../core/review.service';
import { SoundService } from '../../core/sound.service';
import { BackupComponent } from '../backup/backup.component';

/** Réglages de l'appli, réunis dans un panneau (ouvert depuis ⚙ dans l'en-tête). */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [BackupComponent],
  template: `
    <div class="veil" (click)="close.emit()"></div>
    <section class="panel" role="dialog" aria-modal="true" aria-labelledby="settings-title" #panel tabindex="-1">
      <header>
        <h2 id="settings-title">Réglages</h2>
        <button class="x" (click)="close.emit()" aria-label="Fermer les réglages">✕</button>
      </header>

      <div class="row">
        <span class="k">Apparence</span>
        <div class="seg" role="group" aria-label="Apparence">
          @for (m of modes; track m.id) {
            <button [class.on]="ui.mode() === m.id" (click)="ui.set(m.id)" [attr.aria-pressed]="ui.mode() === m.id">{{ m.label }}</button>
          }
        </div>
      </div>

      <label class="row">
        <span class="k">Échiquier</span>
        <select [value]="board.theme()" (change)="board.set($any($event.target).value)">
          @for (t of boardThemes; track t.id) { <option [value]="t.id" [selected]="t.id === board.theme()">{{ t.label }}</option> }
        </select>
      </label>

      <label class="row">
        <span class="k">Sons et vibrations</span>
        <input type="checkbox" [checked]="sound.enabled()" (change)="sound.toggle()" />
      </label>

      <label class="row">
        <span class="k">Précision des analyses <small>(prochains bilans)</small></span>
        <select [value]="depth" (change)="setDepth(+$any($event.target).value)">
          <option value="12">Rapide (12)</option>
          <option value="14">Équilibrée (14)</option>
          <option value="16">Précise (16)</option>
          <option value="18">Très précise (18)</option>
          <option value="20">Maximale (20)</option>
        </select>
      </label>

      <label class="row">
        <span class="k">Pré-analyser tes dernières parties <small>(bilan instantané à l'ouverture)</small></span>
        <input type="checkbox" [checked]="prefetch.enabled()" (change)="prefetch.setEnabled($any($event.target).checked)" />
      </label>

      <label class="row">
        <span class="k">Me prévenir quand un bilan est prêt <small>(notification si tu as quitté l'appli pendant une analyse)</small></span>
        <input type="checkbox" [checked]="notify.enabled()" (change)="notify.setEnabled($any($event.target).checked)" />
      </label>

      <label class="row">
        <span class="k">Moteurs en parallèle <small>(plus = plus rapide, plus de mémoire)</small></span>
        <select [value]="engine.maxWorkers()" (change)="engine.setMaxWorkers(+$any($event.target).value)">
          @for (n of workerChoices; track n) { <option [value]="n" [selected]="n === engine.maxWorkers()">{{ n }}</option> }
        </select>
      </label>

      <div class="row storage">
        <span class="k">Stockage sur le téléphone
          <small>{{ mb(usage().total) }} au total, dont {{ mb(usage().evals) }} d'analyses en cache ({{ usage().evalGames }} partie{{ usage().evalGames > 1 ? 's' : '' }})</small></span>
        @if (usage().evalGames) {
          <button (click)="clearCache()">{{ confirmClear() ? 'Confirmer' : 'Vider le cache' }}</button>
        }
      </div>

      <app-backup />
      <p class="about">Bilan de partie · analyse Stockfish sur ton téléphone · données de chess.com ou de Lichess</p>
    </section>
  `,
  styles: [`
    :host { position: fixed; inset: 0; z-index: 100; display: grid; place-items: end center; }
    .veil { position: absolute; inset: 0; background: rgba(10, 14, 20, .55); animation: fade-up 150ms ease-out; }
    .panel { position: relative; width: min(560px, 100%); max-height: 88vh; overflow: auto; background: var(--ink); border: 1px solid var(--line);
             border-radius: 14px 14px 0 0; padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom)); display: grid; gap: .8rem;
             animation: fade-up 200ms ease-out; box-shadow: 0 -8px 30px rgba(0, 0, 0, .35); }
    @media (min-width: 700px) { :host { place-items: center; } .panel { border-radius: 14px; } }
    header { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .x { background: none; border-color: transparent; font-size: 1.1rem; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: .8rem; }
    .k { display: grid; } .k small { color: var(--muted); font-size: .75rem; }
    select { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .4rem .5rem; max-width: 55%; }
    input[type=checkbox] { width: 1.3rem; height: 1.3rem; accent-color: var(--accent); }
    .seg { display: flex; background: var(--panel); border-radius: 8px; padding: .15rem; gap: .15rem; }
    .seg button { background: transparent; border-color: transparent; padding: .35rem .6rem; font-size: .85rem; }
    .seg button.on { background: var(--accent); color: #1c2530; font-weight: 600; }
    .storage button { flex: none; }
    .about { margin: 0; color: var(--muted); font-size: .75rem; text-align: center; }
  `],
})
export class SettingsComponent {
  close = output<void>();
  ui = inject(UiThemeService);
  board = inject(BoardThemeService);
  sound = inject(SoundService);
  engine = inject(EngineService);
  prefetch = inject(PrefetchService);
  notify = inject(NotifyService);
  readonly boardThemes = BOARD_THEMES;
  readonly workerChoices = [1, 2, 3, 4, 6, 8];
  readonly modes: { id: UiTheme; label: string }[] = [
    { id: 'dark', label: 'Sombre' }, { id: 'light', label: 'Clair' }, { id: 'auto', label: 'Auto' },
  ];
  depth = readDepth();
  private reviews = inject(ReviewService);
  usage = computed(() => this.reviews.storageUsage());
  confirmClear = signal(false);

  mb(bytes: number): string {
    return !bytes ? '0 Ko' : bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} Ko` : `${(bytes / 1e6).toFixed(1).replace('.', ',')} Mo`;
  }

  /** Deux touchers : « Vider le cache » puis « Confirmer » (les analyses seront refaites à l'ouverture des parties). */
  clearCache(): void {
    if (!this.confirmClear()) {
      this.confirmClear.set(true);
      return;
    }
    void this.reviews.clearEvalCache();
    this.confirmClear.set(false);
  }
  private panel = viewChild<ElementRef<HTMLElement>>('panel');

  constructor() {
    queueMicrotask(() => this.panel()?.nativeElement.focus());
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  setDepth(d: number): void {
    this.depth = d;
    try {
      localStorage.setItem('chess-review:depth', String(d));
    } catch {
      /* stockage indisponible */
    }
  }
}

function readDepth(): number {
  try {
    const d = parseInt(localStorage.getItem('chess-review:depth') ?? '', 10);
    return [12, 14, 16, 18, 20].includes(d) ? d : 16;
  } catch {
    return 16;
  }
}
