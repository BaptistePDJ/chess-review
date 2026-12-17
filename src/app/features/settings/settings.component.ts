import { Component, inject } from '@angular/core';
import { EngineService } from '../../core/engine.service';
import { DEPTH_CHOICES, SettingsService } from '../../core/settings.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  template: `
    <section class="card">
      <h2>Analyse</h2>

      <label class="field">
        <span class="name">Qualité d'analyse par défaut</span>
        <select [value]="settings.depth()" (change)="settings.setDepth(+$any($event.target).value)">
          @for (c of depthChoices; track c.value) {
            <option [value]="c.value" [selected]="c.value === settings.depth()">{{ c.label }}</option>
          }
        </select>
        <small>Plus la profondeur est élevée, plus le bilan est fiable, mais plus il est long à calculer.</small>
      </label>

      <label class="field">
        <span class="name">Moteurs en parallèle</span>
        <select [value]="engine.maxWorkers()" (change)="engine.setMaxWorkers(+$any($event.target).value)">
          @for (n of workerChoices; track n) {
            <option [value]="n" [selected]="n === engine.maxWorkers()">{{ n }}</option>
          }
        </select>
        <small>Nombre d'instances de Stockfish lancées en même temps. Ton appareil compte {{ cores }} cœurs logiques ;
          au-delà, l'analyse ne va pas plus vite et l'appareil chauffe.</small>
      </label>

      <p class="muted">Les réglages sont enregistrés sur cet appareil. Une partie déjà ouverte se réanalyse avec « Relancer l'analyse ».</p>
    </section>
  `,
  styles: [`
    .card { background: var(--panel); border-radius: 8px; padding: 1rem; display: grid; gap: 1.1rem; max-width: 640px; }
    h2 { margin: 0; font-family: var(--serif); font-weight: 600; }
    .field { display: grid; gap: .35rem; }
    .name { font-weight: 600; }
    select { background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px; padding: .45rem .6rem; max-width: 100%; }
    small, .muted { color: var(--muted); font-size: .85rem; }
    .muted { margin: 0; }
  `],
})
export class SettingsComponent {
  readonly settings = inject(SettingsService);
  readonly engine = inject(EngineService);
  readonly depthChoices = DEPTH_CHOICES;
  readonly workerChoices = [1, 2, 3, 4, 6, 8];
  readonly cores = navigator.hardwareConcurrency || '?';
}
