import { classify, createRace, fmtLap, runToEnd } from '../src/sim/engine';
import { getTrack } from '../src/sim/track';

const seed = Number(process.argv[2] ?? 42);
const t0 = performance.now();
const st = createRace({ trackId: 'aus', playerDriver: 'LEC', seed, trackTemp: 34, incidentRate: 1, playerAutopilot: true, controlTeammate: false });
st.headless = false;
runToEnd(st);
const ms = performance.now() - t0;
const tr = getTrack('aus');
console.log(`sim ${ms.toFixed(0)} ms, finished=${st.finished}`);
for (const [i, idx] of classify(st).entries()) {
  const c = st.cars[idx];
  const stints = c.stints.map((s) => `${s.compound}${s.startLap}-${s.endLap ?? tr.laps}`).join(' ');
  const total = c.finishTime ? c.finishTime.toFixed(1) : c.dnfReason;
  const green = c.laps.filter((l) => l.flag === 'green' && !l.pitIn && !l.pitOut && l.lap > 1).map((l) => l.time);
  console.log(`${String(i + 1).padStart(2)} ${c.driver} grid ${String(c.gridPos).padStart(2)} laps ${c.laps.length} ${total} best ${fmtLap(c.bestLap)} med ${fmtLap(green.sort()[Math.floor(green.length / 2)])} fuel ${c.fuel.toFixed(2)} ${stints}`);
}
for (const e of st.events.filter((e) => e.kind !== 'pass' && e.kind !== 'fastest')) console.log(`L${e.lap} ${e.text}`);
const lec = st.cars.find((c) => c.driver === 'LEC')!;
console.log(lec.laps.map((l) => `${l.lap}:${l.time.toFixed(2)}${l.compound}${l.pitIn ? 'IN' : ''}${l.pitOut ? 'OUT' : ''} w${l.wear.toFixed(2)} g${l.avgGapAhead.toFixed(1)}`).join('  '));
