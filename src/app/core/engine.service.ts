import { Injectable, signal } from '@angular/core';
import { PositionEval } from './models';

interface Job {
  fen: string;
  depth: number;
  multiPv: number;
  movetime: number;
  /** Coups autorisés (UCI `searchmoves`) : sert à évaluer la meilleure alternative à un coup. */
  searchMoves?: string[];
  elo?: number;
  /** File de travail : un moteur reprend de préférence les positions de la même file (table de hachage réutilisée). */
  lane?: string;
  signal?: AbortSignal;
  retries?: number;
  resolve: (e: PositionEval) => void;
  reject: (e: unknown) => void;
}

interface Slot {
  worker?: Worker;
  busy: boolean;
  multiPv: number;
  /** Force réduite en vigueur sur ce moteur (absente : pleine force). */
  elo?: number;
  lastLane?: string;
  /** Tâche en cours (pour la rejeter si le moteur plante). */
  job?: Job;
}

/** Options d'une évaluation. */
export interface EvalOptions {
  multiPv?: number;
  searchMoves?: string[];
  lane?: string;
  /** Force réduite (Elo de Stockfish, 1320 à 3190) : pour jouer contre lui, jamais pour analyser. */
  elo?: number;
  /** Passe devant les analyses en attente (exploration interactive). */
  priority?: boolean;
}

const WORKERS_KEY = 'chess-review:workers';
const abortError = () => new DOMException('Analyse annulée', 'AbortError');

function defaultWorkers(): number {
  const saved = parseInt(globalThis.localStorage?.getItem(WORKERS_KEY) ?? '', 10);
  if (saved >= 1 && saved <= 8) return saved;
  return Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
}

/**
 * Pilote un petit pool de Stockfish lite (WASM) dans des Web Workers, via le protocole UCI.
 * Les positions sont indépendantes : on les évalue en parallèle, chacune dans un moteur libre.
 * Les évaluations sont normalisées du point de vue des Blancs.
 * MultiPV 2 par défaut : la 2e meilleure ligne sert à repérer les coups uniques.
 */
@Injectable({ providedIn: 'root' })
export class EngineService {
  /** Nombre maximal de moteurs lancés en parallèle (1 à 8). */
  readonly maxWorkers = signal(defaultWorkers());

  private slots: Slot[] = [];
  private pending: Job[] = [];
  private enginePath?: Promise<string>;

  setMaxWorkers(n: number): void {
    const v = Math.max(1, Math.min(8, Math.round(n)));
    this.maxWorkers.set(v);
    try {
      localStorage.setItem(WORKERS_KEY, String(v));
    } catch {
      /* stockage indisponible */
    }
    this.pump();
  }

  /**
   * Évalue une position. `multiPv` = 1 est plus rapide ; 2 fournit en plus la 2e meilleure ligne (`secondCp`).
   * Chaque recherche est bornée en temps pour éviter les positions pathologiques.
   */
  evaluate(fen: string, depth: number, signal?: AbortSignal, multiPvOrOpts: number | EvalOptions = 2): Promise<PositionEval> {
    if (signal?.aborted) return Promise.reject(abortError());
    const opts: EvalOptions = typeof multiPvOrOpts === 'number' ? { multiPv: multiPvOrOpts } : multiPvOrOpts;
    return new Promise<PositionEval>((resolve, reject) => {
      const job: Job = {
        fen, depth, multiPv: opts.multiPv ?? 2, searchMoves: opts.searchMoves, lane: opts.lane, elo: opts.elo,
        movetime: depth >= 20 ? 15000 : depth >= 18 ? 10000 : depth >= 14 ? 5000 : 2500, signal, resolve, reject,
      };
      signal?.addEventListener(
        'abort',
        () => {
          const i = this.pending.indexOf(job);
          if (i >= 0) {
            this.pending.splice(i, 1);
            reject(abortError());
          }
        },
        { once: true },
      );
      if (opts.priority) this.pending.unshift(job);
      else this.pending.push(job);
      this.pump();
    });
  }

  /** Démarre un moteur à l'avance (chargement du WASM + NNUE) pour que la première analyse parte tout de suite. */
  warmup(): void {
    if (!this.slots.length) this.spawn();
  }

  // ---------- pool ----------
  private pump(): void {
    while (this.pending.length) {
      const free = this.slots.slice(0, this.maxWorkers()).filter((s) => !s.busy && s.worker);
      if (!free.length) {
        if (this.slots.length >= this.maxWorkers()) return;
        this.spawn();
        continue;
      }
      // Affinité : un moteur libre reprend la file qu'il traitait (sa table de hachage contient déjà
      // les positions voisines). Une tâche sans file (exploration, priorité) passe d'abord.
      let slot = free[0];
      let idx = 0;
      if (this.pending[0].lane) {
        for (const s of free) {
          const i = this.pending.findIndex((j) => !!j.lane && j.lane === s.lastLane);
          if (i >= 0) {
            slot = s;
            idx = i;
            break;
          }
        }
      }
      const [job] = this.pending.splice(idx, 1);
      this.run(slot, job);
    }
  }

  private path(): Promise<string> {
    return (this.enginePath ??= (async () => {
      const res = await fetch('assets/stockfish/engine.json');
      if (!res.ok) throw new Error('Moteur introuvable : lance "npm install" pour copier Stockfish dans assets/stockfish.');
      return ((await res.json()) as { js: string }).js;
    })());
  }

  private spawn(): void {
    const slot: Slot = { busy: true, multiPv: 2 };
    this.slots.push(slot);
    this.path()
      .then(async (js) => {
        const worker = new Worker(`assets/stockfish/${js}`);
        slot.worker = worker;
        // Un moteur peut planter (mémoire insuffisante sur mobile) : on le retire du pool et on relance la tâche.
        worker.addEventListener('error', () => this.crash(slot));
        // Garde-fou : un moteur qui ne répond pas au démarrage est abandonné (sinon l'analyse attendrait indéfiniment).
        await Promise.race([
          (async () => {
            await this.sendAndWait(worker, 'uci', 'uciok');
            worker.postMessage('setoption name MultiPV value 2');
            await this.sendAndWait(worker, 'isready', 'readyok');
          })(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Le moteur ne démarre pas.')), 30000)),
        ]);
        slot.busy = false;
        this.pump();
      })
      .catch((err) => {
        // (le moteur a pu être déjà retiré du pool par `crash`)
        const i = this.slots.indexOf(slot);
        if (i >= 0) this.slots.splice(i, 1);
        slot.worker?.terminate();
        this.enginePath = undefined;
        for (const job of this.pending.splice(0)) job.reject(err);
      });
  }

  private crash(slot: Slot): void {
    const i = this.slots.indexOf(slot);
    if (i < 0) return;
    this.slots.splice(i, 1);
    slot.worker?.terminate();
    const job = slot.job;
    slot.job = undefined;
    // Pool réduit d'un moteur pour éviter de replanter ; la tâche repart sur un autre (ou un nouveau) moteur.
    if (this.maxWorkers() > 1 && this.slots.length >= 1) this.maxWorkers.set(this.maxWorkers() - 1);
    if (job?.signal?.aborted) job.reject(abortError());
    else if (job) {
      job.retries = (job.retries ?? 0) + 1;
      if (job.retries > 2) job.reject(new Error('Le moteur a planté (mémoire insuffisante ?). Essaie avec moins de moteurs en parallèle.'));
      else this.pending.unshift(job);
    }
    this.pump();
  }

  private sendAndWait(worker: Worker, cmd: string, token: string): Promise<void> {
    return new Promise((resolve) => {
      const onMsg = (e: MessageEvent) => {
        if (String(e.data).startsWith(token)) {
          worker.removeEventListener('message', onMsg);
          resolve();
        }
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage(cmd);
    });
  }

  private run(slot: Slot, job: Job): void {
    const worker = slot.worker!;
    slot.busy = true;
    slot.job = job;
    if (job.lane) slot.lastLane = job.lane;
    if (job.multiPv !== slot.multiPv) {
      worker.postMessage(`setoption name MultiPV value ${job.multiPv}`);
      slot.multiPv = job.multiPv;
    }
    if (job.elo !== slot.elo) {
      worker.postMessage(`setoption name UCI_LimitStrength value ${!!job.elo}`);
      if (job.elo) worker.postMessage(`setoption name UCI_Elo value ${job.elo}`);
      slot.elo = job.elo;
    }

    const sign = job.fen.split(' ')[1] === 'w' ? 1 : -1;
    const lines = new Map<number, { cp: number; mate: number | null; pv: string[]; depth: number }>();
    let aborted = false;
    // Garde-fou : sans « bestmove » bien après le temps imparti, le moteur est considéré comme bloqué et remplacé.
    const watchdog = setTimeout(() => {
      if (slot.job !== job) return;
      worker.removeEventListener('message', onMsg);
      job.signal?.removeEventListener('abort', onAbort);
      this.crash(slot);
    }, job.movetime + 15000);

    const onAbort = () => {
      aborted = true;
      worker.postMessage('stop');
    };
    const onMsg = (e: MessageEvent) => {
      const line = String(e.data);
      if (line.startsWith('info') && line.includes(' score ') && !/bound/.test(line)) {
        const score = /score (cp|mate) (-?\d+)/.exec(line);
        if (!score) return;
        const k = parseInt(/ multipv (\d+)/.exec(line)?.[1] ?? '1', 10);
        const v = parseInt(score[2], 10);
        const reached = parseInt(/ depth (\d+)/.exec(line)?.[1] ?? '0', 10);
        const pv = (/ pv (.+)$/.exec(line)?.[1] ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 10);
        lines.set(
          k,
          score[1] === 'cp'
            ? { cp: v * sign, mate: null, pv, depth: reached }
            : { cp: (v > 0 ? 10000 : -10000) * sign, mate: v * sign, pv, depth: reached },
        );
      } else if (line.startsWith('bestmove')) {
        clearTimeout(watchdog);
        worker.removeEventListener('message', onMsg);
        job.signal?.removeEventListener('abort', onAbort);
        slot.busy = false;
        slot.job = undefined;
        if (aborted) job.reject(abortError());
        else {
          const m = /^bestmove (\S+)/.exec(line);
          const first = lines.get(1);
          job.resolve({
            cp: first?.cp ?? 0,
            mate: first?.mate ?? null,
            bestMove: m && m[1] !== '(none)' ? m[1] : '',
            depth: first?.depth,
            pv: first?.pv ?? [],
            secondCp: lines.get(2)?.cp ?? null,
            lines: job.multiPv > 2 ? [...lines.entries()].sort((x, y) => x[0] - y[0]).map(([, l]) => ({ cp: l.cp, mate: l.mate, pv: l.pv })) : undefined,
          });
        }
        // Différé : laisse la file qui vient d'être servie soumettre sa position suivante,
        // pour qu'elle retombe sur ce moteur (affinité) plutôt que sur une autre file en attente.
        setTimeout(() => this.pump(), 0);
      }
    };

    worker.addEventListener('message', onMsg);
    job.signal?.addEventListener('abort', onAbort);
    worker.postMessage(`position fen ${job.fen}`);
    const only = job.searchMoves?.length ? ` searchmoves ${job.searchMoves.join(' ')}` : '';
    worker.postMessage(`go depth ${job.depth} movetime ${job.movetime}${only}`);
  }
}
