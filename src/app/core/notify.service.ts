import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const KEY = 'chess-review:notify';

/**
 * Notifications « bilan prêt » : envoyées seulement quand l'appli est en arrière-plan (tu as changé d'appli pendant
 * une pré-analyse, une analyse en série ou une recherche d'exercices). Toucher la notification rouvre la partie.
 * Sur Android : plugin Capacitor de notifications locales ; dans un navigateur : API Notification.
 */
@Injectable({ providedIn: 'root' })
export class NotifyService {
  enabled = signal(this.read());
  /** URL de la partie à ouvrir (notification touchée) ; '' pour un simple retour dans l'appli. */
  opened = signal<{ url: string; tab?: string } | null>(null);
  private nextId = 1;
  private listening = false;

  setEnabled(on: boolean): void {
    this.enabled.set(on);
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      /* stockage indisponible */
    }
    if (on) void this.askPermission();
  }

  /** Demande l'autorisation (à appeler suite à un geste : lancement d'une analyse, réglage activé). */
  async askPermission(): Promise<boolean> {
    if (!this.enabled()) return false;
    try {
      if (Capacitor.isNativePlatform()) {
        const { LocalNotifications } = await import('@capacitor/local-notifications');
        this.listen(LocalNotifications);
        let p = await LocalNotifications.checkPermissions();
        if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LocalNotifications.requestPermissions();
        return p.display === 'granted';
      }
      if (typeof Notification === 'undefined') return false;
      if (Notification.permission === 'default') return (await Notification.requestPermission()) === 'granted';
      return Notification.permission === 'granted';
    } catch {
      return false;
    }
  }

  /** Branche l'ouverture d'une partie au toucher des notifications (au démarrage, sur Android). */
  async init(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      this.listen(LocalNotifications);
    } catch {
      /* plugin absent */
    }
  }

  /** Envoie la notification si l'appli n'est pas à l'écran (sinon le résultat est déjà visible). */
  async send(title: string, body: string, extra: { url?: string; tab?: string } = {}): Promise<void> {
    if (!this.enabled() || !document.hidden) return;
    try {
      if (Capacitor.isNativePlatform()) {
        const { LocalNotifications } = await import('@capacitor/local-notifications');
        const p = await LocalNotifications.checkPermissions();
        if (p.display !== 'granted') return;
        await LocalNotifications.schedule({ notifications: [{ id: this.nextId++, title, body, extra }] });
        return;
      }
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const n = new Notification(title, { body, tag: extra.url ?? title });
      n.onclick = () => {
        window.focus();
        this.opened.set({ url: extra.url ?? '', tab: extra.tab });
        n.close();
      };
    } catch {
      /* notification refusée : rien à faire */
    }
  }

  private listen(plugin: typeof import('@capacitor/local-notifications').LocalNotifications): void {
    if (this.listening) return;
    this.listening = true;
    void plugin.addListener('localNotificationActionPerformed', (a) => {
      const extra = (a.notification.extra ?? {}) as { url?: string; tab?: string };
      this.opened.set({ url: extra.url ?? '', tab: extra.tab });
    });
  }

  private read(): boolean {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true;
    }
  }
}
