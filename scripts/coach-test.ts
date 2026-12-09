/**
 * Learning-mode checks: which coach cards a race produces, and that turning learning mode on doesn't change
 * the race at all.
 *   npx tsx scripts/coach-test.ts [driver] [seeds]
 */
import { advanceTo, createRace } from '../src/sim/engine';
import type { RaceConfig, SimState } from '../src/sim/types';

const driver = process.argv[2] ?? 'LEC';
const seeds = Number(process.argv[3] ?? 4);
const sig = (st: SimState) => st.cars.map((c) => `${c.driver}:${c.finishTime?.toFixed(4) ?? c.dnfReason}:${c.pitStops}`).join(' ');

function run(cfg: RaceConfig) {
  const st = createRace(cfg);
  st.headless = false; // the coach only runs for the live race, not for what-if workers
  advanceTo(st, 4 * 3600);
  return st;
}

let total = 0;
for (let seed = 1; seed <= seeds; seed++) {
  for (const scenario of ['random', 'real'] as const) {
    const base: RaceConfig = { trackId: 'aus', playerDriver: driver, seed, trackTemp: 34, incidentRate: 1, playerAutopilot: true, controlTeammate: false, scenario, realGrid: scenario === 'real', racingIncidents: scenario === 'real' ? 0 : 1 };
    const off = run(base);
    const on = run({ ...base, learning: true });
    const same = sig(off) === sig(on);
    const ms = on.coach.moments;
    total += ms.length;
    console.log(`\nseed ${seed} ${scenario}: ${ms.length} cards, race identical with learning on: ${same}`);
    for (const m of ms) console.log(`  L${String(m.lap).padStart(2)} [${m.kind}] ${m.title}${m.pick ? `  → ${m.pick}` : ''}`);
  }
}
console.log(`\naverage ${(total / (seeds * 2)).toFixed(1)} cards per race`);

// Driving yourself: a player who always takes the strategist's pick should get a sensible race.
import { applyCoachChoice } from '../src/sim/coach';
import { classify } from '../src/sim/engine';
for (let seed = 1; seed <= seeds; seed++) {
  const st = createRace({ trackId: 'aus', playerDriver: driver, seed, trackTemp: 34, incidentRate: 1, playerAutopilot: false, controlTeammate: false, learning: true });
  st.headless = false;
  let seen = 0;
  while (!st.finished) {
    advanceTo(st, st.t + 0.5);
    for (; seen < st.coach.moments.length; seen++) {
      const m = st.coach.moments[seen];
      if (m.pick) applyCoachChoice(st, m, m.pick);
    }
  }
  const c = st.cars.find((x) => x.driver === driver)!;
  const auto = run({ trackId: 'aus', playerDriver: driver, seed, trackTemp: 34, incidentRate: 1, playerAutopilot: true, controlTeammate: false });
  const ca = auto.cars.find((x) => x.driver === driver)!;
  const stints = (k: typeof c) => k.stints.map((s) => `${s.compound}${s.startLap}`).join(' ');
  console.log(`\ndriving, seed ${seed}: ${st.coach.moments.length} cards; following the coach → P${classify(st).indexOf(c.idx) + 1} (${stints(c)}), autopilot → P${classify(auto).indexOf(ca.idx) + 1} (${stints(ca)})`);
  for (const m of st.coach.moments) console.log(`  L${String(m.lap).padStart(2)} [${m.kind}] ${m.title}${m.pick ? `  → ${m.pick}` : ''}`);
}
