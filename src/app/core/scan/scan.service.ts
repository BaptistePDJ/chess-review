import { Injectable } from '@angular/core';
import type { InferenceSession } from 'onnxruntime-web/wasm';
import { DETECT, FINE, Pixels, Quad, WARP_H, WARP_W, cornersFromHeat, letterbox, toPlanes, warpBoard } from './geometry';
import { cornerDarkness, guessTurns, readGrid, softmax } from './position';

/** Photo prête à être lue. */
export interface Photo { pixels: Pixels; url: string }

export interface BoardRead {
  /** Pièces dans l'ordre de la photo (haut gauche → bas droit). */
  grid: string[];
  sure: number[];
  /** Quarts de tour antihoraires pour voir l'échiquier du côté des Blancs. */
  turns: number;
  turnsSure: boolean;
  /** Écran ou page de livre (vrai) ou échiquier réel (faux). */
  flat: boolean;
  /** Échiquier redressé (320×352). */
  board: Pixels;
}

/** Côté maximal de la photo gardée en mémoire : largement assez pour lire 64 cases. */
const MAX_SIDE = 1600;

/**
 * Reconnaissance d'un échiquier sur une photo. Tout se passe sur l'appareil : trois petits réseaux de neurones
 * (coins de l'échiquier, pièces, puis pièces de près si l'échiquier est réel) exécutés par onnxruntime-web, chargés au premier scan
 * seulement.
 */
@Injectable({ providedIn: 'root' })
export class ScanService {
  private sessions?: Promise<{ ort: typeof import('onnxruntime-web/wasm'); corners: InferenceSession; pieces: InferenceSession; real: InferenceSession }>;

  /** Charge les réseaux à l'avance (pendant que l'utilisateur prend sa photo). */
  warmup(): void {
    void this.load().catch(() => undefined);
  }

  private load() {
    return (this.sessions ??= (async () => {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = new URL('assets/ort/', document.baseURI).href;
      ort.env.wasm.numThreads = 1; // plusieurs fils exigent un contexte isolé que la WebView n'a pas
      const open = async (name: string) => {
        const res = await fetch(`assets/scan/${name}.onnx`);
        if (!res.ok) throw new Error('Fichiers de reconnaissance introuvables.');
        return ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'] });
      };
      const [corners, pieces, real] = [await open('corners'), await open('pieces'), await open('real')];
      return { ort, corners, pieces, real };
    })().catch((e) => {
      this.sessions = undefined; // nouvel essai possible
      throw e;
    }));
  }

  /** Ouvre une image (orientation de l'appareil photo appliquée) et la réduit. */
  async open(file: Blob): Promise<Photo> {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return { pixels: ctx.getImageData(0, 0, canvas.width, canvas.height), url: canvas.toDataURL('image/jpeg', 0.85) };
  }

  /** Cherche l'échiquier dans la photo ; null s'il n'y en a pas de net. */
  async findCorners(img: Pixels): Promise<{ quad: Quad; confidence: number } | null> {
    const { ort, corners } = await this.load();
    const { input, scale, dx, dy } = letterbox(img);
    const res = await corners.run({ image: new ort.Tensor('float32', input, [1, 3, DETECT, DETECT]) });
    const found = cornersFromHeat(res['maps'].data as Float32Array);
    if (!found) return null;
    const back = (v: number, d: number, max: number) => Math.min(max, Math.max(0, (v - d) / scale));
    return {
      confidence: found.confidence,
      quad: found.quad.map((p) => ({ x: back(p.x, dx, img.width), y: back(p.y, dy, img.height) })) as Quad,
    };
  }

  /** Lit les 64 cases de l'échiquier délimité par ses quatre coins. */
  async read(img: Pixels, quad: Quad): Promise<BoardRead> {
    const { ort, pieces, real } = await this.load();
    const board = warpBoard(img, quad);
    const res = await pieces.run({ board: new ort.Tensor('float32', toPlanes(board), [1, 3, WARP_H, WARP_W]) });
    const flat = (res['flat'].data as Float32Array)[0] > 0;
    let logits = res['pieces'].data as Float32Array;
    if (!flat) {
      // Vraies pièces : le détail qui sépare une tour d'un fou se perd à 32 px par case. On relit deux fois plus grand et on
      // garde la moyenne des deux avis : chacun se trompe sur d'autres cases.
      const close = warpBoard(img, quad, FINE);
      const again = await real.run({ board: new ort.Tensor('float32', toPlanes(close), [1, 3, close.height, close.width]) });
      const other = again['pieces'].data as Float32Array;
      logits = logits.map((v, i) => (v + other[i]) / 2);
    }
    const { grid, sure } = readGrid(softmax(logits));
    const { turns, sure: turnsSure } = guessTurns(grid, cornerDarkness(board, grid), flat);
    return { grid, sure, turns, turnsSure, flat, board };
  }
}
