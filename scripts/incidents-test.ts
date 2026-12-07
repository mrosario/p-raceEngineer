// Rates of contact, damage and penalties over many races. Usage: npx tsx scripts/incidents-test.ts [races] [scenario]
import { createRace, runToEnd } from '../src/sim/engine';

const races = Number(process.argv[2] ?? 30);
const scenario = (process.argv[3] ?? 'random') as 'random' | 'real';
const count: Record<string, number> = {};
const add = (k: string, n = 1) => (count[k] = (count[k] ?? 0) + n);
let ms = 0;
for (let seed = 1; seed <= races; seed++) {
  const t0 = performance.now();
  const st = createRace({ trackId: 'aus', playerDriver: 'LEC', seed, trackTemp: 36, incidentRate: 1, playerAutopilot: true, controlTeammate: false, scenario, realGrid: true });
  runToEnd(st);
  ms += performance.now() - t0;
  for (const e of st.events) {
    if (e.text.startsWith('Contact between')) add('contacts');
    if (e.text.includes('no further action')) add('racing incidents');
    if (e.text.includes('front wing damage')) add('AI wing damage');
    if (e.text.includes('PUNCTURE')) add('punctures');
    if (e.text.includes('new front wing')) add('wing changes');
    if (e.text.startsWith('BLACK FLAG')) add('black flags');
    if (e.text.includes('Black and white')) add('black-and-white flags');
  }
  for (const c of st.cars) {
    for (const p of c.penalties) {
      const r = p.reason.replace(/ \(offence \d+\)| with \w+| \(\w+\)/g, '');
      add(`pen: ${p.kind === 'dt' ? 'DT' : p.secs + 's'} ${r}`);
      if (p.addedAtEnd) add('penalties added at flag');
    }
    if (c.damage.floor > 0) add('cars with floor damage at end');
    if (c.damage.wing > 0) add('cars with wing damage at end');
    if (c.damage.mech) add('mech problems');
    if (c.dnfReason?.includes('failure')) add('mech problem → DNF');
    if (c.status === 'dnf' && c.dnfReason === 'Accident') add('crash DNFs');
    add('track limits strikes', c.trackLimits);
  }
}
console.log(`${races} ${scenario} races, ${(ms / races).toFixed(0)} ms each. Per race:`);
for (const [k, v] of Object.entries(count).sort()) console.log(`  ${k.padEnd(48)} ${(v / races).toFixed(2)}`);
