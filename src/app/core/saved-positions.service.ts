import { Injectable, signal } from '@angular/core';
import { ChessComGame, Side } from './models';

const KEY = 'chess-review:positions';
const MAX = 200;

export interface SavedPosition {
  /** Position complète (trait et roques compris) : sert d'identifiant. */
  fen: string;
  name: string;
  /** Date d'enregistrement (ms). */
  date: number;
  /** Camp affiché en bas. */
  bottom: Side;
}

/** Positions enregistrées depuis un scan (ou placées à la main), de la plus récente à la plus ancienne. */
@Injectable({ providedIn: 'root' })
export class SavedPositionsService {
  readonly list = signal<SavedPosition[]>(this.read());

  has(fen: string): boolean {
    return this.list().some((p) => p.fen === fen);
  }

  /** Faux si le stockage du téléphone est plein. */
  save(p: SavedPosition): boolean {
    return this.write([p, ...this.list().filter((x) => x.fen !== p.fen)].slice(0, MAX));
  }

  rename(fen: string, name: string): void {
    this.write(this.list().map((p) => (p.fen === fen ? { ...p, name: name.trim() || p.name } : p)));
  }

  remove(fen: string): void {
    this.write(this.list().filter((p) => p.fen !== fen));
  }

  private write(list: SavedPosition[]): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      return false;
    }
    this.list.set(list);
    return true;
  }

  private read(): SavedPosition[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(v) ? (v as SavedPosition[]) : [];
    } catch {
      return [];
    }
  }
}

export const POSITION = 'position';

/** Présente une position seule comme une partie sans coup : le bilan sait alors l'analyser et l'explorer. */
export function positionGame(fen: string): ChessComGame {
  return {
    url: `position:${fen}`,
    pgn: `[SetUp "1"]\n[FEN "${fen}"]\n\n*`,
    rules: 'chess', time_class: POSITION, time_control: '-', end_time: Math.floor(Date.now() / 1000), rated: false,
    white: { username: 'Blancs', rating: 0, result: 'unknown' },
    black: { username: 'Noirs', rating: 0, result: 'unknown' },
  };
}
