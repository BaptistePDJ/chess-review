import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { LICHESS, lichessGamesFromPgn, monthWindows } from './lichess';
import { ChessComGame, outcomeFor } from './models';

export type GameSource = 'chesscom' | 'lichess';
const SOURCE_KEY = 'chess-review:source';

/**
 * Parties en ligne du joueur : chess.com (archives mensuelles) ou Lichess (export PGN, découpé en mois pour garder le
 * même fonctionnement : chargement par mois, « plus anciennes », cache sur le téléphone).
 */
@Injectable({ providedIn: 'root' })
export class ChessComService {
  private http = inject(HttpClient);
  private base = 'https://api.chess.com/pub/player';
  source = signal<GameSource>(readSource());
  /** Nom du site affiché (« chess.com » ou « Lichess »). */
  siteName(): string {
    return this.source() === 'lichess' ? 'Lichess' : 'chess.com';
  }

  setSource(s: GameSource): void {
    this.source.set(s);
    try {
      localStorage.setItem(SOURCE_KEY, s);
    } catch {
      /* stockage indisponible */
    }
  }

  /** Parties des `months` derniers mois d'archives (en sautant les `skip` plus récents), les plus récentes d'abord. */
  async recentGames(username: string, months = 2, skip = 0): Promise<ChessComGame[]> {
    const archives = await this.archives(username);
    const urls = archives.slice(0, archives.length - skip).slice(-months).reverse();
    const pages: ChessComGame[][] = [];
    // Lichess demande des requêtes l'une après l'autre ; chess.com accepte le parallèle.
    if (this.source() === 'lichess') for (const u of urls) pages.push(await this.page(u));
    else pages.push(...(await Promise.all(urls.map((u) => this.page(u)))));
    return pages
      .flat()
      .filter((g) => !!g.pgn && g.rules === 'chess')
      .sort((a, b) => b.end_time - a.end_time);
  }

  /**
   * Parties récentes d'un adversaire à étudier : remonte les archives par tranches de 3 mois jusqu'à en avoir `enough`
   * (un an au plus), et n'en garde que les `max` plus récentes.
   */
  async scoutingGames(username: string, enough = 120, max = 300): Promise<ChessComGame[]> {
    const available = Math.min(12, await this.archiveCount(username));
    const games: ChessComGame[] = [];
    for (let skip = 0; skip < available && games.length < enough; skip += 3) {
      games.push(...(await this.recentGames(username, Math.min(3, available - skip), skip)));
    }
    return games.slice(0, max);
  }

  /** Dernières parties enregistrées sur le téléphone (affichage instantané au lancement, et hors ligne). */
  cachedGames(username: string): ChessComGame[] {
    try {
      return JSON.parse(localStorage.getItem(this.cacheKey(username)) ?? '[]');
    } catch {
      return [];
    }
  }

  saveGames(username: string, games: ChessComGame[]): void {
    const slim = games.slice(0, 120).map(({ url, pgn, rules, time_class, time_control, end_time, rated, white, black, accuracies }) =>
      ({ url, pgn, rules, time_class, time_control, end_time, rated, white, black, accuracies }));
    try {
      localStorage.setItem(this.cacheKey(username), JSON.stringify(slim));
    } catch {
      // Stockage plein : on garde au moins les 40 plus récentes.
      try { localStorage.setItem(this.cacheKey(username), JSON.stringify(slim.slice(0, 40))); } catch { /* tant pis */ }
    }
  }

  private cacheKey(username: string): string {
    return `chess-review:games:${this.source() === 'lichess' ? 'lichess:' : ''}${username.toLowerCase()}`;
  }

  /** Parties d'un mois d'archives (URL chess.com, ou « lichess:<pseudo>:<début>:<fin> »). */
  private async page(url: string): Promise<ChessComGame[]> {
    if (!url.startsWith('lichess:')) return (await firstValueFrom(this.http.get<{ games: ChessComGame[] }>(url))).games;
    const [, user, since, until] = url.split(':');
    const q = `since=${since}&until=${until}&clocks=true&opening=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
    const text = await firstValueFrom(this.http.get(`${LICHESS}/api/games/user/${encodeURIComponent(user)}?${q}`, { responseType: 'text' }));
    return lichessGamesFromPgn(text);
  }

  /** Nombre de mois d'archives disponibles. */
  async archiveCount(username: string): Promise<number> {
    return (await this.archives(username)).length;
  }

  private archiveCache = new Map<string, Promise<string[]>>();
  /** Actualisation demandée : la liste des mois d'archives est relue (un nouveau mois a pu commencer). */
  forgetArchives(username: string): void {
    this.archiveCache.delete(`${this.source()}:${username}`);
  }

  private archives(username: string): Promise<string[]> {
    const key = `${this.source()}:${username}`;
    let p = this.archiveCache.get(key);
    if (!p) {
      p = this.source() === 'lichess'
        ? firstValueFrom(this.http.get<{ createdAt: number }>(`${LICHESS}/api/user/${encodeURIComponent(username)}`)).then((u) =>
            monthWindows(u.createdAt).map(([a, b]) => `lichess:${username}:${a}:${b}`))
        : firstValueFrom(
            this.http.get<{ archives: string[] }>(`${this.base}/${encodeURIComponent(username)}/games/archives`),
          ).then((r) => r.archives);
      p.catch(() => this.archiveCache.delete(key));
      this.archiveCache.set(key, p);
    }
    return p;
  }

  /** Les `count` dernières défaites (parties d'échecs standard), en remontant les archives mois par mois. */
  async recentLosses(username: string, count: number, maxMonths = 6): Promise<ChessComGame[]> {
    const archives = await this.archives(username);
    const losses: ChessComGame[] = [];
    for (const url of archives.slice(-maxMonths).reverse()) {
      const games = await this.page(url);
      losses.push(
        ...games
          .filter((g) => !!g.pgn && g.rules === 'chess' && outcomeFor(g, username) === 'loss')
          .sort((a, b) => b.end_time - a.end_time),
      );
      if (losses.length >= count) break;
    }
    return losses.slice(0, count);
  }
}

function readSource(): GameSource {
  try {
    return localStorage.getItem(SOURCE_KEY) === 'lichess' ? 'lichess' : 'chesscom';
  } catch {
    return 'chesscom';
  }
}
