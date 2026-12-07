import type { CornerKind, SegmentDef, TrackDef } from '../types';
import { AUS_PIT_PATH, AUS_REAL_GRID, AUS_SEGMENTS } from './australia.geo';

/**
 * Albert Park Circuit, Melbourne — 2026 configuration (5.278 km, 58 laps, 14 turns, clockwise).
 *
 * Calibrated against OpenF1 data for the 2026 Australian GP (see scripts/openf1/):
 *  - outline, mini-sector boundaries and relative mini-sector times from Russell's lap 39 GPS + speed trace
 *  - sector split 29.1 / 17.7 / 36.0 s, pit-lane geometry from Leclerc's lap-25 stop
 *  - race pace, fuel/evolution slope and tyre degradation from a least-squares fit over ~700 green laps
 */
const META: { name: string; sector: 0 | 1 | 2; kind: CornerKind; dir: 'L' | 'R' | '-'; pass: number; label?: string }[] = [
  { name: 'Pit straight', sector: 0, kind: 'straight', dir: '-', pass: 0 },
  { name: 'T1–T2', sector: 0, kind: 'medium', dir: 'R', pass: 0.55, label: 'T1' },
  { name: 'Run to T3', sector: 0, kind: 'straight', dir: '-', pass: 0 },
  { name: 'T3', sector: 0, kind: 'slow', dir: 'R', pass: 0.5, label: 'T3' },
  { name: 'T4', sector: 0, kind: 'medium', dir: 'L', pass: 0.05, label: 'T4' },
  { name: 'T5 (flat)', sector: 0, kind: 'straight', dir: 'R', pass: 0, label: 'T5' },
  { name: 'T6', sector: 1, kind: 'fast', dir: 'R', pass: 0, label: 'T6' },
  { name: 'T7–T8', sector: 1, kind: 'fast', dir: 'L', pass: 0, label: 'T7' },
  { name: 'Lakeside', sector: 1, kind: 'straight', dir: '-', pass: 0 },
  { name: 'T9–T10', sector: 2, kind: 'fast', dir: 'R', pass: 0.3, label: 'T9' },
  { name: 'Run to T11', sector: 2, kind: 'straight', dir: '-', pass: 0 },
  { name: 'T11', sector: 2, kind: 'slow', dir: 'R', pass: 0.45, label: 'T11' },
  { name: 'T12', sector: 2, kind: 'fast', dir: 'L', pass: 0.03, label: 'T12' },
  { name: 'T13', sector: 2, kind: 'slow', dir: 'R', pass: 0.15, label: 'T13' },
  { name: 'T14', sector: 2, kind: 'medium', dir: 'R', pass: 0.02, label: 'T14' },
  { name: 'Exit to line', sector: 2, kind: 'straight', dir: '-', pass: 0 },
];

const segments: SegmentDef[] = META.map((m, i) => {
  const g = AUS_SEGMENTS[i];
  return { ...m, length: g.length, time: g.time, speed: Math.round((g.length / g.time) * 3.6), path: g.path };
});

export const australia: TrackDef = {
  id: 'aus',
  name: 'Australian Grand Prix — Albert Park',
  shortName: 'Melbourne',
  laps: 58,
  length: 5278,
  // zero fuel, warm new softs, quickest car — fitted so a full race reproduces the real lap times
  refLap: 81.65,
  // committed to the pit lane when entering 'Exit to line' (pit entry is just after T14)
  pitEntrySeg: 15,
  // the lane runs alongside the main straight: garages are before the line, exit merges before T1
  pitSegs: [15, 0],
  boxSegPos: 0,
  laneDelta: 16.7,
  defaultTrackTemp: 36,
  airTemp: 24,
  compoundNames: { H: 'C3', M: 'C4', S: 'C5' },
  fuelEffect: 0.025,
  evolution: 0.6,
  raceFuel: 70,
  tyreBias: [1.02, 0.95, 1.06, 0.97],
  incidentRate: 1.15,
  scLapTimeFactor: 1.6,
  vscLapTimeFactor: 1.45,
  notes: [
    'Map, mini-sectors and sector splits from real 2026 GPS/timing data (OpenF1).',
    'Overtaking into T1, T3, the T9–T10 chicane (after the lakeside run) and T11.',
    'Pit lane alongside the main straight: entry after T14, exit before T1. Real green-flag loss ≈ 20 s.',
    'Very low degradation in 2026: leaders ran 47 laps on Hards, some cars 25 laps on Softs.',
    'The 2026 race had three VSCs (laps 12, 18, 34) and no full Safety Car.',
  ],
  segments,
  pitPath: AUS_PIT_PATH,
  realGrid: AUS_REAL_GRID,
  realRace: {
    dns: ['PIA', 'HUL'],
    retire: [
      { driver: 'HAD', lap: 11, seg: 9, reason: 'Stopped on track (lap 11)' },
      { driver: 'BOT', lap: 16, seg: 15, reason: 'Retired (lap 16)' },
      { driver: 'ALO', lap: 22, seg: 15, reason: 'Retired (lap 22)' },
      { driver: 'STR', lap: 44, seg: 15, reason: 'Retired (lap 44)' },
    ],
    neutral: [
      { kind: 'vsc', start: 942, end: 1181 },
      { kind: 'vsc', start: 1589, end: 1740 },
      { kind: 'vsc', start: 2934, end: 2972 },
    ],
  },
};
