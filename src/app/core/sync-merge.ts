import type { OtbGame } from './otb-games.service';
import type { SavedPosition } from './saved-positions.service';

/**
 * Fusion de deux sauvegardes (synchronisation entre appareils sans serveur) : rien n'est perdu d'un côté ni de l'autre.
 * Les données de progression sont réunies ; les réglages de l'appareil restent ceux de l'appareil.
 */
const PREFIX = 'chess-review:';
/** Caches recalculables : jamais sauvegardés ni fusionnés. */
export const SKIP = [/^chess-review:evals:/, /^chess-review:games:/];

type Json = unknown;

function parse(s: string | null): Json {
  if (s == null) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

/** Union de deux listes par identifiant ; `pick` choisit entre deux versions d'un même élément. */
function unionBy<T>(a: T[], b: T[], id: (x: T) => string, pick: (x: T, y: T) => T): T[] {
  const map = new Map<string, T>();
  for (const x of a) map.set(id(x), x);
  for (const y of b) {
    const k = id(y);
    const x = map.get(k);
    map.set(k, x === undefined ? y : pick(x, y));
  }
  return [...map.values()];
}

/** Maximum feuille à feuille de deux objets de nombres (imbriqués). */
function maxDeep(a: Json, b: Json): Json {
  if (typeof a === 'number' && typeof b === 'number') return Math.max(a, b);
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const out: Record<string, Json> = { ...(a as Record<string, Json>) };
    for (const [k, v] of Object.entries(b as Record<string, Json>)) out[k] = k in out ? maxDeep(out[k], v) : v;
    return out;
  }
  return a ?? b;
}

interface Stat { id: string; user: string; date: number; depth?: number }
interface Problem { id: string; box?: number; due?: number }

/** Valeur fusionnée d'une clé (null : garder la valeur locale telle quelle). */
export function mergeEntry(key: string, local: string | null, incoming: string): string | null {
  if (local == null) return incoming;
  if (local === incoming) return null;
  const a = parse(local);
  const b = parse(incoming);
  if (a === undefined || b === undefined) return null;
  const name = key.slice(PREFIX.length);

  if (name === 'stats:v1' && Array.isArray(a) && Array.isArray(b)) {
    const all = unionBy(a as Stat[], b as Stat[], (s) => `${s.id}|${s.user}`, (x, y) => ((y.depth ?? 0) > (x.depth ?? 0) ? y : x));
    return JSON.stringify(all.sort((x, y) => x.date - y.date).slice(-2000));
  }
  if (name.startsWith('training:missed:') && Array.isArray(a) && Array.isArray(b)) {
    // Même problème des deux côtés : on garde la révision la plus avancée.
    const later = (x: Problem, y: Problem) => ((y.box ?? 0) > (x.box ?? 0) || ((y.box ?? 0) === (x.box ?? 0) && (y.due ?? 0) > (x.due ?? 0)) ? y : x);
    return JSON.stringify(unionBy(a as Problem[], b as Problem[], (p) => p.id, later));
  }
  if (name === 'positions' && Array.isArray(a) && Array.isArray(b)) {
    const all = unionBy(a as SavedPosition[], b as SavedPosition[], (p) => p.fen, (x) => x);
    return JSON.stringify(all.sort((x, y) => y.date - x.date).slice(0, 200));
  }
  if (name === 'otb-games' && Array.isArray(a) && Array.isArray(b)) {
    // Même partie des deux côtés : la dernière version modifiée.
    const all = unionBy(a as OtbGame[], b as OtbGame[], (g) => g.id, (x, y) => (y.updated > x.updated ? y : x));
    return JSON.stringify(all.sort((x, y) => y.date.localeCompare(x.date) || y.updated - x.updated).slice(0, 500));
  }
  if (name === 'endgames' && isObj(a) && isObj(b)) {
    const out: Record<string, boolean> = { ...(a as Record<string, boolean>) };
    for (const [k, v] of Object.entries(b as Record<string, boolean>)) out[k] = !!out[k] || !!v;
    return JSON.stringify(out);
  }
  if ((name === 'streak' || name === 'openings:stats:v1') && isObj(a) && isObj(b)) return JSON.stringify(maxDeep(a, b));
  if (name.startsWith('elo-calib:') && isObj(a) && isObj(b)) {
    const merged = { ...(b as object), ...(a as object) } as Record<string, Json>;
    const keys = Object.keys(merged);
    for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete merged[k];
    return JSON.stringify(merged);
  }
  // Réglages, caches d'entraînement et le reste : la valeur de cet appareil est gardée.
  return null;
}

function isObj(x: Json): boolean {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/** Fusionne une sauvegarde dans un stockage ; renvoie le nombre de clés modifiées. */
export function mergeInto(store: Pick<Storage, 'getItem' | 'setItem'>, data: Record<string, string>): number {
  let changed = 0;
  for (const [k, v] of Object.entries(data)) {
    if (!k.startsWith(PREFIX) || typeof v !== 'string' || SKIP.some((r) => r.test(k))) continue;
    const next = mergeEntry(k, store.getItem(k), v);
    if (next != null && next !== store.getItem(k)) {
      store.setItem(k, next);
      changed++;
    }
  }
  return changed;
}
