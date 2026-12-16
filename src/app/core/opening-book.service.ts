import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface OpeningEntry {
  eco: string;
  name: string;
  family: string;
  variation: string;
  ucis: string[];
  pos: string; // position finale (FEN sans compteurs), pour reconnaître l'ouverture d'une partie
}

export interface Family {
  name: string;
  count: number;
  eco: string; // plage ECO, ex. « B20–B99 »
  suggested: 'w' | 'b'; // camp qui « joue » généralement cette ouverture
}

/** Nœud de l'arbre d'une famille : une position atteinte par une suite de coups du livre. */
export interface BookNode {
  uci: string;
  path: string; // coups UCI depuis le début, séparés par des espaces
  depth: number; // demi-coups joués
  weight: number; // nombre de lignes nommées passant par ce nœud (proxy d'importance)
  name?: string;
  eco?: string;
  label: string; // nom de la ligne la plus représentative à partir de ce nœud
  children: BookNode[]; // triés par poids décroissant
}

interface Tree {
  root: BookNode;
  index: Map<string, BookNode>;
}

type Row = [string, string, string, string];

const STATS_KEY = 'chess-review:openings:stats:v1';

/**
 * Livre d'ouvertures : noms ECO et lignes de la base lichess-org/chess-openings (CC0).
 * Chaque famille (ex. « Sicilian Defense ») devient un arbre de coups pour étudier et s'entraîner.
 */
@Injectable({ providedIn: 'root' })
export class OpeningBookService {
  private http = inject(HttpClient);

  readonly ready = signal(false);
  readonly failed = signal(false);
  readonly families = signal<Family[]>([]);

  private entries: OpeningEntry[] = [];
  private byFamily = new Map<string, OpeningEntry[]>();
  private byPos = new Map<string, OpeningEntry>();
  private trees = new Map<string, Tree>();
  private loading?: Promise<void>;

  load(): Promise<void> {
    return (this.loading ??= this.fetchData());
  }

  private async fetchData(): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<{ openings: Row[] }>('assets/openings.json'));
      for (const [eco, name, line, pos] of data.openings) {
        const [family, ...rest] = name.split(':');
        const entry: OpeningEntry = {
          eco, name, family: family.trim(), variation: rest.join(':').trim(), ucis: line.split(' ').filter(Boolean), pos,
        };
        this.entries.push(entry);
        const list = this.byFamily.get(entry.family) ?? [];
        list.push(entry);
        this.byFamily.set(entry.family, list);
        const known = this.byPos.get(pos);
        if (!known || entry.name.length > known.name.length) this.byPos.set(pos, entry);
      }
      this.families.set(
        [...this.byFamily.entries()]
          .map(([name, list]): Family => {
            const ecos = list.map((e) => e.eco).sort();
            return {
              name,
              count: list.length,
              eco: ecos[0] === ecos[ecos.length - 1] ? ecos[0] : `${ecos[0]}–${ecos[ecos.length - 1]}`,
              suggested: /defen[cs]e|declined/i.test(name) ? 'b' : 'w',
            };
          })
          .sort((a, b) => b.count - a.count),
      );
      this.ready.set(true);
    } catch {
      this.failed.set(true);
      this.loading = undefined;
    }
  }

  /** Ouverture reconnue pour une partie : dernière position (la plus avancée) qui porte un nom. */
  identify(fens: string[]): { entry: OpeningEntry; ply: number } | null {
    for (let i = Math.min(fens.length - 1, 40); i >= 1; i--) {
      const entry = this.byPos.get(fens[i].split(' ').slice(0, 3).join(' '));
      if (entry) return { entry, ply: i };
    }
    return null;
  }

  entriesOf(family: string): OpeningEntry[] {
    return this.byFamily.get(family) ?? [];
  }

  tree(family: string): BookNode {
    return this.treeOf(family).root;
  }

  /** Les lignes nommées les plus importantes d'une famille (celles qui portent le plus de sous-variantes). */
  mainLines(family: string, limit = 25): { entry: OpeningEntry; weight: number }[] {
    const { index } = this.treeOf(family);
    return this.entriesOf(family)
      .map((entry) => ({ entry, weight: index.get(entry.ucis.join(' '))?.weight ?? 0 }))
      .filter((x) => x.entry.ucis.length >= 2)
      .sort((a, b) => b.weight - a.weight || a.entry.ucis.length - b.entry.ucis.length)
      .slice(0, limit);
  }

  nodeAt(family: string, path: string[]): BookNode | null {
    return this.treeOf(family).index.get(path.join(' ')) ?? (path.length === 0 ? this.tree(family) : null);
  }

  private treeOf(family: string): Tree {
    let tree = this.trees.get(family);
    if (!tree) {
      tree = this.build(this.entriesOf(family));
      this.trees.set(family, tree);
    }
    return tree;
  }

  private build(entries: OpeningEntry[]): Tree {
    const root: BookNode = { uci: '', path: '', depth: 0, weight: 0, label: '', children: [] };
    const index = new Map<string, BookNode>();
    for (const e of entries) {
      let node = root;
      let path = '';
      root.weight++;
      for (const uci of e.ucis) {
        path = path ? `${path} ${uci}` : uci;
        let child = index.get(path);
        if (!child) {
          child = { uci, path, depth: node.depth + 1, weight: 0, label: '', children: [] };
          node.children.push(child);
          index.set(path, child);
        }
        child.weight++;
        node = child;
      }
      node.name ??= e.name;
      node.eco ??= e.eco;
    }
    const finish = (n: BookNode): void => {
      n.children.sort((a, b) => b.weight - a.weight);
      n.children.forEach(finish);
      n.label = n.name ?? n.children[0]?.label ?? '';
    };
    finish(root);
    return { root, index };
  }

  // ---------- statistiques d'entraînement (points faibles) ----------
  private readStats(): Record<string, Record<string, number>> {
    try {
      return JSON.parse(localStorage.getItem(STATS_KEY) ?? '{}');
    } catch {
      return {};
    }
  }

  private writeStats(all: Record<string, Record<string, number>>): void {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(all));
    } catch {
      /* stockage indisponible */
    }
  }

  /** Erreurs (nette de réussites) enregistrées pour les positions d'un camp d'une famille. */
  stats(key: string): Record<string, number> {
    return this.readStats()[key] ?? {};
  }

  recordMiss(key: string, path: string): void {
    const all = this.readStats();
    const s = (all[key] ??= {});
    s[path] = (s[path] ?? 0) + 1;
    this.writeStats(all);
  }

  recordHit(key: string, path: string): void {
    const all = this.readStats();
    const s = all[key];
    if (!s?.[path]) return;
    s[path] = Math.max(0, s[path] - 1);
    if (!s[path]) delete s[path];
    this.writeStats(all);
  }
}
