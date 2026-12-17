import { Injectable, signal } from '@angular/core';

/**
 * Cache des analyses dans IndexedDB : beaucoup plus de place que localStorage (quelques Mo), donc des milliers de
 * parties gardées au lieu de 100. Les clés et la taille de chaque analyse sont gardées en mémoire (chargées au
 * démarrage) pour répondre tout de suite à « cette partie est-elle analysée ? ».
 * Sans IndexedDB (navigateur restreint, tests), tout reste en mémoire pour la session.
 */
const DB = 'chess-review';
const DATA = 'evals';
const META = 'evals-meta';
/** Garde-fou : au-delà, les analyses les moins récemment ouvertes sont libérées. */
export const MAX_GAMES = 5000;
const LEGACY_PREFIX = 'chess-review:evals:';

interface Meta { key: string; size: number; t: number }

@Injectable({ providedIn: 'root' })
export class EvalStore {
  private meta = new Map<string, Meta>();
  private memory = new Map<string, string>(); // repli sans IndexedDB
  private db: Promise<IDBDatabase | null>;
  /** Incrémenté à chaque changement (chargement initial compris) : à lire dans un computed pour se mettre à jour. */
  version = signal(0);
  readonly ready: Promise<void>;

  constructor() {
    this.db = this.open();
    this.ready = this.db.then(async (db) => {
      if (db) {
        const all = await req<Meta[]>(db.transaction(META).objectStore(META).getAll()).catch(() => []);
        for (const m of all) this.meta.set(m.key, m);
      }
      await this.migrateLegacy();
      this.version.update((v) => v + 1);
    });
  }

  has(key: string): boolean {
    return this.meta.has(key);
  }

  keys(): string[] {
    return [...this.meta.keys()];
  }

  usage(): { bytes: number; games: number } {
    let bytes = 0;
    for (const m of this.meta.values()) bytes += m.size;
    return { bytes, games: this.meta.size };
  }

  async get(key: string): Promise<string | null> {
    await this.ready;
    if (!this.meta.has(key)) return null;
    const db = await this.db;
    const raw = db ? await req<string | undefined>(db.transaction(DATA).objectStore(DATA).get(key)).catch(() => undefined) : this.memory.get(key);
    if (raw == null) return null;
    this.touch(key);
    return raw;
  }

  async put(key: string, value: string): Promise<void> {
    const m: Meta = { key, size: (key.length + value.length) * 2, t: Date.now() };
    this.meta.set(key, m);
    const evicted = this.evict();
    this.version.update((v) => v + 1);
    const db = await this.db;
    if (!db) {
      this.memory.set(key, value);
      for (const k of evicted) this.memory.delete(k);
      return;
    }
    await done(db, (tx) => {
      tx.objectStore(DATA).put(value, key);
      tx.objectStore(META).put(m);
      for (const k of evicted) {
        tx.objectStore(DATA).delete(k);
        tx.objectStore(META).delete(k);
      }
    }).catch(() => {
      this.meta.delete(key); // stockage plein ou refusé : pas de cache pour cette partie
    });
  }

  async clear(): Promise<void> {
    this.meta.clear();
    this.memory.clear();
    this.version.update((v) => v + 1);
    const db = await this.db;
    if (db) await done(db, (tx) => { tx.objectStore(DATA).clear(); tx.objectStore(META).clear(); }).catch(() => {});
  }

  /** Date d'utilisation mise à jour (sans attendre) : les analyses rouvertes sont gardées en priorité. */
  private touch(key: string): void {
    const m = this.meta.get(key);
    if (!m) return;
    m.t = Date.now();
    this.db.then((db) => db && done(db, (tx) => tx.objectStore(META).put(m))).catch(() => {});
  }

  private evict(): string[] {
    if (this.meta.size <= MAX_GAMES) return [];
    const old = [...this.meta.values()].sort((a, b) => a.t - b.t).slice(0, this.meta.size - MAX_GAMES).map((m) => m.key);
    for (const k of old) this.meta.delete(k);
    return old;
  }

  private open(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => {
          r.result.createObjectStore(DATA);
          r.result.createObjectStore(META, { keyPath: 'key' });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve(null);
        r.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  /** Reprend une seule fois les analyses de l'ancien cache (localStorage), puis libère cette place. */
  private async migrateLegacy(): Promise<void> {
    let entries: [string, string][] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(LEGACY_PREFIX) && k !== LEGACY_PREFIX + 'index') entries.push([k, localStorage.getItem(k) ?? '']);
      }
    } catch {
      return;
    }
    if (!entries.length) return;
    entries = entries.filter(([, v]) => v);
    for (const [k, v] of entries) {
      const key = k.slice(LEGACY_PREFIX.length); // « v3:<profondeur>:<id> »
      if (!this.meta.has(key)) await this.put(key, v);
    }
    try {
      for (const [k] of entries) localStorage.removeItem(k);
      localStorage.removeItem(LEGACY_PREFIX + 'index');
    } catch {
      /* tant pis */
    }
  }
}

function req<T>(r: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => reject(r.error);
  });
}

function done(db: IDBDatabase, fill: (tx: IDBTransaction) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([DATA, META], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    fill(tx);
  });
}
