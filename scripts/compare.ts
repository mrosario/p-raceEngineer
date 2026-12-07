// Compare simulated races (real 2026 grid) with the real 2026 Australian GP.
import { classify, createRace, runToEnd } from '../src/sim/engine';
import { DRIVERS, teamById } from '../src/sim/data/grid2026';

const N = Number(process.argv[2] ?? 40);
const real = { winTime: 4986.8, p2: 2.97, p3: 15.5, p5: 51.7, lapped: 10, medianLeaderLap: 83.0, avgStops: 1.3 };
const winT: number[] = [], gaps: number[][] = [], lapped: number[] = [], stops: number[] = [], leadLap: number[] = [], winners: Record<string, number> = {};
const teamLap: Record<string, number[]> = {};
let inOut: number[] = [];
for (let s = 1; s <= N; s++) {
  const st = createRace({ trackId: 'aus', playerDriver: 'LEC', seed: s, trackTemp: 36, incidentRate: 1, playerAutopilot: true, controlTeammate: false, realGrid: true }, true);
  runToEnd(st);
  const o = classify(st);
  const w = st.cars[o[0]];
  winners[w.driver] = (winners[w.driver] ?? 0) + 1;
  winT.push(w.finishTime!);
  gaps.push([1, 2, 4].map((k) => st.cars[o[k]].finishTime! - w.finishTime!));
  lapped.push(st.cars.filter((c) => c.status === 'finished' && c.laps.length < w.laps.length).length);
  stops.push(st.cars.reduce((a, c) => a + c.pitStops, 0) / st.cars.length);
  const g = w.laps.filter((l) => l.flag === 'green' && !l.pitIn && !l.pitOut && l.lap > 1).map((l) => l.time).sort((a, b) => a - b);
  leadLap.push(g[Math.floor(g.length / 2)]);
  for (const c of st.cars) {
    const gl = c.laps.filter((l) => l.flag === 'green' && !l.pitIn && !l.pitOut && l.lap > 1).map((l) => l.time).sort((a, b) => a - b);
    if (gl.length > 10) (teamLap[c.team] ??= []).push(gl.slice(0, gl.length >> 1)[gl.length >> 2]);
    for (const l of c.laps) if (l.pitIn) {
      const nx = c.laps[l.lap];
      const ref = gl[gl.length >> 1];
      if (nx && l.flag === 'green' && nx.flag === 'green' && ref) inOut.push(l.time + nx.time - 2 * ref);
    }
  }
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`runs ${N}`);
console.log(`winner race time  sim median ${med(winT).toFixed(1)}  real ${real.winTime}`);
console.log(`gap P2/P3/P5      sim median ${[0, 1, 2].map((k) => med(gaps.map((g) => g[k])).toFixed(1)).join(' / ')}  real ${real.p2} / ${real.p3} / ${real.p5}`);
console.log(`lapped finishers  sim median ${med(lapped)}  real ${real.lapped}`);
console.log(`stops per car     sim ${avg(stops).toFixed(2)}  real ${real.avgStops}`);
console.log(`leader median lap sim ${med(leadLap).toFixed(2)}  real ${real.medianLeaderLap}`);
console.log(`green pit loss (in+out − 2×median) sim median ${med(inOut).toFixed(1)}  real ≈19.9`);
console.log('winners', winners);
console.log('team fast-half median lap (sim):', Object.entries(teamLap).map(([t, v]) => `${teamById(t).name} ${med(v).toFixed(2)}`).join(', '));
void DRIVERS;
