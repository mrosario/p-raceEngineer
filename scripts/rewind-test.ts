/**
 * Rewind/branch checks: a race resumed from a lap snapshot must match the uninterrupted race exactly,
 * and the step size the UI uses must not change the outcome.
 */
import { advanceTo, createRace } from '../src/sim/engine';
import type { RaceConfig, SimState } from '../src/sim/types';

const cfg: RaceConfig = { trackId: 'aus', playerDriver: 'LEC', seed: 7, trackTemp: 34, incidentRate: 1, playerAutopilot: true, controlTeammate: false };
const sig = (st: SimState) => st.cars.map((c) => `${c.driver}:${c.finishTime?.toFixed(4) ?? c.dnfReason}:${c.pitStops}`).join(' ');

// A: one call
const a = createRace(cfg);
advanceTo(a, 4 * 3600);
// B: small UI-like steps, snapshot at each leader lap
const b = createRace(cfg);
const snaps: SimState[] = [];
let lap = b.leaderLap;
while (!b.finished) {
  advanceTo(b, b.t + 0.37);
  if (b.leaderLap !== lap) {
    lap = b.leaderLap;
    snaps.push(structuredClone(b));
  }
}
console.log('one call vs small steps identical:', sig(a) === sig(b));
// C: resume from the lap-20 snapshot
const c = structuredClone(snaps[19]);
advanceTo(c, 4 * 3600);
console.log('resume from lap 20 identical:', sig(c) === sig(a));
const bytes = JSON.stringify(snaps[40]).length;
console.log(`snapshots ${snaps.length}, lap-41 snapshot ~${(bytes / 1024).toFixed(0)} KB as JSON`);
