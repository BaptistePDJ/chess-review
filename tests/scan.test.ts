import '@angular/compiler';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { HEAT, Pixels, Point, Quad, SQ, WARP_H, WARP_W, cornersFromHeat, homography, letterbox, orderCorners, project, validQuad, warpBoard } from '../src/app/core/scan/geometry';
import { PIECES, buildFen, castlingRights, cornerDarkness, gridOf, guessTurns, placement, problemWith, readGrid, rotate, softmax } from '../src/app/core/scan/position';
import { positionGame } from '../src/app/core/saved-positions.service';
import { mergeInto } from '../src/app/core/sync-merge';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const MIDDLE = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1';
const quad = (...c: number[]): Quad => [0, 2, 4, 6].map((i) => ({ x: c[i], y: c[i + 1] })) as Quad;
const near = (a: Point, b: Point, eps = 1e-6) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < eps, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

test('scan : perspective, chaque coin tombe sur le sien', () => {
  const from = quad(0, 0, 8, 0, 8, 8, 0, 8);
  const to = quad(120, 80, 610, 130, 700, 560, 40, 500);
  const m = homography(from, to);
  from.forEach((p, i) => near(project(m, p), to[i], 1e-6));
  assert.throws(() => homography(quad(0, 0, 1, 1, 2, 2, 3, 3), to));
});

test('scan : coins rangés quel que soit leur ordre, même échiquier penché', () => {
  const q = quad(100, 60, 500, 120, 460, 520, 40, 470);
  const mixed = [q[2], q[0], q[3], q[1]];
  assert.deepEqual(orderCorners(mixed), q);
  assert.ok(validQuad(q, 24));
  assert.ok(!validQuad([q[0], q[2], q[1], q[3]], 24), 'un cadre croisé est refusé');
  assert.ok(!validQuad(quad(0, 0, 5, 0, 5, 5, 0, 5), 24), 'un cadre minuscule est refusé');
});

test('scan : coins lus sur les cartes du détecteur, faux sommet ignoré grâce au masque', () => {
  const out = new Float32Array(2 * HEAT * HEAT).fill(-8);
  const q = [[20, 16], [60, 18], [66, 62], [14, 60]];
  for (const [x, y] of [...q, [74, 6]]) out[y * HEAT + x] = 3;
  for (let y = 17; y < 62; y++) for (let x = 18; x < 63; x++) out[HEAT * HEAT + y * HEAT + x] = 6;
  const r = cornersFromHeat(out)!;
  r.quad.forEach((p, i) => near(p, { x: (q[i][0] + 0.5) * 4, y: (q[i][1] + 0.5) * 4 }, 0.5));
  assert.ok(r.confidence > 0.6);
  assert.equal(cornersFromHeat(new Float32Array(2 * HEAT * HEAT).fill(-8)), null, 'rien à trouver');
});

test('scan : deux diagrammes sur une page, un seul est encadré', () => {
  const out = new Float32Array(2 * HEAT * HEAT).fill(-8);
  for (const y0 of [6, 46]) {
    for (const [x, y] of [[24, y0], [52, y0], [52, y0 + 28], [24, y0 + 28]]) out[y * HEAT + x] = 3;
    for (let y = y0; y <= y0 + 28; y++) for (let x = 24; x <= 52; x++) out[HEAT * HEAT + y * HEAT + x] = 8;
  }
  const { quad: q } = cornersFromHeat(out)!;
  assert.ok(Math.abs(q[2].y - q[0].y - 28 * 4) < 2, `hauteur ${q[2].y - q[0].y}`);
});

/** Damier dessiné avec le coin bas gauche foncé, dans une image plus grande. */
function checkerboard(side: number, x0: number, y0: number, w: number, h: number): Pixels {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = Math.floor((x - x0) / side), r = Math.floor((y - y0) / side);
    const on = c >= 0 && c < 8 && r >= 0 && r < 8;
    const v = !on ? 128 : (r + c) % 2 ? 60 : 220;
    data.set([v, v, v, 255], (y * w + x) * 4);
  }
  return { data, width: w, height: h };
}

test('scan : échiquier redressé au bon endroit, coin foncé reconnu', () => {
  const img = checkerboard(40, 30, 50, 400, 420);
  const b = warpBoard(img, quad(30, 50, 350, 50, 350, 370, 30, 370));
  assert.deepEqual([b.width, b.height], [WARP_W, WARP_H]);
  const at = (r: number, c: number) => b.data[(((r + 2) * SQ + 16) * WARP_W + (c + 1) * SQ + 16) * 4];
  assert.equal(at(0, 0), 220);
  assert.equal(at(7, 0), 60);
  const empty = Array<string>(64).fill('');
  assert.ok(cornerDarkness(b, empty) > 0.9);
  const box = letterbox(img);
  assert.equal(box.dy, 0);
  assert.equal(box.dx, 7);
});

const probsOf = (grid: string[], p = 0.9): Float32Array => {
  const out = new Float32Array(64 * 13).fill((1 - p) / 12);
  grid.forEach((x, s) => (out[s * 13 + (x ? PIECES.indexOf(x) + 1 : 0)] = p));
  return out;
};

test('scan : un seul roi par camp, le plus plausible', () => {
  const grid = gridOf(MIDDLE);
  assert.equal(placement(readGrid(probsOf(grid)).grid), MIDDLE);
  // La dame d8 est prise pour un second roi noir, avec moins de certitude que le vrai.
  const probs = probsOf(grid);
  const d8 = 3 * 13;
  probs[d8 + 12] = 0.5; probs[d8 + 11] = 0.4;
  assert.equal(readGrid(probs).grid[3], 'q');
  // Roi absent de la photo : il n'est pas inventé.
  const none = new Float32Array(64 * 13);
  for (let s = 0; s < 64; s++) none[s * 13] = 1;
  assert.ok(readGrid(none).grid.every((x) => !x));
  const soft = softmax(new Float32Array(13));
  assert.ok(Math.abs(soft[4] - 1 / 13) < 1e-6);
});

test('scan : sens de l’échiquier retrouvé depuis les quatre côtés', () => {
  const white = gridOf(MIDDLE);
  assert.deepEqual(rotate(white, 4), white);
  for (let t = 0; t < 4; t++) {
    const seen = rotate(white, 4 - t);
    const g = guessTurns(seen, t % 2 ? -1 : 1, false);
    assert.equal(g.turns, t);
    assert.ok(g.sure);
    assert.equal(placement(rotate(seen, g.turns)), MIDDLE);
  }
  // Écran ou livre : jamais de côté ; finale nue : sens incertain.
  assert.equal(guessTurns(rotate(white, 2), 0, true).turns, 2);
  assert.ok(!guessTurns(gridOf('8/8/3k4/8/8/3K4/4R3/8'), 1, false).sure);
});

test('scan : FEN complet et roques plausibles', () => {
  assert.equal(buildFen(gridOf(START), 'w'), `${START} w KQkq - 0 1`);
  assert.equal(castlingRights(gridOf(MIDDLE)), '');
  assert.equal(buildFen(gridOf('r3k3/8/8/8/8/8/8/4K2R'), 'b'), 'r3k3/8/8/8/8/8/8/4K2R b Kq - 0 1');
});

test('scan : positions impossibles expliquées', () => {
  const p = (fen: string, turn: 'w' | 'b' | null = 'w') => problemWith(gridOf(fen), turn);
  assert.equal(p(START), null);
  assert.match(p('8/8/8/8/8/8/8/4K3')!, /manque le roi noir/);
  assert.match(p('4k3/8/8/8/8/8/8/K3K3')!, /2 rois blancs/);
  assert.match(p('4k2P/8/8/8/8/8/8/4K3')!, /pion/);
  assert.match(p('4k3/8/8/8/8/8/4R3/4K3', 'w')!, /aux Noirs de jouer/);
  assert.equal(p('4k3/8/8/8/8/8/4R3/4K3', 'b'), null);
  assert.match(p('8/8/8/3kK3/8/8/8/8')!, /se touchent/);
  assert.match(p('R5k1/5ppp/8/8/8/8/8/6K1', 'b')!, /mat/);
});

test('position enregistrée : lisible par le bilan, fusionnée sans doublon', () => {
  const fen = `${MIDDLE} b - - 0 1`;
  const g = new Chess();
  g.loadPgn(positionGame(fen).pgn);
  assert.equal(g.fen(), fen);
  assert.equal(g.history().length, 0);
  const pos = (f: string, date: number) => ({ fen: f, name: f, date, bottom: 'w' });
  const mem = new Map([['chess-review:positions', JSON.stringify([pos('a', 1), pos('b', 2)])]]);
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  mergeInto(store, { 'chess-review:positions': JSON.stringify([pos('b', 2), pos('c', 3)]) });
  assert.deepEqual(JSON.parse(mem.get('chess-review:positions')!).map((x: { fen: string }) => x.fen), ['c', 'b', 'a']);
});
