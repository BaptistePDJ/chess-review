import { Component, signal } from '@angular/core';

const PREFIX = 'chess-review:';
/** Caches recalculables (analyses, listes de parties) : inutile de les sauvegarder. */
const SKIP = [/^chess-review:evals:/, /^chess-review:games:/];

/** Sauvegarde / restauration des données locales (statistiques, entraînement, ouvertures, réglages). */
@Component({
  selector: 'app-backup',
  standalone: true,
  template: `
    <details class="card">
      <summary>Sauvegarder ou transférer mes données</summary>
      <p class="hint">Tes statistiques, tes ratés d'entraînement, tes ouvertures et tes réglages sont stockés sur ce téléphone.
        Sauvegarde-les pour les retrouver après une réinstallation ou sur un autre appareil.</p>
      <div class="row">
        <button (click)="export()">{{ exported() ? '✓ Sauvegarde copiée' : 'Copier la sauvegarde' }}</button>
        <button (click)="download()">Télécharger (.json)</button>
      </div>
      <label class="hint" for="restore">Restaurer : colle une sauvegarde ci-dessous ou choisis un fichier.</label>
      <textarea id="restore" rows="3" placeholder='{"app":"chess-review",…}' (input)="text.set($any($event.target).value)"></textarea>
      <div class="row">
        <button (click)="restore(text())" [disabled]="!text().trim()">Restaurer</button>
        <label class="file">Choisir un fichier<input type="file" accept=".json,application/json,text/plain" (change)="onFile($event)" /></label>
      </div>
      @if (message()) { <p class="msg" [class.err]="failed()" role="status">{{ message() }}</p> }
    </details>
  `,
  styles: [`
    .card { background: var(--panel); border-radius: 8px; padding: .8rem 1rem; display: block; }
    details[open] { display: grid; gap: .6rem; }
    summary { cursor: pointer; font-weight: 600; }
    .hint { color: var(--muted); font-size: .85rem; margin: 0; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; }
    textarea { width: 100%; background: var(--ink); color: inherit; border: 1px solid var(--line); border-radius: 6px; padding: .5rem; font: .8rem/1.3 monospace; resize: vertical; }
    .file { display: inline-flex; align-items: center; padding: .5rem .9rem; border: 1px solid var(--line); border-radius: 6px; background: var(--panel-2); cursor: pointer; }
    .file input { display: none; }
    .msg { margin: 0; color: var(--best); } .msg.err { color: var(--blunder); }
  `],
})
export class BackupComponent {
  text = signal('');
  message = signal('');
  failed = signal(false);
  exported = signal(false);

  private snapshot(): string {
    const data: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(PREFIX) && !SKIP.some((r) => r.test(k))) data[k] = localStorage.getItem(k)!;
    }
    return JSON.stringify({ app: 'chess-review', version: 1, date: new Date().toISOString(), data });
  }

  async export(): Promise<void> {
    const json = this.snapshot();
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = json;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    this.exported.set(true);
    this.say(`Sauvegarde copiée (${Math.ceil(json.length / 1024)} Ko) : colle-la dans une note ou un message pour la garder.`);
    setTimeout(() => this.exported.set(false), 2500);
  }

  download(): void {
    const blob = new Blob([this.snapshot()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bilan-de-partie-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async onFile(e: Event): Promise<void> {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) this.restore(await f.text());
  }

  restore(raw: string): void {
    let parsed: { app?: string; data?: Record<string, unknown> };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return this.say('Ce texte n’est pas une sauvegarde valide.', true);
    }
    const entries = Object.entries(parsed?.data ?? {}).filter(([k, v]) => k.startsWith(PREFIX) && typeof v === 'string') as [string, string][];
    if (parsed?.app !== 'chess-review' || !entries.length) return this.say('Aucune donnée de l’appli dans cette sauvegarde.', true);
    if (!confirm(`Restaurer ${entries.length} éléments ? Les données actuelles de mêmes types seront remplacées.`)) return;
    try {
      for (const [k, v] of entries) localStorage.setItem(k, v);
    } catch {
      return this.say('Stockage plein : restauration incomplète.', true);
    }
    this.say('Données restaurées. Rechargement…');
    setTimeout(() => location.reload(), 600);
  }

  private say(msg: string, err = false): void {
    this.message.set(msg);
    this.failed.set(err);
  }
}
