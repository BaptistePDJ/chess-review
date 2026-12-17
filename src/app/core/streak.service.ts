import { Injectable, computed, signal } from '@angular/core';

const KEY = 'chess-review:streak';
const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Exercices réussis par jour (problèmes, problème du jour, « retrouve un meilleur coup ») et série de jours consécutifs. */
@Injectable({ providedIn: 'root' })
export class StreakService {
  /** Nombre d'exercices réussis par jour (AAAA-MM-JJ), 60 derniers jours actifs. */
  private readonly days = signal<Record<string, number>>(this.read());

  readonly today = computed(() => this.days()[dayOf()] ?? 0);

  /** Jours consécutifs avec au moins un exercice réussi, jusqu'à aujourd'hui (ou hier si rien encore aujourd'hui). */
  readonly streak = computed(() => {
    const days = this.days();
    const d = new Date();
    if (!days[dayOf(d)]) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days[dayOf(d)]) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  });

  private counted = new Set<string>();

  /** Un exercice réussi ; `id` évite de compter deux fois le même dans la journée (problème du jour rejoué…). */
  solved(id?: string): void {
    const key = dayOf();
    if (id) {
      if (this.counted.has(`${key}|${id}`)) return;
      this.counted.add(`${key}|${id}`);
    }
    const next = { ...this.days(), [key]: (this.days()[key] ?? 0) + 1 };
    const keep = Object.keys(next).sort().slice(-60);
    const trimmed = Object.fromEntries(keep.map((k) => [k, next[k]]));
    this.days.set(trimmed);
    try {
      localStorage.setItem(KEY, JSON.stringify(trimmed));
    } catch {
      /* stockage indisponible */
    }
  }

  private read(): Record<string, number> {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  }
}
