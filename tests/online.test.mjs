import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const runtime = {};
runInNewContext(readFileSync(new URL('../score-script.js', import.meta.url), 'utf8'), runtime);
const game = runtime.game;
const entrants = (size) => Array.from({ length: size }, (_, index) => ({ id: `p${index}`, name: `Player ${index + 1}`, elo: 1200 }));

function authority(opts, count = 2) {
  let now = 1000000;
  let state;
  const players = entrants(count);
  const base = { sessionId: 'test-table', players, ...opts };
  const context = () => ({ ...base, now, random: 0.6344, sessionState: state && structuredClone(state) });
  const apply = (reply) => {
    if (reply.sessionState) state = structuredClone(reply.sessionState);
    return reply;
  };
  const creation = apply(game.createSession(context()));
  return {
    creation, get state() { return state; },
    send(from, data) { return apply(game.onPlayerMessage({ ...context(), message: { from, data } })); },
    tick(delta) { now += delta; return apply(game.onTick(context())); },
  };
}

test('friends room enforces seats and command order and keeps the dice stream private', () => {
  const game = authority({ room: { metadata: null } }, 4);
  assert.equal(game.creation.ok, true);
  const view = game.send('p0', { type: 'sync' }).broadcast[0].data;
  assert.equal(view.table.seed, undefined);
  assert.equal(view.table.rng, undefined);
  assert.equal(view.table.players.length, 4);
  assert.equal(game.send('p1', { type: 'roll', id: 1 }).ok, false);
  assert.equal(game.send('p0', { type: 'result', scores: { 'weekly-dice': 300 } }).ok, false);
  assert.equal(game.send('p0', { type: 'roll', id: 1 }).ok, true);
  assert.equal(game.send('p0', { type: 'roll', id: 1 }).ok, false);
  assert.equal(game.send('p0', { type: 'score', id: 2, category: 'peaks' }).ok, true);
  assert.equal(game.state.summary.turnPlayerId, 'p1');
});

test('play and wait preserves the seat and full card after reconnect', () => {
  const table = authority();
  assert.equal(table.state.mode, 'async');
  table.send('p0', { type: 'roll', id: 1 });
  table.send('p0', { type: 'score', id: 2, category: 'open-snow' });
  assert.equal(table.tick(6 * 60 * 60 * 1000).result, undefined);
  const sync = table.send('p1', { type: 'sync' }).broadcast[0];
  assert.deepEqual(Array.from(sync.to), ['p1']);
  assert.equal(sync.data.table.current, 1);
  assert.equal(sync.data.table.players[0].scores['open-snow'], table.state.table.players[0].scores['open-snow']);
  assert.equal(table.tick(49 * 60 * 60 * 1000).result.reason, 'turn-timeout');
});

test('ranked cards write only authentic totals to the weekly board and update Elo', () => {
  assert.equal(game.queues[0].key, 'duel');
  const ranked = authority({ matchmaking: { queue: 'duel' } });
  assert.equal(ranked.state.mode, 'ranked');
  let ending;
  for (let turn = 0; turn < 26; turn++) {
    const table = ranked.state.table;
    const from = `p${table.current}`;
    const category = Object.entries(table.players[table.current].scores).find(([, value]) => value === null)[0];
    assert.equal(ranked.send(from, { type: 'roll', id: table.nextCmdId }).ok, true);
    ending = ranked.send(from, { type: 'score', id: table.nextCmdId + 1, category });
    assert.equal(ending.ok, true);
  }
  assert.equal(ending.result.reason, 'cards-complete');
  const ratings = Object.values(ending.eloUpdates).sort((a, b) => a - b);
  assert.deepEqual(ratings, [1184, 1216]);
  for (const [id, total] of Object.entries(ending.scores['weekly-dice'])) {
    assert.equal(total, ranked.state.rankings.find((entry) => `p${entry.player}` === id).grand);
  }
  const legacy = authority({}, 1);
  assert.equal(legacy.send('p0', { type: 'result', scores: { 'weekly-dice': 300 } }).ok, false);
  assert.equal(legacy.send('p0', { type: 'result', scores: { 'high-score': 145 } }).scores['high-score'].p0, 145);
});

function playStage(table) {
  const stage = table.state.stage;
  for (const person of table.state.people.filter((p) => p.alive)) {
    const categories = Object.keys(person.card.players[0].scores);
    for (const category of categories) {
      const card = table.state.people[person.seat].card;
      assert.equal(table.send(person.id, { type: 'roll', id: card.nextCmdId, stage }).ok, true);
      assert.equal(table.send(person.id, { type: 'score', id: card.nextCmdId + 1, category, stage }).ok, true);
    }
  }
}

test('championship advances the two highest scores from four completed cards to a fresh full-card final', () => {
  const match = authority({ room: { metadata: { fiveDice: 'championship' } } }, 4);
  assert.equal(match.creation.ok, true);
  const initial = match.send('p0', { type: 'sync' }).broadcast[0].data;
  assert.equal(Object.keys(initial.table.players[0].scores).length, 13);
  assert.equal(initial.table.rng, undefined);
  playStage(match);
  assert.equal(match.state.stage, 2);
  const eliminated = match.state.people.filter((p) => !p.alive);
  const advancing = match.state.people.filter((p) => p.alive);
  assert.equal(eliminated.length, 2);
  assert.equal(advancing.length, 2);
  assert.equal(match.send(eliminated[0].id, { type: 'roll', id: 1, stage: 2 }).ok, false);
  assert.equal(match.send(advancing[0].id, { type: 'roll', id: 1, stage: 1 }).ok, false);
  playStage(match);
  assert.equal(match.state.finished, true);
  assert.ok(advancing.some((p) => p.seat === match.state.winner));
});

test('survivor accepts simultaneous three-box cards and eliminates on pace', () => {
  const match = authority({ room: { metadata: { fiveDice: 'survivor' } } }, 16);
  assert.equal(match.creation.ok, true);
  for (const id of ['p0', 'p1', 'p15']) {
    const view = match.send(id, { type: 'sync' }).broadcast[0].data;
    assert.equal(Object.keys(view.table.players[0].scores).length, 3);
    assert.equal(match.send(id, { type: 'roll', id: 1, stage: 1 }).ok, true);
    assert.equal(match.send(id, { type: 'score', id: 2, stage: 1, category: 'open-snow' }).ok, true);
  }
  assert.equal(match.tick(90000).ok, true);
  assert.equal(match.state.stage, 2);
  assert.equal(match.state.people.filter((p) => p.alive).length, 8);
  assert.equal(match.tick(90000).ok, true);
  assert.equal(match.state.stage, 3);
  assert.equal(match.state.people.filter((p) => p.alive).length, 4);
  assert.equal(match.tick(90000).result.reason, 'contest-complete');
});
