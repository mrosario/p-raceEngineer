import { getTrack } from '../sim/track';
import type { CarState, LapRecord, SimState } from '../sim/types';

/**
 * Live-timing colours, as on the F1 timing screens:
 *  purple = fastest of anyone in the race, green = the driver's own best, yellow = slower than that.
 */
export type TimingColor = 'purple' | 'green' | 'yellow' | 'none';

export function timingColor(t: number | undefined, overall: number, personal: number): TimingColor {
  if (t === undefined || !isFinite(t)) return 'none';
  if (t <= overall + 1e-6) return 'purple';
  if (t <= personal + 1e-6) return 'green';
  return 'yellow';
}

const cleanLap = (l: LapRecord) => !l.pitIn && !l.pitOut && l.flag === 'green' && l.lap > 1;

/** Best sector times (3 sectors): overall and per car, from green-flag laps. */
export function bestSectors(st: SimState) {
  const overall = [Infinity, Infinity, Infinity];
  const perCar = st.cars.map((c) => {
    const b = [Infinity, Infinity, Infinity];
    for (const l of c.laps) {
      if (!cleanLap(l)) continue;
      for (let k = 0; k < 3; k++) b[k] = Math.min(b[k], l.sectors[k]);
    }
    for (let k = 0; k < 3; k++) overall[k] = Math.min(overall[k], b[k]);
    return b;
  });
  return { overall, perCar };
}

export interface LiveCell {
  t: number | undefined;
  /** from the lap in progress (true) or carried over from the last completed lap (false) */
  live: boolean;
  /** run in the pit lane or under SC/VSC: no colour */
  neutral: boolean;
}

/**
 * Mini-sector cells for the lap in progress. Mini-sectors already done this lap are live; the rest
 * show the previous lap's time, dimmed.
 */
export function liveMinis(st: SimState, c: CarState): LiveCell[] {
  const tr = getTrack(st.cfg.trackId);
  const last = c.laps.at(-1);
  const lastNeutral = !last || !cleanLap(last);
  return tr.segs.map((_, i) => {
    const live = c.status === 'running' && i < c.seg;
    if (live) return { t: c.curSegs[i], live, neutral: st.flag !== 'green' || c.outLap || c.progress < tr.nSeg };
    return { t: last?.segs[i], live: false, neutral: lastNeutral };
  });
}

/** Sector times for the lap in progress where complete, else the last lap's. */
export function liveSectors(st: SimState, c: CarState): LiveCell[] {
  const tr = getTrack(st.cfg.trackId);
  const last = c.laps.at(-1);
  const lastNeutral = !last || !cleanLap(last);
  return [0, 1, 2].map((k) => {
    const idx = tr.segs.map((s, i) => (s.sector === k ? i : -1)).filter((i) => i >= 0);
    const done = c.status === 'running' && idx.every((i) => i < c.seg);
    if (done) {
      return { t: idx.reduce((a, i) => a + c.curSegs[i], 0), live: true, neutral: st.flag !== 'green' || c.outLap || c.progress < tr.nSeg };
    }
    return { t: last?.sectors[k], live: false, neutral: lastNeutral };
  });
}
