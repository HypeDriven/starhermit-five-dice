// BOARDS:BEGIN — JSON, read by tools/leaderboards.mjs to create the boards.
var BOARDS = {
  "high-score": { "name": "High score", "scoreType": "integer", "sortDirection": "desc", "minScore": 0, "maxScore": 10000 },
  "weekly-dice": { "name": "Weekly dice league", "scoreType": "integer", "sortDirection": "desc", "minScore": 0, "maxScore": 375, "resetSchedule": "weekly" }
};
// BOARDS:END

const RANKED_QUEUE = 'duel';
const LIVE_TURN_MS = 3 * 60 * 1000;
const ASYNC_TURN_MS = 48 * 60 * 60 * 1000;

function createOnline(ctx, players, mode) {
  if (players.length < 2 || players.length > 4) return { ok: false, error: 'Choose 2–4 players.' };
  const ids = players.map((p) => p.id);
  const state = {
    kind: 'online', mode, ids, startedAt: ctx.now, deadline: ctx.now + onlineLimit(mode),
    table: createGame({
      seed: `${ctx.sessionId}:${ctx.random}`,
      mode: 'online', goal: { type: 'win' }, players: players.map((p) => ({ name: p.name })),
    }),
  };
  return { ok: true, sessionState: summarizeOnline(state) };
}

function onlineLimit(mode) { return mode === 'async' ? ASYNC_TURN_MS : LIVE_TURN_MS; }

function summarizeOnline(state) {
  state.summary = {
    status: state.table.status === 'active' ? 'active' : 'finished',
    turnPlayerId: state.table.status === 'active' ? state.ids[state.table.current] : null,
    deadline: state.deadline,
    moveCount: state.table.tick,
  };
  return state;
}

function onlinePacket(state, to, events = []) {
  const { rng, seed, ...table } = state.table;
  return { to, data: { type: 'dice-table', ids: state.ids, table, mode: state.mode, deadline: state.deadline,
    winner: state.winner ?? null, rankings: state.rankings ?? null, revision: table.tick, events } };
}

function finishOnline(ctx, state, reason, loser = -1, events = []) {
  const table = state.table;
  table.status = 'finished';
  table.terminalReason = reason;
  state.deadline = null;
  summarizeOnline(state);
  const rankings = rankPlayers(table).filter(({ player }) => player !== loser);
  if (loser >= 0) rankings.push(rankPlayers(table).find(({ player }) => player === loser));
  const winner = rankings[0].player;
  state.winner = winner;
  state.rankings = rankings;
  const response = {
    ok: true, sessionState: state,
    broadcast: [onlinePacket(state, 'all', [...events, { type: 'online-finish', rankings, winner }])],
    result: { kind: 'finished', reason },
  };
  if (state.mode === 'ranked') {
    const ids = state.ids;
    const a = ctx.players.find((p) => p.id === ids[0])?.elo ?? 1200;
    const b = ctx.players.find((p) => p.id === ids[1])?.elo ?? 1200;
    const expected = 1 / (1 + 10 ** ((b - a) / 400));
    const swing = Math.round(32 * ((winner === 0 ? 1 : 0) - expected));
    response.eloUpdates = { [ids[0]]: Math.max(100, a + swing), [ids[1]]: Math.max(100, b - swing) };
    if (reason === 'cards-complete') {
      response.scores = { 'weekly-dice': Object.fromEntries(rankings.map((p) => [ids[p.player], p.grand])) };
    }
  }
  return response;
}

function timedOut(state, now) {
  return state.kind === 'online' && state.table.status === 'active' && now >= state.deadline;
}

function onlineCommand(ctx, state, data) {
  const seat = state.ids.indexOf(ctx.message.from);
  if (seat < 0) return { ok: false, error: 'You have no seat at this table.' };
  if (timedOut(state, ctx.now)) return finishOnline(ctx, state, 'turn-timeout', state.table.current);
  if (data.type === 'sync') return { ok: true, broadcast: [onlinePacket(state, [ctx.message.from])] };
  if (state.table.status !== 'active') return { ok: false, error: 'The table is over.' };
  if (data.type === 'resign') return finishOnline(ctx, state, 'gave-up', seat);
  if (seat !== state.table.current) return { ok: false, error: 'Wait for your turn.' };
  const before = state.table;
  const result = applyOnlineTurn(ctx, before, data, state.startedAt);
  if (result.error) return { ok: false, error: result.error };
  state.table = result.state;
  if (state.table.status === 'finished') return finishOnline(ctx, state, 'cards-complete', -1, result.events.filter((e) => e.type !== 'finish'));
  if (before.current !== state.table.current) state.deadline = ctx.now + onlineLimit(state.mode);
  return { ok: true, sessionState: summarizeOnline(state), broadcast: [onlinePacket(state, 'all', result.events)] };
}

function applyOnlineTurn(ctx, before, data, startedAt) {
  if (data.id !== before.nextCmdId) return { error: 'Stale command. Sync again.' };
  if (data.type !== 'roll' && data.type !== 'hold' && data.type !== 'score') return { error: 'Unknown command' };
  // The authoritative stream never reaches clients. Each roll includes fresh server entropy.
  const source = data.type === 'roll' ? { ...before, rng: (before.rng ^ Math.floor(ctx.random * 4294967296)) >>> 0 } : before;
  const result = applyCommand(source, { type: data.type, id: data.id, at: ctx.now - startedAt, index: data.index, category: data.category });
  const error = result.error ?? result.events?.find((event) => event.type === 'invalid')?.reason;
  return error ? { error } : result;
}

function singlePlayerResult(ctx, data) {
  const score = data.scores?.['high-score'];
  if (data.type !== 'result' || !Number.isInteger(score) || score < 0 || score > BOARDS['high-score'].maxScore)
    return { ok: false, error: 'Invalid score' };
  const from = ctx.message.from;
  return {
    ok: true,
    sessionState: { kind: 'score', summary: { status: 'finished' } },
    scores: { 'high-score': { [from]: score } },
    broadcast: [{ to: [from], data: { type: 'result-ack', accepted: ['high-score'] } }],
    result: { kind: 'finished', reason: 'result' },
  };
}

globalThis.game = {
  tickRateHz: 1,
  persistent: true,
  queues: [{ key: RANKED_QUEUE, teams: 2, teamSize: 1 }],

  createSession(ctx) {
    const humans = ctx.players.filter((p) => !p.ai);
    if (ctx.room) {
      const mode = ctx.room.metadata?.fiveDice;
      if (mode === 'championship' || mode === 'survivor') return createContest(ctx, humans, mode);
      return createOnline(ctx, humans, 'friends');
    }
    if (ctx.matchmaking?.queue === RANKED_QUEUE) {
      if (humans.length !== 2) return { ok: false, error: 'Ranked tables require two players.' };
      return createOnline(ctx, humans, 'ranked');
    }
    if (humans.length >= 2) return createOnline(ctx, humans, 'async');
    return { ok: true, sessionState: { kind: 'score', summary: { status: 'active' } } };
  },

  onPlayerMessage(ctx) {
    const data = ctx.message.data;
    if (!data || typeof data !== 'object') return { ok: false, error: 'Unknown command' };
    const state = ctx.sessionState;
    if (state?.kind === 'online') return onlineCommand(ctx, state, data);
    if (state?.kind === 'contest') return contestAction(ctx, state, data);
    return singlePlayerResult(ctx, data);
  },

  onTick(ctx) {
    const state = ctx.sessionState;
    if (state && timedOut(state, ctx.now)) return finishOnline(ctx, state, 'turn-timeout', state.table.current);
    if (state?.kind === 'contest' && !state.finished && ctx.now >= state.deadline) return endContestStage(ctx, state);
    return { ok: true };
  },
};
