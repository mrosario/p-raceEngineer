import { advanceTo, classify, createRace } from '../src/sim/engine';
import { pitWindow, projectCar, undercutMatrix } from '../src/sim/predict';
import { runWhatIf } from '../src/sim/whatif';

const st = createRace({ trackId: 'aus', playerDriver: 'LEC', seed: 5, trackTemp: 34, incidentRate: 1, playerAutopilot: false, controlTeammate: false });
advanceTo(st, 82 * 14);
const me = st.cars.find((c) => c.driver === 'LEC')!;
const order = classify(st);
console.log('order', order.map((i) => st.cars[i].driver).join(' '), 'me lap', me.progress / 17);
console.log('proj', projectCar(st, me, 5).map((x) => x.toFixed(2)).join(' '));
console.log('proj stop2', projectCar(st, me, 5, 2, 'H').map((x) => x.toFixed(2)).join(' '));
console.table(pitWindow(st, me.idx, 6, 'H'));
const myPos = order.indexOf(me.idx);
const rival = st.cars[order[myPos - 1] ?? order[myPos + 1]];
const m = undercutMatrix(st, me.idx, rival.idx, 5);
console.log('vs', rival.driver, 'gap0', m.gap0.toFixed(2));
m.grid.forEach((row, i) => console.log(m.laps[i], row.map((x) => x.toFixed(1).padStart(6)).join('')));
const t0 = performance.now();
const res = runWhatIf({ state: st, car: me.idx, runs: 12, incidents: true, options: [
  { label: 'AI', stops: null },
  { label: 'L16 H', stops: [{ lap: 16, compound: 'H' }] },
  { label: 'L20 H', stops: [{ lap: 20, compound: 'H' }] },
  { label: 'L26 H', stops: [{ lap: 26, compound: 'H' }] },
] });
console.log('whatif ms', (performance.now() - t0).toFixed(0));
for (const r of res) console.log(r.label, r.meanPos.toFixed(2), r.meanTime.toFixed(1), r.positions.join(','));
