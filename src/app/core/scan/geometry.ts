/** Géométrie du scan : coins de l'échiquier, redressement de la perspective, préparation des images. */
export interface Point { x: number; y: number }
/** Coins de la zone de jeu à l'écran : haut gauche, haut droit, bas droit, bas gauche. */
export type Quad = [Point, Point, Point, Point];
/** Image RVBA (même forme que ImageData, utilisable hors navigateur). */
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }

/** Taille d'entrée du détecteur de coins et de ses cartes de sortie. */
export const DETECT = 320;
export const HEAT = 80;
/** Échiquier redressé : cases de 32 px, marge d'une case (deux en haut, où dépassent les pièces vues de biais). */
export const SQ = 32;
export const WARP_W = 10 * SQ;
export const WARP_H = 11 * SQ;
/** Cases plus grandes pour les vraies pièces. */
export const FINE = 2 * SQ;

/** Matrice 3×3 qui envoie les quatre points `from` sur `to`. */
export function homography(from: Point[], to: Point[]): number[] {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) throw new Error('Coins alignés : cadre invalide.');
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k];
    }
  }
  return [...a.map((row, i) => row[8] / row[i]), 1];
}

export function project(m: number[], p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** Range quatre points dans l'ordre haut gauche, haut droit, bas droit, bas gauche (échiquier tourné de moins de 45°). */
export function orderCorners(pts: Point[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const round = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let best = round;
  let score = -Infinity;
  for (let k = 0; k < 4; k++) {
    const q = [...round.slice(k), ...round.slice(0, k)];
    const top = { x: (q[0].x + q[1].x) / 2 - cx, y: (q[0].y + q[1].y) / 2 - cy };
    const right = { x: (q[1].x + q[2].x) / 2 - cx, y: (q[1].y + q[2].y) / 2 - cy };
    const s = -top.y / (Math.hypot(top.x, top.y) || 1) + right.x / (Math.hypot(right.x, right.y) || 1);
    if (s > score) [score, best] = [s, q];
  }
  return best as Quad;
}

/** Quadrilatère convexe et assez grand pour être un échiquier ? */
export function validQuad(q: Point[], minSide: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]];
    if (Math.hypot(b.x - a.x, b.y - a.y) < minSide) return false;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!cross || (sign && Math.sign(cross) !== sign)) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Réduit l'image dans un carré gris de 320 px (moyenne par bloc) ; rend l'entrée du réseau et de quoi revenir à l'image. */
export function letterbox(img: Pixels): { input: Float32Array; scale: number; dx: number; dy: number } {
  const scale = DETECT / Math.max(img.width, img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const dx = Math.floor((DETECT - w) / 2);
  const dy = Math.floor((DETECT - h) / 2);
  const n = DETECT * DETECT;
  const input = new Float32Array(3 * n).fill(114);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * img.height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / w));
      let r = 0, g = 0, b = 0;
      for (let v = y0; v < y1; v++) {
        for (let u = x0; u < x1; u++) {
          const o = (v * img.width + u) * 4;
          r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2];
        }
      }
      const k = (y1 - y0) * (x1 - x0);
      const p = (y + dy) * DETECT + x + dx;
      input[p] = r / k; input[n + p] = g / k; input[2 * n + p] = b / k;
    }
  }
  return { input, scale, dx, dy };
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

/**
 * Lit les cartes du détecteur (coins, puis masque du plateau) et rend les quatre coins, en pixels d'entrée du réseau.
 * On garde les sommets les plus nets, puis la combinaison de quatre qui recouvre le mieux le masque.
 */
export function cornersFromHeat(out: Float32Array): { quad: Quad; confidence: number } | null {
  const S = HEAT;
  const heat = (x: number, y: number) => out[y * S + x];
  const peaks: (Point & { p: number })[] = [];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = heat(x, y);
      if (sigmoid(v) < 0.06) continue;
      let top = true;
      for (let j = -2; j <= 2 && top; j++) {
        for (let i = -2; i <= 2; i++) {
          const u = x + i, w = y + j;
          if ((i || j) && u >= 0 && w >= 0 && u < S && w < S && (heat(u, w) > v || (heat(u, w) === v && (j < 0 || (!j && i < 0))))) { top = false; break; }
        }
      }
      if (!top) continue;
      // Position fine : barycentre des 3×3 voisins.
      let sx = 0, sy = 0, sw = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const u = x + i, w = y + j;
          if (u < 0 || w < 0 || u >= S || w >= S) continue;
          const p = sigmoid(heat(u, w));
          sx += p * u; sy += p * w; sw += p;
        }
      }
      peaks.push({ x: sx / sw, y: sy / sw, p: sigmoid(v) });
    }
  }
  peaks.sort((a, b) => b.p - a.p);
  const c = peaks.slice(0, 9);
  // Masque : points du plateau, un pixel sur deux.
  const mask: { x: number; y: number; m: number }[] = [];
  let total = 0;
  for (let y = 0; y < S; y += 2) {
    for (let x = 0; x < S; x += 2) {
      const m = sigmoid(out[S * S + y * S + x]);
      mask.push({ x, y, m });
      total += m;
    }
  }
  let best: { quad: Quad; confidence: number } | null = null;
  let score = 0;
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (let k = j + 1; k < c.length; k++) for (let l = k + 1; l < c.length; l++) {
    const q = orderCorners([c[i], c[j], c[k], c[l]]);
    if (!validQuad(q, S * 0.12)) continue;
    let inter = 0, area = 0;
    for (const m of mask) {
      if (!inside(q, m.x, m.y)) continue;
      area++;
      inter += m.m;
    }
    const iou = inter / (area + total - inter || 1);
    const p = Math.min(c[i].p, c[j].p, c[k].p, c[l].p);
    // Deux diagrammes l'un sous l'autre : leurs coins intermédiaires tombent sur les côtés du cadre qui engloberait les deux.
    const straddles = c.filter((t, n) => n !== i && n !== j && n !== k && n !== l && t.p > p / 2 && onSide(q, t)).length > 1;
    const s = iou * Math.pow(c[i].p * c[j].p * c[k].p * c[l].p, 0.125) * (straddles ? 0.3 : 1);
    if (s > score) {
      score = s;
      best = { quad: q.map((t) => ({ x: (t.x + 0.5) * (DETECT / S), y: (t.y + 0.5) * (DETECT / S) })) as Quad, confidence: iou * Math.sqrt(p) };
    }
  }
  return best;
}

/** Point posé sur un côté du quadrilatère, loin de ses coins (en cases de la carte). */
function onSide(q: Quad, t: Point): boolean {
  return q.some((a, i) => {
    const b = q[(i + 1) % 4];
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    const u = ((t.x - a.x) * dx + (t.y - a.y) * dy) / d2;
    return u > 0.2 && u < 0.8 && Math.abs((t.x - a.x) * dy - (t.y - a.y) * dx) / Math.sqrt(d2) < 1.5;
  });
}

/** Point dans un quadrilatère convexe donné dans le sens horaire (à l'écran). */
function inside(q: Quad, x: number, y: number): boolean {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return true;
}

/** Redresse l'échiquier (interpolation bilinéaire, 2×2 échantillons par pixel) ; image RVBA de 320×352 si `sq` = 32. */
export function warpBoard(img: Pixels, q: Quad, sq = SQ): Pixels {
  const W = 10 * sq, H = 11 * sq;
  const m = homography(
    [{ x: sq, y: 2 * sq }, { x: 9 * sq, y: 2 * sq }, { x: 9 * sq, y: 10 * sq }, { x: sq, y: 10 * sq }],
    q,
  );
  const out = new Uint8ClampedArray(W * H * 4);
  const { data, width: w, height: h } = img;
  const S = 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const X = x + (i + 0.5) / S, Y = y + (j + 0.5) / S;
          const k = m[6] * X + m[7] * Y + m[8];
          // Hors de l'image (ou derrière l'horizon) : bord le plus proche.
          const u = k > 0 ? Math.min(w - 1.001, Math.max(0, (m[0] * X + m[1] * Y + m[2]) / k - 0.5)) : 0;
          const v = k > 0 ? Math.min(h - 1.001, Math.max(0, (m[3] * X + m[4] * Y + m[5]) / k - 0.5)) : 0;
          const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0;
          const o = (v0 * w + u0) * 4, d = w * 4;
          const a00 = (1 - fu) * (1 - fv), a10 = fu * (1 - fv), a01 = (1 - fu) * fv, a11 = fu * fv;
          r += data[o] * a00 + data[o + 4] * a10 + data[o + d] * a01 + data[o + d + 4] * a11;
          g += data[o + 1] * a00 + data[o + 5] * a10 + data[o + d + 1] * a01 + data[o + d + 5] * a11;
          b += data[o + 2] * a00 + data[o + 6] * a10 + data[o + d + 2] * a01 + data[o + d + 6] * a11;
        }
      }
      const o = (y * W + x) * 4;
      out[o] = r / 4; out[o + 1] = g / 4; out[o + 2] = b / 4; out[o + 3] = 255;
    }
  }
  return { data: out, width: W, height: H };
}

/** Image RVBA → tableau [3, h, l] de 0 à 255, ce qu'attendent les réseaux. */
export function toPlanes(img: Pixels): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = img.data[4 * i]; out[n + i] = img.data[4 * i + 1]; out[2 * n + i] = img.data[4 * i + 2];
  }
  return out;
}
