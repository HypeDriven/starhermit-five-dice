const CONTESTS = {
  championship: { min: 4, max: 8, stages: 2, duration: 15 * 60 * 1000 },
  survivor: { min: 4, max: 16, stages: 3, duration: 90 * 1000,
    cards: [
      ['embers', 'beams', 'open-snow'],
      ['triple-hearth', 'ridge-path', 'open-snow'],
      ['full-lodge', 'summit-trail', 'avalanche'],
    ] },
};

function contestCard(ctx, state, person) {
  const chosen = CONTESTS[state.mode].cards?.[state.stage - 1];
  return createGame({
    seed: `${ctx.sessionId}:${state.stage}:${person.id}:${ctx.random}`,
    mode: state.mode,
    players: [{ name: person.name }],
    disabledCategories: chosen ? CATEGORIES.filter(({ id }) => !chosen.includes(id)).map(({ id }) => id) : [],
  });
}

function beginContestStage(ctx, state) {
  state.deadline = ctx.now + CONTESTS[state.mode].duration;
  state.stageStartedAt = ctx.now;
  for (const person of state.people) if (person.alive) person.card = contestCard(ctx, state, person);
  return state;
}

function createContest(ctx, players, mode) {
  const spec = CONTESTS[mode];
  if (players.length < spec.min || players.length > spec.max) return { ok: false, error: 'The contest needs more players.' };
  const state = {
    kind: 'contest', mode, stage: 1, revision: 0, finished: false, winner: null,
    people: players.map((p, seat) => ({ id: p.id, name: p.name, seat, alive: true, eliminated: null, card: null })),
    summary: { status: 'active' },
  };
  return { ok: true, sessionState: beginContestStage(ctx, state) };
}

function contestStandings(state) {
  return state.people.map((p) => ({ player: p.seat, name: p.name, ...cardTotals(p.card, 0),
    eliminated: p.eliminated, finished: p.card.status === 'finished', conceded: !!p.conceded }))
    .sort((a, b) => (b.eliminated ?? state.stage + 1) - (a.eliminated ?? state.stage + 1) ||
      Number(a.conceded) - Number(b.conceded) || b.grand - a.grand || a.player - b.player);
}

function contestPacket(state, person, events, standings) {
  const { rng, seed, ...table } = person.card;
  const contest = {
    stage: state.stage, stages: CONTESTS[state.mode].stages, standing: person.seat,
    remaining: state.people.filter((p) => p.alive).length,
    eliminated: person.eliminated, finished: state.finished, winner: state.winner,
    standings,
  };
  return { to: [person.id], data: { type: 'dice-table', ids: [person.id], table, mode: state.mode,
    deadline: state.deadline, winner: state.winner === person.seat ? 0 : null,
    rankings: state.finished ? standings : null, contest, revision: state.revision, events } };
}

function broadcastContest(state, actionFor, events = []) {
  const standings = contestStandings(state);
  return state.people.map((p) => contestPacket(state, p, p.id === actionFor ? events : [], standings));
}

function endContestStage(ctx, state) {
  const alive = state.people.filter((p) => p.alive);
  // An incomplete card gets its current total at the deadline.
  for (const p of alive) {
    if (p.card.status === 'active') {
      if (state.mode === 'championship') p.conceded = true;
      p.card.status = 'finished';
      p.card.terminalReason = 'time-limit';
    }
  }
  const order = alive.slice().sort((a, b) => Number(!!a.conceded) - Number(!!b.conceded) ||
    cardTotals(b.card, 0).grand - cardTotals(a.card, 0).grand || a.seat - b.seat);
  state.revision++;
  if (state.stage === CONTESTS[state.mode].stages || order.filter((p) => !p.conceded).length <= 1) {
    state.winner = order.find((p) => !p.conceded)?.seat ?? null;
    state.finished = true;
    state.deadline = null;
    state.summary.status = 'finished';
    return { ok: true, sessionState: state, broadcast: broadcastContest(state),
      result: { kind: 'finished', reason: 'contest-complete' } };
  }
  const advance = order.filter((p) => !p.conceded).slice(0, Math.ceil(order.length / 2));
  for (const p of alive) if (!advance.includes(p)) {
    p.alive = false;
    p.eliminated = state.stage;
  }
  state.stage++;
  beginContestStage(ctx, state);
  return { ok: true, sessionState: state, broadcast: broadcastContest(state) };
}

function contestAction(ctx, state, data) {
  const p = state.people.find((entry) => entry.id === ctx.message.from);
  if (!p) return { ok: false, error: 'You have no seat at this table.' };
  if (!state.finished && ctx.now >= state.deadline) return endContestStage(ctx, state);
  if (data.type === 'sync') return { ok: true, broadcast: [contestPacket(state, p, [], contestStandings(state))] };
  if (!p.alive || p.card.status !== 'active') return { ok: false, error: 'The card is complete.' };
  if (data.stage !== state.stage) return { ok: false, error: 'Stale command. Sync again.' };
  let events = [];
  if (data.type === 'resign') {
    p.conceded = true;
    p.card.status = 'finished';
    p.card.terminalReason = 'gave-up';
  } else {
    const step = applyOnlineTurn(ctx, p.card, data, state.stageStartedAt);
    if (step.error) return { ok: false, error: step.error };
    p.card = step.state;
    events = step.events.filter((event) => event.type !== 'finish');
  }
  state.revision++;
  if (state.people.every((entry) => !entry.alive || entry.card.status === 'finished')) return endContestStage(ctx, state);
  return { ok: true, sessionState: state, broadcast: broadcastContest(state, p.id, events) };
}
