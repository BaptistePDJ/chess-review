import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ChessComGame, outcomeFor } from './models';

@Injectable({ providedIn: 'root' })
export class ChessComService {
  private http = inject(HttpClient);
  private base = 'https://api.chess.com/pub/player';

  /** Parties des `months` derniers mois d'archives (en sautant les `skip` plus récents), les plus récentes d'abord. */
  async recentGames(username: string, months = 2, skip = 0): Promise<ChessComGame[]> {
    const archives = await this.archives(username);
    const urls = archives.slice(0, archives.length - skip).slice(-months).reverse();
    const pages = await Promise.all(urls.map((u) => firstValueFrom(this.http.get<{ games: ChessComGame[] }>(u))));
    return pages
      .flatMap((p) => p.games)
      .filter((g) => !!g.pgn && g.rules === 'chess')
      .sort((a, b) => b.end_time - a.end_time);
  }

  /** Nombre de mois d'archives disponibles. */
  async archiveCount(username: string): Promise<number> {
    return (await this.archives(username)).length;
  }

  private archiveCache = new Map<string, Promise<string[]>>();
  private archives(username: string): Promise<string[]> {
    let p = this.archiveCache.get(username);
    if (!p) {
      p = firstValueFrom(
        this.http.get<{ archives: string[] }>(`${this.base}/${encodeURIComponent(username)}/games/archives`),
      ).then((r) => r.archives);
      p.catch(() => this.archiveCache.delete(username));
      this.archiveCache.set(username, p);
    }
    return p;
  }

  /** Les `count` dernières défaites (parties d'échecs standard), en remontant les archives mois par mois. */
  async recentLosses(username: string, count: number, maxMonths = 6): Promise<ChessComGame[]> {
    const { archives } = await firstValueFrom(
      this.http.get<{ archives: string[] }>(`${this.base}/${encodeURIComponent(username)}/games/archives`),
    );
    const losses: ChessComGame[] = [];
    for (const url of archives.slice(-maxMonths).reverse()) {
      const { games } = await firstValueFrom(this.http.get<{ games: ChessComGame[] }>(url));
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
