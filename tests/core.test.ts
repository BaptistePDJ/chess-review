import '@angular/compiler';
import { groupLeaks, repertoireOf } from '../src/app/core/opening-leaks';
import { dueCount, isDue, reschedule } from '../src/app/core/srs';
import { etaLabel } from '../src/app/core/eta';
import { mergeInto } from '../src/app/core/sync-merge';
import { lichessGamesFromPgn, monthWindows } from '../src/app/core/lichess';
import { balanceOf, findEndgames, goalFor, materialOf, verdict } from '../src/app/core/endgames';
import { PLAN_FAMILIES, planFor } from '../src/app/core/opening-plans';
import { sanToSpeech, speakable } from '../src/app/core/speech';
import { EvalStore } from '../src/app/core/eval-store';
import { Injector } from '@angular/core';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameAccuracy, moveAccuracy } from '../src/app/core/accuracy';
import { ratingFromAcpl } from '../src/app/core/elo';
import { explainAttempt, explainBest, faultKind } from '../src/app/core/explain';
import { ChessComGame, PositionEval, TrainingProblem, outcomeFor } from '../src/app/core/models';
import { explainPlayed, problemMoves, winDrop } from '../src/app/core/problem-moves';
import { parsePgnText } from '../src/app/core/pgn-import';
import { EngineService } from '../src/app/core/engine.service';
import { ReviewService, isMiss, winPct } from '../src/app/core/review.service';
import { isOutdated, pickProblems } from '../src/app/core/training.service';
import { openingFromPgn, phaseOf } from '../src/app/core/stats.service';

const ev = (cp: number, bestMove = '', secondCp: number | null = null): PositionEval => ({ cp, mate: null, bestMove, secondCp });
const reviews = Injector.create({ providers: [{ provide: EngineService, useValue: {} }, EvalStore, ReviewService] }).get(ReviewService);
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

test('coup manqué : occasion offerte et laissée passer, sans se mettre en danger', () => {
  const judge = (prev: number | null, before: number, after: number, color: 'w' | 'b' = 'w', mate: number | null = null) =>
    reviews.judge({ ...ev(before, 'e2e4'), mate }, ev(after), color, 'a2a3', START, prev === null ? null : ev(prev)).cls;
  // L'adversaire passe de 0 à +500 pour moi, je reviens à l'égalité.
  assert.equal(judge(0, 500, 0), 'miss');
  assert.equal(judge(0, -500, 0, 'b'), 'miss');
  // L'avantage était acquis avant le dernier coup adverse : je gâche, c'est une gaffe.
  assert.equal(judge(500, 500, 0), 'blunder');
  // Le cadeau est rendu et la position devient perdante : gaffe.
  assert.equal(judge(0, 500, -400), 'blunder');
  // Sans évaluation précédente (exercice), on garde le classement par perte.
  assert.equal(judge(null, 500, 0), 'blunder');
  // Mat forcé manqué, position toujours gagnante ; un mat subi n'est pas une occasion.
  assert.equal(judge(10000, 10000, 400, 'w', 3), 'miss');
  assert.equal(judge(10000, 10000, 0, 'w', 3), 'blunder');
  // Petite perte ou coup du moteur : jamais « manqué ».
  assert.equal(judge(0, 500, 450), 'good');
  // Bien pire qu'avant le cadeau : ce n'est plus une simple occasion.
  assert.equal(isMiss(90, 45, 60, false), false);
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

test('série : jours consécutifs, un même exercice compté une fois par jour', async () => {
  const { StreakService } = await import('../src/app/core/streak.service');
  const s = Injector.create({ providers: [StreakService] }).get(StreakService);
  assert.equal(s.streak(), 0);
  s.solved('pb:1');
  s.solved('pb:1');
  s.solved('pb:2');
  assert.equal(s.today(), 2);
  assert.equal(s.streak(), 1);
});

test('statistiques : précision par phase et sortie de la théorie', async () => {
  const { StatsService } = await import('../src/app/core/stats.service');
  const stats = Injector.create({ providers: [StatsService] }).get(StatsService);
  const { games } = parsePgnText('[White "Moi"]\n[Black "Lui"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 1-0');
  const review = await reviewWith(games[0].pgn, (i) => (i < 8 ? 20 : 80));
  stats.record(games[0], review, 'moi', 12, 'Italian Game', 6);
  const s = stats.forUser('moi')[0];
  assert.equal(s.opening, 'Italian Game');
  assert.equal(s.color, 'w');
  assert.ok(s.phases.opening.moves > 0);
  assert.ok(s.afterBook && s.afterBook.ply === 6 && s.afterBook.delta > 0, JSON.stringify(s.afterBook));
});

/** Bilan factice (évaluations imposées) pour tester les statistiques sans moteur. */
async function reviewWith(pgn: string, cpAt: (i: number) => number) {
  const { Chess } = await import('chess.js');
  const c = new Chess();
  c.loadPgn(pgn);
  const h = c.history({ verbose: true });
  const fens = [h[0].before, ...h.map((m) => m.after)];
  const evals = fens.map((_, i) => ev(cpAt(i), ''));
  const moves = h.map((m, i) => ({
    san: m.san, uci: m.from + m.to, from: m.from, to: m.to, color: m.color, fenBefore: m.before, fenAfter: m.after,
    cls: 'best' as const, loss: 0, bestSan: '', bestUci: '',
  }));
  const zero = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, miss: 0, mistake: 0, blunder: 0 };
  return { moves, fens, evals, accuracy: { w: 90, b: 80 }, acpl: { w: 10, b: 20 }, counts: { w: { ...zero }, b: { ...zero } } };
}

test('groupLeaks : regroupe les sorties identiques, garde celles vues 2 fois, les plus fréquentes d’abord', () => {
  const leak = (played: string) => ({ family: 'Ruy Lopez', color: 'w' as const, path: ['e2e4'], moveNo: 4, played, main: 'Ba4', mainUci: 'b5a4', mainLabel: '' });
  const hit = (played: string, pts: number) => ({ key: `k|${played}`, leak: leak(played), pts });
  const out = groupLeaks([hit('Bc4', 1), hit('Bc4', 0), hit('Bc4', 0.5), hit('d3', 0), hit('d3', 0), hit('h3', 1), null]);
  assert.deepEqual(out.map((l) => [l.played, l.n, l.score]), [['Bc4', 3, 50], ['d3', 2, 0]]);
});

test('révision espacée : raté → tout de suite, réussi → 1 j puis 3 j, puis maîtrisé', () => {
  const now = 1_000_000_000_000;
  const day = 86_400_000;
  const failed = reschedule({ id: 'a' }, 'failed', now)!;
  assert.equal(failed.box, 0);
  assert.ok(isDue(failed, now));
  const r1 = reschedule(failed, 'first', now)!;
  assert.deepEqual([r1.box, r1.due], [1, now + day]);
  assert.ok(!isDue(r1, now) && isDue(r1, now + day));
  const r2 = reschedule(r1, 'first', now + day)!;
  assert.deepEqual([r2.box, r2.due], [2, now + 4 * day]);
  assert.equal(reschedule(r2, 'first', now + 4 * day), null);
  assert.deepEqual(reschedule(r2, 'retry', now), { id: 'a', box: 0, due: now + day });
  assert.equal(dueCount([failed, r1, {}], now), 2);
});

test('repertoireOf : premiers coups avec les Blancs et réponses avec les Noirs', () => {
  const g = (white: boolean, moves: string, res: 'win' | 'loss') => ({
    url: moves + white, pgn: `[Event "x"]\n\n1. ${moves} *`, rules: 'chess', time_class: 'blitz', time_control: '180', end_time: 1, rated: true,
    white: { username: white ? 'Me' : 'x', rating: 1500, result: white === (res === 'win') ? 'win' : 'resigned' },
    black: { username: white ? 'x' : 'Me', rating: 1500, result: white === (res === 'win') ? 'resigned' : 'win' },
  }) as unknown as ChessComGame;
  const rep = repertoireOf([g(true, 'e4 e5', 'win'), g(true, 'e4 c5', 'loss'), g(true, 'd4 d5', 'win'), g(false, 'e4 c5', 'win'), g(false, 'e4 e6', 'loss'), g(false, 'd4 Nf6', 'win')], 'me');
  assert.deepEqual(rep.white, [{ move: 'e4', n: 2, score: 50 }, { move: 'd4', n: 1, score: 100 }]);
  assert.deepEqual(rep.black.map((b) => [b.vs, b.n, b.replies.map((r) => r.move)]), [['e4', 2, ['c5', 'e6']], ['d4', 1, ['Nf6']]]);
});

test('faultKind : pièce jouée laissée en prise, mat permis', () => {
  // Après 1. e4 e5 2. Nf3 : 2... Qh4?? laisse la dame au cavalier.
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  const ev = (cp: number, bestMove: string, mate: number | null = null) => ({ cp, mate, bestMove });
  assert.equal(faultKind({ fen, color: 'b', playedUci: 'd8h4', evalBefore: ev(30, 'b8c6'), evalAfterPlayed: ev(900, 'f3h4') }), 'hung');
  assert.equal(faultKind({ fen, color: 'b', playedUci: 'f7f6', evalBefore: ev(30, 'b8c6'), evalAfterPlayed: ev(10000, 'f3e5', 3) }), 'mate-allowed');
  assert.equal(faultKind({ fen, color: 'b', playedUci: 'a7a6', evalBefore: ev(30, 'b8c6'), evalAfterPlayed: ev(80, 'd2d4') }), 'other');
});

test('etaLabel : rien trop tôt, puis une estimation en minutes', () => {
  assert.equal(etaLabel(1000, 0.5, 3000), '');
  assert.equal(etaLabel(1000, 0.01, 60000), '');
  assert.equal(etaLabel(0, 0.5, 60000), '');
  assert.match(etaLabel(1000, 0.5, 21000), /moins/);
  assert.equal(etaLabel(0 + 1, 0.25, 60001), '≈ 3 min restantes');
});

test('sanToSpeech / speakable : coups lus en français', () => {
  assert.equal(sanToSpeech('Nxe5+'), 'cavalier prend e5, échec');
  assert.equal(sanToSpeech('exd5'), 'pion e prend d5');
  assert.equal(sanToSpeech('O-O-O'), 'grand roque');
  assert.equal(sanToSpeech('e8=Q#'), 'pion e8 promotion en dame, échec et mat');
  assert.equal(sanToSpeech('Rad1'), 'tour a d1');
  assert.equal(speakable('🎯 Le moteur jouait Bb5. La case e5 est faible ≈ 2 coups'), 'Le moteur jouait fou b5. La case e5 est faible environ 2 coups');
});

test('speakable : nombres à la française', () => {
  assert.equal(speakable('Précision 36.5 % · de −0.8 à −7.1 .'), 'Précision 36,5 %, de moins 0,8 à moins 7,1.');
});

test('planFor : familles et alias', () => {
  assert.ok(planFor('Sicilian Defense')?.w.length);
  assert.equal(planFor('London System, with Bd3'), planFor('London System'));
  assert.equal(planFor('Inexistante'), null);
  for (const f of PLAN_FAMILIES) { const p = planFor(f)!; assert.ok(p.w.length && p.b.length && p.structure, f); }
});

test('finales : matériel, repérage dans les parties, objectif et verdict', () => {
  assert.equal(materialOf('8/5k2/8/3r4/8/2R5/PP3K2/8 w - - 0 40', 'w'), 'T + 2 P');
  assert.equal(materialOf('8/5k2/8/3r4/8/2R5/PP3K2/8 w - - 0 40', 'b'), 'T');
  assert.equal(materialOf('8/5k2/8/8/8/1RR5/8/5K2 w - - 0 40', 'w'), '2 T');
  assert.equal(balanceOf('8/5k2/8/3r4/8/2R5/PP3K2/8 w - - 0 40', 'b'), -2);
  const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. O-O f6 6. d4 exd4 7. Nxd4 c5 8. Nb3 Qxd1 9. Rxd1 Bg4 10. f3 Be6 11. Nc3 Bd6 12. Be3 b6 13. a4 O-O-O 14. Kf2 Ne7 15. Rxd6 cxd6 16. Rd1 Kc7 17. Bf4 Rd7 18. Bxd6+ Rxd6 19. Rxd6 Kxd6 20. Nd2 Nc6 21. Nc4+ Bxc4 22. Ke3 Ne5 23. b3 Be6 24. Ke2 g5 25. Kd2 h5 26. Kc1 Rh7 27. Kb2 *';
  const g = { url: 'u1', pgn, end_time: 1, rules: 'chess', time_class: 'blitz', time_control: '180', rated: true,
    white: { username: 'Me', rating: 1500, result: 'win' }, black: { username: 'Op', rating: 1500, result: 'resigned' } } as unknown as ChessComGame;
  assert.equal(findEndgames([g], 'me').length, 0, 'les Blancs ont trop peu de matériel : pas d’exercice');
  const [e] = findEndgames([g], 'op');
  assert.ok(e, 'une finale trouvée');
  assert.equal(e.color, 'b');
  assert.equal(e.fen.split(' ')[1], 'b');
  assert.equal(e.outcome, 'loss');
  assert.equal(goalFor(400), 'win');
  assert.equal(goalFor(0), 'draw');
  assert.equal(verdict('win', { mateFor: 'w' }, 'w'), true);
  assert.equal(verdict('win', { draw: true }, 'w'), false);
  assert.equal(verdict('draw', { draw: true }, 'b'), true);
  assert.equal(verdict('draw', { cp: -500 }, 'b'), false);
});

const LICHESS_PGN = `[Event "Rated Blitz game"]
[Site "https://lichess.org/abcdEFGH"]
[Date "2026.12.15"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]
[UTCDate "2026.12.15"]
[UTCTime "20:15:03"]
[WhiteElo "1500"]
[BlackElo "1520"]
[Variant "Standard"]
[TimeControl "180+2"]
[ECO "C50"]
[Opening "Italian Game: Giuoco Pianissimo"]
[Termination "Time forfeit"]

1. e4 { [%clk 0:03:00] } e5 { [%clk 0:03:00] } 2. Nf3 { [%clk 0:02:59] } Nc6 { [%clk 0:02:58] } 0-1


[Event "Casual Atomic game"]
[Site "https://lichess.org/zzzz1111"]
[White "Alice"]
[Black "Carl"]
[Result "1-0"]
[Variant "Atomic"]

1. e4 e5 1-0


[Event "Rated Classical game"]
[Site "https://lichess.org/xyz98765"]
[White "Dan"]
[Black "Alice"]
[Result "1/2-1/2"]
[UTCDate "2026.12.16"]
[UTCTime "08:00:00"]
[WhiteElo "1600"]
[BlackElo "1510"]
[Variant "Standard"]
[TimeControl "1800+0"]

1. d4 d5 1/2-1/2
`;

test('Lichess : export PGN converti au format de l’appli', () => {
  const games = lichessGamesFromPgn(LICHESS_PGN);
  assert.equal(games.length, 2, 'la variante Atomic est ignorée');
  const [draw, blitz] = games; // plus récentes d'abord
  assert.equal(draw.time_class, 'classical');
  assert.equal(outcomeFor(draw, 'alice'), 'draw');
  assert.equal(blitz.url, 'https://lichess.org/abcdEFGH');
  assert.equal(blitz.time_class, 'blitz');
  assert.equal(blitz.white.result, 'timeout');
  assert.equal(outcomeFor(blitz, 'alice'), 'loss');
  assert.equal(blitz.end_time, Date.UTC(2026, 11, 15, 20, 15, 3) / 1000);
  assert.equal(openingFromPgn(blitz.pgn), 'Italian Game');
  assert.ok(blitz.rated);
  assert.equal(monthWindows(Date.UTC(2026, 10, 20), Date.UTC(2026, 11, 17)).length, 2);
});

test('synchronisation : fusion sans perte entre deux appareils', () => {
  const store = new Map<string, string>([
    ['chess-review:stats:v1', JSON.stringify([{ id: 'a', user: 'me', date: 1, depth: 12 }, { id: 'b', user: 'me', date: 2, depth: 16 }])],
    ['chess-review:training:missed:me', JSON.stringify([{ id: 'p1', box: 1, due: 10 }])],
    ['chess-review:streak', JSON.stringify({ '2026-12-16': 2 })],
    ['chess-review:endgames', JSON.stringify({ x: false })],
    ['chess-review:depth', '16'],
  ]);
  const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const changed = mergeInto(s, {
    'chess-review:stats:v1': JSON.stringify([{ id: 'a', user: 'me', date: 1, depth: 16 }, { id: 'c', user: 'me', date: 3, depth: 12 }]),
    'chess-review:training:missed:me': JSON.stringify([{ id: 'p1', box: 2, due: 20 }, { id: 'p2' }]),
    'chess-review:streak': JSON.stringify({ '2026-12-16': 1, '2026-12-17': 3 }),
    'chess-review:endgames': JSON.stringify({ x: true, y: false }),
    'chess-review:depth': '12',
    'chess-review:evals:v3:16:u': '[]',
    'chess-review:board-theme': 'green',
  });
  assert.equal(changed, 5);
  const stats = JSON.parse(store.get('chess-review:stats:v1')!);
  assert.deepEqual(stats.map((x: { id: string; depth: number }) => `${x.id}${x.depth}`), ['a16', 'b16', 'c12']);
  assert.deepEqual(JSON.parse(store.get('chess-review:training:missed:me')!).map((p: { id: string; box?: number }) => `${p.id}${p.box ?? ''}`), ['p12', 'p2']);
  assert.deepEqual(JSON.parse(store.get('chess-review:streak')!), { '2026-12-16': 2, '2026-12-17': 3 });
  assert.deepEqual(JSON.parse(store.get('chess-review:endgames')!), { x: true, y: false });
  assert.equal(store.get('chess-review:depth'), '16', 'réglage local gardé');
  assert.equal(store.get('chess-review:board-theme'), 'green', 'réglage absent : repris');
  assert.equal(store.has('chess-review:evals:v3:16:u'), false);
  assert.equal(mergeInto(s, { 'chess-review:streak': JSON.stringify({ '2026-12-16': 1 }) }), 0, 'deuxième fusion : rien de neuf');
});

const problem = (over: Partial<TrainingProblem> = {}): TrainingProblem => ({
  id: 'x#3', gameUrl: 'x', gameEndTime: 0, opponent: 'Rival', ply: 3, color: 'w',
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', lastMove: ['e7', 'e5'],
  playedSan: 'Qg4', playedUci: 'd1g4', cls: 'blunder', bestUci: 'g1f3', bestSan: 'Nf3',
  evalBefore: ev(30, 'g1f3'), evalAfterPlayed: ev(-800, 'd7d5'), ...over,
});

test("coups d'un exercice : meilleur en tête, puis triés, sans doublon", () => {
  const search = { ...ev(30), lines: ['g1f3', 'b1c3', 'd1g4', 'f1c4'].map((u, i) => ({ cp: 30 - i * 10, mate: null, pv: [u] })) };
  const attempts = [{ uci: 'd1g4', san: 'Qg4', cls: 'blunder' as const, eval: ev(-800), tags: ['attempt' as const] }];
  const moves = problemMoves(problem(), search, attempts, reviews);
  assert.deepEqual(moves.map((m) => m.san), ['Nf3', 'Nc3', 'Bc4', 'Qg4']);
  assert.deepEqual(moves[3].tags, ['game', 'attempt']);
  assert.equal(moves[3].cls, 'blunder');
  assert.equal(moves.filter((m) => m.cls === 'best').length, 1);
});

test("coups d'un exercice : tri du point de vue des Noirs", () => {
  const p = problem({
    color: 'b', fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', bestUci: 'e7e5', bestSan: 'e5',
    playedUci: 'g7g5', playedSan: 'g5', evalBefore: ev(20, 'e7e5'), evalAfterPlayed: ev(300),
  });
  const search = { ...ev(20), lines: [{ cp: 60, mate: null, pv: ['a7a6'] }, { cp: 25, mate: null, pv: ['c7c5'] }] };
  assert.deepEqual(problemMoves(p, search, [], reviews).map((m) => m.san), ['e5', 'c5', 'a6', 'g5']);
  assert.ok(winDrop(p).drop > 20);
});

test("explication du coup de la partie : l'occasion laissée pour un coup manqué", () => {
  assert.match(explainPlayed(problem({ cls: 'miss' }))[0], /venait de se tromper/);
  assert.match(explainPlayed(problem({ cls: 'miss', evalBefore: { ...ev(10000, 'g1f3'), mate: 2 } }))[0], /mat en 2/);
  assert.match(explainPlayed(problem())[0], /chances de gain/);
});

test("exercices : 4 fautes au plus par partie, du type choisi", () => {
  const list = (['blunder', 'blunder', 'blunder', 'blunder', 'miss', 'mistake'] as const).map((cls, i) => problem({ id: `${i}`, cls, typed: true }));
  assert.equal(pickProblems(list, 'all').length, 4);
  assert.deepEqual(pickProblems(list, 'miss').map((p) => p.id), ['4']);
  assert.equal(isOutdated(list), false);
  assert.equal(isOutdated([problem()]), true);
  assert.equal(isOutdated([]), false);
});

test('explications : tutoiement', () => {
  const texts = [...explainPlayed(problem()), ...explainBest({ fen: problem().fen, color: 'w', bestUci: 'g1f3', evalBefore: ev(30) })];
  assert.ok(!texts.some((t) => /\b(vous|votre|vos)\b/i.test(t)));
});
