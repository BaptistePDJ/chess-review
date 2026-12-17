import '@angular/compiler';
import { Injector } from '@angular/core';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameAccuracy, moveAccuracy } from '../src/app/core/accuracy';
import { ratingFromAcpl } from '../src/app/core/elo';
import { explainAttempt } from '../src/app/core/explain';
import { ChessComGame, PositionEval, outcomeFor } from '../src/app/core/models';
import { parsePgnText } from '../src/app/core/pgn-import';
import { EngineService } from '../src/app/core/engine.service';
import { ReviewService, winPct } from '../src/app/core/review.service';
import { openingFromPgn, phaseOf } from '../src/app/core/stats.service';

const ev = (cp: number, bestMove = '', secondCp: number | null = null): PositionEval => ({ cp, mate: null, bestMove, secondCp });
const reviews = Injector.create({ providers: [{ provide: EngineService, useValue: {} }, ReviewService] }).get(ReviewService);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('winPct : 50 % à égalité, symétrique, borné', () => {
  assert.equal(Math.round(winPct(0)), 50);
  assert.ok(Math.abs(winPct(300) + winPct(-300) - 100) < 1e-9);
  // Bornée comme Lichess : ±1000 cp au plus (≈ 97,5 %).
  assert.ok(winPct(5000) > 97 && winPct(-5000) < 3);
  assert.equal(winPct(5000), winPct(1000));
});

test('précision : coup parfait ≈ 100, grosse perte proche de 0, décroissante', () => {
  assert.ok(moveAccuracy(60, 60) > 99);
  assert.ok(moveAccuracy(80, 10) < 10);
  assert.ok(moveAccuracy(60, 50) > moveAccuracy(60, 40));
  const acc = gameAccuracy([50, 50, 50, 50, 50]);
  assert.ok(acc.w > 99 && acc.b > 99);
});

test('Elo estimé : moins de centipions perdus = meilleur classement', () => {
  assert.ok(ratingFromAcpl(20) > ratingFromAcpl(60));
  assert.ok(ratingFromAcpl(60) > ratingFromAcpl(150));
});

test('classement des coups : meilleur, gaffe, imprécision, grand coup', () => {
  assert.equal(reviews.judge(ev(30, 'e2e4'), ev(30), 'w', 'e2e4', START).cls, 'best');
  assert.equal(reviews.judge(ev(100, 'e2e4'), ev(-600), 'w', 'f2f3', START).cls, 'blunder');
  const small = reviews.judge(ev(50, 'e2e4'), ev(-20), 'w', 'a2a3', START).cls;
  assert.ok(['inaccuracy', 'good', 'excellent'].includes(small), small);
  // Seul coup qui tient : la 2e ligne perd nettement.
  assert.equal(reviews.judge(ev(0, 'e2e4', -400), ev(0), 'w', 'e2e4', START).cls, 'great');
  // Point de vue des Noirs : l'évaluation (Blancs) qui monte est une perte pour eux.
  assert.equal(reviews.judge(ev(-100, 'e7e5'), ev(600), 'b', 'f7f6', START).cls, 'blunder');
});

test('import PGN : en-têtes, plusieurs parties, erreurs', () => {
  const pgn = `[Event "A"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n\n[Event "B"]\n[White "Carl"]\n[Black "Dina"]\n\n1. d4 d5 *`;
  const { games, errors } = parsePgnText(pgn);
  assert.equal(games.length, 2);
  assert.deepEqual(errors, []);
  assert.equal(games[0].white.username, 'Alice');
  assert.equal(outcomeFor(games[0], 'alice'), 'win');
  assert.equal(outcomeFor(games[0], 'bob'), 'loss');
  assert.ok(parsePgnText('').errors.length > 0);
  assert.ok(parsePgnText('1. e4 e5 2. Ke5 *').errors.length > 0, 'coup illégal signalé');
});

test('ouverture depuis ECOUrl et phases de jeu', () => {
  assert.equal(openingFromPgn('[ECOUrl "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3"]'), 'Sicilian Defense');
  assert.equal(openingFromPgn('[Event "x"]'), '');
  assert.equal(phaseOf(START, 4), 'opening');
  assert.equal(phaseOf(START, 30), 'middlegame');
  assert.equal(phaseOf('8/5k2/8/3R4/8/8/2K5/8 w - - 0 50', 60), 'endgame');
});

test("explication d'une gaffe : dame en prise", () => {
  // 1. e4 e5 2. Qg4?? d5 : la dame blanche reste attaquable par le fou c8.
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const lines = explainAttempt({ fen, color: 'w', attemptUci: 'd1g4', evalBefore: ev(30), evalAfter: { ...ev(-800), bestMove: 'd7d5' } });
  assert.ok(lines.length >= 1);
  assert.match(lines[0], /Qg4/);
});

test('outcomeFor ignore la casse du pseudo', () => {
  const g = { white: { username: 'Tester', rating: 1500, result: 'win' }, black: { username: 'X', rating: 1500, result: 'checkmated' } } as ChessComGame;
  assert.equal(outcomeFor(g, 'tester'), 'win');
});
