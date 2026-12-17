import { Component, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SKIP, mergeInto } from '../../core/sync-merge';

const PREFIX = 'chess-review:';

/**
 * Synchronisation entre appareils (sans serveur) et sauvegarde : on envoie un fichier depuis un appareil (Drive, mail,
 * message…), on le fusionne sur l'autre. La fusion réunit les données des deux côtés au lieu d'en écraser un.
 */
@Component({
  selector: 'app-backup',
  standalone: true,
  template: `
    <details class="card">
      <summary>Synchroniser avec un autre appareil</summary>
      <p class="hint">Tes statistiques, tes exercices ratés, tes finales, ta série et tes ouvertures sont stockés sur cet appareil.
        <b>1.</b> Envoie-les (Drive, mail, message à toi-même…). <b>2.</b> Sur l'autre appareil, ouvre Paramètres puis
        « Fusionner un fichier » : les deux appareils gardent tout, rien n'est écrasé. Fais-le dans les deux sens pour
        qu'ils soient identiques. Le fichier sert aussi de sauvegarde avant une réinstallation.</p>
      <div class="row">
        <button class="primary" (click)="send()">📤 Envoyer mes données</button>
        <label class="file">📥 Fusionner un fichier<input type="file" accept=".json,application/json,text/plain" (change)="onFile($event)" /></label>
      </div>
      <details class="more">
        <summary>Sans fichier (copier-coller)</summary>
        <div class="row">
          <button (click)="export()">{{ exported() ? '✓ Copié' : 'Copier mes données' }}</button>
        </div>
        <label class="hint" for="restore">Colle ici les données copiées sur l'autre appareil :</label>
        <textarea id="restore" rows="3" placeholder='{"app":"chess-review",…}' (input)="text.set($any($event.target).value)"></textarea>
        <div class="row"><button (click)="merge(text())" [disabled]="!text().trim()">Fusionner</button></div>
      </details>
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
    .primary { background: var(--accent); border-color: var(--accent); color: #1c2530; font-weight: 600; }
    .more { display: grid; gap: .5rem; } .more summary { font-weight: 400; color: var(--muted); font-size: .85rem; }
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

  /** Fichier de données partagé par la feuille de partage du téléphone (ou téléchargé dans un navigateur). */
  async send(): Promise<void> {
    const json = this.snapshot();
    const name = `bilan-de-partie-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
        const { Share } = await import('@capacitor/share');
        const file = await Filesystem.writeFile({ path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
        await Share.share({ title: 'Mes données Bilan de partie', files: [file.uri], dialogTitle: 'Envoyer mes données' });
        return this.say('Fichier prêt : sur l’autre appareil, choisis « Fusionner un fichier ».');
      }
      const f = new File([json], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], title: 'Mes données Bilan de partie' });
        return;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError' || /cancel/i.test((e as Error).message ?? '')) return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.say('Fichier téléchargé : sur l’autre appareil, choisis « Fusionner un fichier ».');
  }

  async onFile(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    if (f) this.merge(await f.text());
    input.value = '';
  }

  /** Fusionne des données venues d'un autre appareil avec celles de cet appareil, puis recharge l'appli. */
  merge(raw: string): void {
    let parsed: { app?: string; data?: Record<string, unknown> };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return this.say('Ce texte n’est pas une sauvegarde valide.', true);
    }
    const data = Object.fromEntries(
      Object.entries(parsed?.data ?? {}).filter(([k, v]) => k.startsWith(PREFIX) && typeof v === 'string'),
    ) as Record<string, string>;
    if (parsed?.app !== 'chess-review' || !Object.keys(data).length) return this.say('Aucune donnée de l’appli dans ce fichier.', true);
    let changed: number;
    try {
      changed = mergeInto(localStorage, data);
    } catch {
      return this.say('Stockage plein : fusion incomplète.', true);
    }
    if (!changed) return this.say('Déjà à jour : rien de nouveau dans ce fichier.');
    this.say(`Données fusionnées (${changed} élément${changed > 1 ? 's' : ''} mis à jour). Rechargement…`);
    setTimeout(() => location.reload(), 900);
  }

  private say(msg: string, err = false): void {
    this.message.set(msg);
    this.failed.set(err);
  }
}
