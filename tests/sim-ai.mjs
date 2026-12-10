// Average solo card of each AI level: node tests/sim-ai.mjs [games]
import { createGame, applyCommand, cardTotals } from '../js/rules.js';
import { aiStep } from '../js/ai.js';
const games = Number(process.argv[2] ?? 200);
for (const d of ['ember', 'hearth', 'summit']) {
  let total = 0;
  const t0 = Date.now();
  for (let g = 0; g < games; g++) {
    let s = createGame({ seed: `sim-${g}`, players: [{ name: 'AI', isAI: true, difficulty: d }] });
    while (s.status === 'active') for (const c of aiStep(s, d)) {
      const r = applyCommand(s, { id: s.nextCmdId, at: s.clock, ...c });
      if (r.error) throw new Error(r.error);
      s = r.state;
    }
    total += cardTotals(s, 0).grand;
  }
  console.log(d, (total / games).toFixed(1), `${((Date.now() - t0) / games).toFixed(0)} ms/game`);
}
