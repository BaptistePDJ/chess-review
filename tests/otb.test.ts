import '@angular/compiler';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OtbGame, forcedResult, otbToGame, playAt, replay } from '../src/app/core/otb-games.service';
import { outcomeFor } from '../src/app/core/models';
import { mergeInto } from '../src/app/core/sync-merge';

const game = (over: Partial<OtbGame> = {}): OtbGame => ({
  id: 'x1', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], color: 'b', opponent: 'Paul "Le Fou"', result: 'win', date: '2026-12-20', updated: 1, ...over,
});

test('saisie : coup ajouté à la fin, coup illégal refusé', () => {
  assert.deepEqual(playAt([], 0, { from: 'e2', to: 'e4' }), { moves: ['e4'], dropped: 0 });
  assert.equal(playAt(['e4'], 1, { from: 'e2', to: 'e4' }), null);
});

test('saisie : promotion choisie, dame par défaut', () => {
  const line = ['a4', 'b5', 'axb5', 'a6', 'bxa6', 'Bb7', 'axb7', 'h6'];
  assert.equal(replay(line).length, 8);
  assert.equal(playAt(line, 8, { from: 'b7', to: 'a8', promotion: 'n' })!.moves[8], 'bxa8=N');
  assert.equal(playAt(line, 8, { from: 'b7', to: 'a8' })!.moves[8], 'bxa8=Q');
});

test('correction : la suite est gardée quand elle reste possible', () => {
  const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'];
  assert.deepEqual(playAt(moves, 3, { from: 'd7', to: 'd6' }), { moves: ['e4', 'e5', 'Nf3', 'd6', 'Bb5+'], dropped: 2 });
  assert.deepEqual(playAt(moves, 1, { from: 'c7', to: 'c5' }), { moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'], dropped: 0 });
});

test('correction : la notation suit la nouvelle position (ambiguïté)', () => {
  // Cavalier en d2 au lieu de c3 : Nf3 devient ambigu et doit rester le cavalier de g1.
  const r = playAt(['Nc3', 'd5', 'd3', 'e5', 'Nf3'], 0, { from: 'd2', to: 'd4' });
  assert.deepEqual(r, { moves: ['d4', 'd5'], dropped: 3 });
  const s = playAt(['d3', 'd5', 'Nc3', 'e5', 'Nf3'], 2, { from: 'b1', to: 'd2' });
  assert.deepEqual(s, { moves: ['d3', 'd5', 'Nd2', 'e5', 'Ngf3'], dropped: 0 });
});

test('résultat imposé par le mat, selon le camp', () => {
  const mate = replay(['f3', 'e5', 'g4', 'Qh4#']).at(-1)!.after;
  assert.equal(forcedResult(mate, 'b'), 'win');
  assert.equal(forcedResult(mate, 'w'), 'loss');
  assert.equal(forcedResult(replay(['e4'])[0].after, 'w'), null);
});

test('partie saisie : même format qu’une partie en ligne', () => {
  const g = otbToGame(game(), 'baptiste');
  assert.equal(g.black.username, 'baptiste');
  assert.equal(g.white.username, 'Paul  Le Fou');
  assert.equal(outcomeFor(g, 'baptiste'), 'win');
  assert.equal(outcomeFor(otbToGame(game({ result: 'draw' }), 'baptiste'), 'baptiste'), 'draw');
  assert.equal(outcomeFor(otbToGame(game({ result: 'loss', color: 'w' }), 'baptiste'), 'baptiste'), 'loss');
  assert.equal(g.end_time, Date.UTC(2026, 11, 20, 12) / 1000);
  // Corriger un coup change l'identifiant (nouvelle analyse) ; corriger l'adversaire, non.
  assert.notEqual(otbToGame(game({ moves: ['e4'] }), 'b').url, g.url);
  assert.equal(otbToGame(game({ opponent: 'Zoé' }), 'b').url, g.url);
  assert.equal(otbToGame(game({ opponent: '' }), '').black.username, 'Moi');
});

test('synchronisation : la version la plus récente d’une partie saisie gagne', () => {
  const key = 'chess-review:otb-games';
  const mem = new Map([[key, JSON.stringify([game({ opponent: 'ancien' }), game({ id: 'x2', date: '2026-12-22' })])]]);
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  mergeInto(store, { [key]: JSON.stringify([game({ opponent: 'nouveau', updated: 2 }), game({ id: 'x3', date: '2026-12-24' })]) });
  assert.deepEqual(JSON.parse(mem.get(key)!).map((g: OtbGame) => g.id + g.opponent.slice(0, 7)), ['x3Paul "L', 'x2Paul "L', 'x1nouveau']);
});
