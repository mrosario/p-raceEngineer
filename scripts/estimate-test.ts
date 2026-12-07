// How well does the lap-time tyre estimate match the true (hidden) wear? Usage: npx tsx scripts/estimate-test.ts [races]
import { advanceTo, createRace } from '../src/sim/engine';
import { estimateTyres } from '../src/sim/estimate';
import { getTrack } from '../src/sim/track';
import { COMPOUNDS, maxWear } from '../src/sim/tyres';

const races = Number(process.argv[2] ?? 8);
const tr = getTrack('aus');
const rows: { stintLaps: number; err: number; inside: boolean; conf: string; lifeErr: number }[] = [];
for (let seed = 1; seed <= races; seed++) {
  const st = createRace({ trackId: 'aus', playerDriver: 'LEC', seed, trackTemp: 36, incidentRate: 0, playerAutopilot: true, controlTeammate: false, realGrid: true }, true);
  st.humans = [];
  for (const T of [900, 1500, 2100, 2700, 3300, 3900, 4500]) {
    advanceTo(st, T);
    for (const c of st.cars) {
      if (c.status !== 'running' || c.tyres.stintLaps < 2) continue;
      const e = estimateTyres(st, c);
      const trueW = c.tyres.wear.reduce((a, b) => a + b, 0) / 4;
      const trueLeft = ((1 - maxWear(c.tyres)) * COMPOUNDS[c.tyres.compound].life);
      rows.push({ stintLaps: c.tyres.stintLaps, err: e.wear - trueW, inside: trueW >= e.wearLo - 0.02 && trueW <= e.wearHi + 0.02, conf: e.confidence, lifeErr: e.lifeLeft - trueLeft });
    }
  }
}
const bucket = (lo: number, hi: number) => rows.filter((r) => r.stintLaps >= lo && r.stintLaps < hi);
const stat = (rs: typeof rows) => {
  const n = rs.length || 1;
  const bias = rs.reduce((a, r) => a + r.err, 0) / n;
  const rmse = Math.sqrt(rs.reduce((a, r) => a + r.err ** 2, 0) / n);
  const lifeBias = rs.reduce((a, r) => a + r.lifeErr, 0) / n;
  const lifeRmse = Math.sqrt(rs.reduce((a, r) => a + r.lifeErr ** 2, 0) / n);
  const cover = rs.filter((r) => r.inside).length / n;
  const abs = rs.map((r) => Math.abs(r.lifeErr)).sort((a, b) => a - b);
  const med = abs[Math.floor(abs.length / 2)] ?? 0;
  return `n=${String(rs.length).padStart(4)}  wear bias ${bias >= 0 ? '+' : ''}${bias.toFixed(3)} rmse ${rmse.toFixed(3)}  life-left bias ${lifeBias >= 0 ? '+' : ''}${lifeBias.toFixed(1)} rmse ${lifeRmse.toFixed(1)} median |err| ${med.toFixed(1)} laps  range covers truth ${(cover * 100).toFixed(0)}%`;
};
console.log(`${tr.name}: ${races} races`);
for (const [lo, hi] of [[2, 6], [6, 12], [12, 20], [20, 99]]) console.log(`stint lap ${lo}-${hi - 1}`.padEnd(16), stat(bucket(lo, hi)));
for (const c of ['prior', 'low', 'medium', 'high']) console.log(`conf ${c}`.padEnd(16), stat(rows.filter((r) => r.conf === c)));
console.log('all'.padEnd(16), stat(rows));
