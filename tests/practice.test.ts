import '@angular/compiler';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { PositionEval } from '../src/app/core/models';
import { pickNoisy } from '../src/app/core/opponent.service';
import { PracticeSave, goalMet, practiceGame, replay, resultOf, takeback } from '../src/app/core/practice';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('contre Stockfish : mat, pat et répétition reconnus du point de vue du joueur', () => {
  const mate = replay(START, ['f3', 'e5', 'g4', 'Qh4#']);
  assert.equal(resultOf(mate, 'w')?.end, 'loss');
  assert.equal(resultOf(mate, 'b')?.end, 'win');
  assert.equal(resultOf(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), 'w')?.reason, 'Pat');
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  assert.equal(resultOf(replay(START, shuffle), 'w'), null);
  assert.match(resultOf(replay(START, [...shuffle, ...shuffle]), 'w')!.reason, /répétée/);
});

test('contre Stockfish : objectif', () => {
  assert.ok(goalMet('win', 'win', 'b') && !goalMet('win', 'draw', 'b') && !goalMet('draw', 'loss', 'b'));
  assert.ok(goalMet('draw', 'draw', 'w') && goalMet('draw', 'win', 'w'));
});

test('contre Stockfish : reprendre un coup rend toujours le trait au joueur', () => {
  assert.equal(takeback('w', 0, 'w'), 0);
  assert.equal(takeback('w', 1, 'w'), 1); // le moteur n'a pas encore répondu
  assert.equal(takeback('w', 2, 'w'), 2);
  assert.equal(takeback('b', 1, 'w'), 0); // le moteur a joué le premier coup
  assert.equal(takeback('b', 3, 'w'), 2);
});

test('contre Stockfish : la partie devient un bilan, même commencée aux Noirs', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  const save: PracticeSave = { start: { fen, color: 'w', origin: '' }, level: 'club', moves: ['h6', 'Qxf7#'], goal: 'win', hints: 0 };
  const g = practiceGame(save, resultOf(replay(fen, save.moves), 'w'), 'Toi', 5000);
  assert.equal(g.white.username, 'Toi');
  assert.equal(g.white.result, 'win');
  const c = new Chess();
  c.loadPgn(g.pgn);
  assert.deepEqual(c.history(), save.moves);
  assert.equal(c.history({ verbose: true })[0].before, fen);
  assert.equal(practiceGame({ ...save, moves: [] }, null, 'Toi').white.result, 'unknown');
});

test('niveau faible : meilleur coup sans bruit, fautes avec, du point de vue du camp au trait', () => {
  const ev: PositionEval = {
    cp: -300, mate: null, bestMove: 'a7a6',
    lines: [{ cp: -300, mate: null, pv: ['a7a6'] }, { cp: 0, mate: null, pv: ['b7b6'] }, { cp: 900, mate: null, pv: ['c7c6'] }],
  };
  assert.equal(pickNoisy(ev, 'b', 0), 'a7a6');
  assert.equal(pickNoisy(ev, 'w', 0), 'c7c6');
  let faults = 0;
  for (let i = 0; i < 2000; i++) if (pickNoisy(ev, 'b', 400) !== 'a7a6') faults++;
  assert.ok(faults > 400 && faults < 1000, `${faults} fautes`);
});
