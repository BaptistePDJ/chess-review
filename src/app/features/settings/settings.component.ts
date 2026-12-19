import { Component, computed, inject, signal } from '@angular/core';
import { BOARD_THEMES, BoardThemeService, UiTheme, UiThemeService } from '../../core/board-theme.service';
import { EngineService } from '../../core/engine.service';
import { PrefetchService } from '../../core/prefetch.service';
import { NotifyService } from '../../core/notify.service';
import { ReviewService } from '../../core/review.service';
import { DEPTH_CHOICES, SettingsService } from '../../core/settings.service';
import { SoundService } from '../../core/sound.service';
import { BackupComponent } from '../backup/backup.component';

/** Réglages de l'appli : onglet « Paramètres » (⚙ sur téléphone). */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [BackupComponent],
  template: `
    <section class="panel" aria-labelledby="settings-title">
      <h2 id="settings-title">Paramètres</h2>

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
        <span class="k">Qualité d'analyse par défaut
          <small>Plus la profondeur est élevée, plus le bilan est fiable, mais plus il est long à calculer.</small></span>
        <select [value]="settings.depth()" (change)="settings.setDepth(+$any($event.target).value)">
          @for (c of depthChoices; track c.value) {
            <option [value]="c.value" [selected]="c.value === settings.depth()">{{ c.label }}</option>
          }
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
        <span class="k">Moteurs en parallèle <small>Instances de Stockfish lancées en même temps. Ton appareil compte {{ cores }} cœurs
          logiques ; au-delà, l'analyse ne va pas plus vite et l'appareil chauffe.</small></span>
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
    :host { display: block; min-width: 0; }
    .panel { box-sizing: border-box; width: min(640px, 100%); min-width: 0; grid-template-columns: minmax(0, 1fr); background: var(--panel); border-radius: var(--radius); padding: 1rem; display: grid; gap: .8rem; }
    h2 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: .8rem; }
    .k { display: grid; } .k small { color: var(--muted); font-size: .75rem; }
    select { background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: .4rem .5rem; max-width: 55%; }
    input[type=checkbox] { width: 1.3rem; height: 1.3rem; accent-color: var(--accent); }
    .seg { display: flex; background: var(--panel-2); border-radius: 14px; padding: .15rem; gap: .15rem; }
    .seg button { background: transparent; box-shadow: none; border-color: transparent; padding: .35rem .6rem; font-size: .85rem; }
    .seg button.on { background: var(--pop); border-color: var(--pop); color: var(--on-pop); box-shadow: 0 2px 0 var(--pop-deep); font-weight: 600; }
    .storage button { flex: none; }
    .about { margin: 0; color: var(--muted); font-size: .75rem; text-align: center; }
  `],
})
export class SettingsComponent {
  readonly settings = inject(SettingsService);
  readonly depthChoices = DEPTH_CHOICES;
  readonly cores = globalThis.navigator?.hardwareConcurrency || '?';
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
}
