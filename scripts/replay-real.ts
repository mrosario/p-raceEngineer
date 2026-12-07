// Run the scripted real-race scenario many times and compare with the real 2026 Australian GP result.
import { classify, createRace, runToEnd } from '../src/sim/engine';
const REAL = ['RUS', 'ANT', 'LEC', 'HAM', 'NOR', 'VER', 'BEA', 'LIN', 'BOR', 'GAS', 'OCO', 'ALB', 'LAW', 'COL', 'SAI', 'PER'];
const N = Number(process.argv[2] ?? 40);
const pos: Record<string, number[]> = {};
const times: number[] = [];
for (let s = 1; s <= N; s++) {
  const st = createRace({ trackId: 'aus', playerDriver: 'RUS', seed: s, trackTemp: 36, incidentRate: 1, playerAutopilot: true, controlTeammate: false, scenario: 'real', racingIncidents: 0 }, true);
  runToEnd(st);
  classify(st).forEach((i, k) => (pos[st.cars[i].driver] ??= []).push(st.cars[i].status === 'dnf' ? 99 : k + 1));
  times.push(st.cars[classify(st)[0]].finishTime!);
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
console.log('winner time median', med(times).toFixed(1), 'real 4986.8');
console.log('driver  real  sim-median  sim-range');
for (const [k, d] of REAL.entries()) { const p = pos[d]; console.log(`${d}     ${String(k + 1).padStart(2)}    ${String(med(p)).padStart(3)}        ${Math.min(...p)}-${Math.max(...p)}`); }
