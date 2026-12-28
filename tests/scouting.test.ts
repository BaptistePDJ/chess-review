import '@angular/compiler';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChessComGame } from '../src/app/core/models';
import { OpeningBookService } from '../src/app/core/opening-book.service';
import { Repertoire } from '../src/app/core/opening-leaks';
import { gamesAt, moveCount, nextMoves, planAgainst, scoutGame, scoutReport } from '../src/app/core/scouting';

// Livre réduit à l'identification : la famille est déduite du premier coup noir.
const book = {
  identify: (fens: string[]) => (fens.length > 2 ? { entry: { family: fens[2].includes('/2p5/') ? 'Sicilian Defense' : 'Other' }, ply: 2 } : null),
  nodeAt: () => null,
} as unknown as OpeningBookService;

let id = 0;
type Res = 'win' | 'loss' | 'draw';
/** Partie de « Him » ; `lost` : façon dont le perdant perd. */
const game = (white: boolean, moves: string, res: Res, lost = 'resigned'): ChessComGame => {
  const [his, other] = res === 'draw' ? ['agreed', 'agreed'] : res === 'win' ? ['win', lost] : [lost, 'win'];
  const him = { username: 'Him', rating: 1500, result: his };
  const opp = { username: 'x', rating: 1500, result: other };
  return {
    url: `g${id++}`, pgn: `[Event "x"]\n\n${moves} *`, rules: 'chess', time_class: 'blitz', time_control: '180', end_time: 1, rated: true,
    white: white ? him : opp, black: white ? opp : him,
  };
};
const many = (n: number, white: boolean, moves: string, res: Res, lost?: string) => Array.from({ length: n }, () => game(white, moves, res, lost));
const scout = (games: ChessComGame[]) => games.map((g) => scoutGame(g, 'HIM', book)!);

test('scoutGame : point de vue, pseudo sans casse, partie étrangère ignorée', () => {
  const g = scoutGame(game(false, '1. e4 c5 2. Nf3', 'win'), 'HIM', book)!;
  assert.deepEqual([g.color, g.pts, g.family, g.moves.sans, g.length], ['b', 1, 'Sicilian Defense', ['e4', 'c5', 'Nf3'], 2]);
  assert.equal(scoutGame(game(true, '1. e4', 'win'), 'someone', book), null);
  assert.equal(scoutGame(game(true, '', 'win'), 'him', book), null);
});

test('moveCount : ignore pendules, commentaires et en-têtes', () => {
  assert.equal(moveCount('[Date "2026.12.27"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:59.9]} 2. Nf3 {coup 99. oui} 2... Nc6 0-1'), 2);
});

test('explorateur : coups suivants par fréquence et parties à la position', () => {
  const l = scout([...many(3, true, '1. e4 e5', 'win'), ...many(1, true, '1. d4 d5', 'loss'), ...many(2, false, '1. e4 c5', 'win')]);
  assert.deepEqual(nextMoves(l, 'w', []).map((m) => [m.san, m.n, m.score]), [['e4', 3, 100], ['d4', 1, 0]]);
  assert.equal(gamesAt(l, 'b', ['e2e4']).length, 2);
  assert.deepEqual(nextMoves(l, 'w', ['e2e4', 'e7e5']), []);
});

test('points faibles : ouverture nettement sous sa moyenne, pas sur trop peu de parties', () => {
  const l = scout([...many(10, false, '1. e4 c5', 'loss'), ...many(15, false, '1. e4 e5', 'win')]);
  const r = scoutReport(l);
  assert.equal(r.weak[0].family, 'Sicilian Defense');
  assert.equal(r.strong[0].family, 'Other');
  const few = scoutReport(scout([...many(3, false, '1. e4 c5', 'loss'), ...many(15, false, '1. e4 e5', 'win')]));
  assert.ok(!few.weak.some((i) => i.family));
});

test('points faibles : défaites au temps', () => {
  const r = scoutReport(scout([...many(6, true, '1. e4 e5', 'loss', 'timeout'), ...many(4, true, '1. e4 e5', 'loss'), ...many(10, true, '1. e4 e5', 'win')]));
  assert.ok(r.weak.some((i) => i.title === 'Perd souvent au temps' && i.detail.startsWith('6 de ses 10')));
});

test('plan : choisit dans ton répertoire le coup où il marque le moins, sinon parmi tous', () => {
  const l = scout([
    ...many(8, false, '1. e4 c5 2. Nf3', 'win'), ...many(8, false, '1. d4 d5 2. c4', 'loss'), ...many(8, false, '1. c4 e5', 'draw'),
    ...many(9, true, '1. e4 c5 2. Nf3', 'loss'), ...many(9, true, '1. e4 e5 2. f4', 'win'),
  ]);
  const line = (move: string) => ({ move, n: 5, score: 50 });
  const mine: Repertoire = { white: [line('e4'), line('c4')], black: [{ vs: 'e4', n: 5, replies: [line('e5')] }] };
  const p = planAgainst(l, mine);
  assert.deepEqual([p.white!.label, p.white!.mine, p.white!.reply], ['1. c4', true, { label: '1… e5', pct: 100 }]);
  assert.deepEqual([p.black[0].vs, p.black[0].pct, p.black[0].move!.label, p.black[0].move!.reply!.label], ['1. e4', 100, '1… e5', '2. f4']);
  const free = planAgainst(l, null);
  assert.deepEqual([free.white!.label, free.white!.mine, free.black[0].move!.label], ['1. d4', false, '1… c5']);
});
