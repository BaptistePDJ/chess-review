import { Injectable, signal } from '@angular/core';

const DEPTH_KEY = 'chess-review:depth';

/** Qualités d'analyse proposées (profondeur Stockfish). */
export const DEPTH_CHOICES: { value: number; label: string }[] = [
  { value: 12, label: 'Rapide (12)' },
  { value: 14, label: 'Équilibrée (14)' },
  { value: 16, label: 'Précise (16)' },
  { value: 18, label: 'Très précise (18) — proche de chess.com' },
  { value: 20, label: 'Maximale (20) — lent' },
];

const DEFAULT_DEPTH = 16;

function savedDepth(): number {
  const v = parseInt(globalThis.localStorage?.getItem(DEPTH_KEY) ?? '', 10);
  return DEPTH_CHOICES.some((c) => c.value === v) ? v : DEFAULT_DEPTH;
}

/** Préférences de l'application, conservées entre les sessions. */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  /** Profondeur d'analyse utilisée par défaut pour le bilan des parties. */
  readonly depth = signal(savedDepth());

  setDepth(n: number): void {
    const v = DEPTH_CHOICES.some((c) => c.value === n) ? n : DEFAULT_DEPTH;
    this.depth.set(v);
    try {
      localStorage.setItem(DEPTH_KEY, String(v));
    } catch {
      /* stockage indisponible */
    }
  }
}
