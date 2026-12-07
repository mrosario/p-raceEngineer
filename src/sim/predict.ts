import { bestSet, chooseCompound } from './ai';
import { teamById } from './data/grid2026';
import { classify, currentLap, expectedPitLoss, laneTime, raceGap, segmentPhysics } from './engine';
import { estimatedCar } from './estimate';
import { pendingTime, WING_CHANGE } from './stewards';
import { getTrack } from './track';
import { fitTyres } from './tyres';
import type { CarState, Compound, SimState } from './types';

/**
 * Deterministic free-air projection of a car's next laps from its current tyre/fuel/battery state.
 * `stopAfter` = box at the end of projected lap k (k = 1 means "box this lap").
 */
export function projectCar(st: SimState, src: CarState, nLaps: number, stopAfter?: number, compound?: Compound): number[] {
  const tr = getTrack(st.cfg.trackId);
  const c: CarState = {
    ...src,
    tyres: structuredClone(src.tyres),
    sets: src.sets.map((s) => ({ ...s })),
    paceMode: 'race',
    ersActual: 'balanced',
    otActive: false,
    defending: false,
    puncture: false,
  };
  const team = teamById(c.team);
  const boxSeg = tr.pitSegs[tr.boxSegPos];
  const evo = Math.min(1, st.leaderLap / 15);
  const out: number[] = [];
  for (let L = 1; L <= nLaps; L++) {
    let lapT = 0;
    for (const seg of tr.segs) {
      const inLapPit = stopAfter === L && seg.index >= tr.pitEntrySeg && tr.pitSegs.includes(seg.index);
      const outLapPit = stopAfter !== undefined && stopAfter + 1 === L && seg.index < tr.pitEntrySeg && tr.pitSegs.includes(seg.index);
      if (inLapPit || outLapPit) {
        lapT += laneTime(tr, seg.index);
        if (seg.index === boxSeg) {
          // time penalties are served in the stop; a damaged wing is changed if requested
          lapT += team.pitMean + pendingTime(src) + (src.wingChange && src.damage.wing > 0 ? WING_CHANGE.mean : 0);
          c.damage = { ...c.damage, wing: src.wingChange ? 0 : c.damage.wing };
          const comp = compound ?? chooseCompound(c, tr.laps - currentLap(st, src) - L, undefined, false);
          const set = bestSet(c, comp) ?? { id: -1, compound: comp, usedLaps: 0, available: true };
          c.tyres = fitTyres(set);
        }
        continue;
      }
      lapT += segmentPhysics(tr, c, seg, Infinity, { flag: 'green', rng: null, scLeader: false, launch: false, evo, trackTemp: st.trackTemp }).time;
    }
    c.tyres.age++;
    c.tyres.stintLaps++;
    out.push(lapT);
  }
  return out;
}

const cum = (a: number[], k: number) => a.slice(0, k).reduce((x, y) => x + y, 0);

export interface RejoinRow {
  stopLap: number;
  pos: number;
  ahead: { driver: string; gap: number } | null;
  behind: { driver: string; gap: number } | null;
  /** within 1.5 s of a car ahead that is not on fresher tyres */
  traffic: boolean;
}

/** If we box at the end of lap N (N = this lap .. +k), where do we come out? Free-air, others don't stop. */
export function pitWindow(st: SimState, carIdx: number, horizon = 8, compound?: Compound): RejoinRow[] {
  const tr = getTrack(st.cfg.trackId);
  const me = st.cars[carIdx];
  const lap = currentLap(st, me);
  const others = st.cars.filter((o) => o !== me && o.status === 'running');
  const H = Math.min(horizon, tr.laps - lap);
  if (H < 1) return [];
  const mine = projectCar(st, me, H + 1);
  // rivals are projected from our estimate of their tyres and fuel, not their true state
  const proj = new Map(others.map((o) => [o.idx, projectCar(st, estimatedCar(st, o), H + 1)]));
  const loss = expectedPitLoss(st, me) + pendingTime(me) + (me.wingChange && me.damage.wing > 0 ? WING_CHANGE.mean : 0);
  const rows: RejoinRow[] = [];
  for (let k = 1; k <= H; k++) {
    // gap of each car relative to us after our stop (positive = they're behind us)
    const rel: { o: CarState; g: number }[] = [];
    for (const o of others) {
      const rg = raceGap(st, me, o);
      if (rg.laps !== 0) continue;
      const g = rg.gap + cum(proj.get(o.idx)!, k) - cum(mine, k) - loss;
      rel.push({ o, g });
    }
    // cars that are lapping us also count as "ahead" in race order
    const lapping = others.filter((o) => raceGap(st, o, me).laps > 0).length;
    const ahead = rel.filter((r) => r.g < 0).sort((a, b) => b.g - a.g);
    const behind = rel.filter((r) => r.g >= 0).sort((a, b) => a.g - b.g);
    const a = ahead[0];
    rows.push({
      stopLap: lap + k - 1,
      pos: ahead.length + lapping + 1,
      ahead: a ? { driver: a.o.driver, gap: -a.g } : null,
      behind: behind[0] ? { driver: behind[0].o.driver, gap: behind[0].g } : null,
      traffic: !!a && -a.g < 1.5,
    });
  }
  return rows;
}

/**
 * Undercut / overcut matrix vs one rival: final gap (s) after both have stopped, for each combination of
 * stop laps. Negative = we end up ahead. Free-air, no traffic.
 */
export function undercutMatrix(st: SimState, meIdx: number, rivalIdx: number, span = 6) {
  const tr = getTrack(st.cfg.trackId);
  const me = st.cars[meIdx];
  const rv = st.cars[rivalIdx];
  const lap = currentLap(st, me);
  const n = Math.max(1, Math.min(span, tr.laps - lap - 1));
  const H = n + 3;
  // gap: positive = we are behind the rival
  const rg = raceGap(st, rv, me);
  const g0 = rg.laps === 0 ? rg.gap : NaN;
  const mine = Array.from({ length: n }, (_, i) => cum(projectCar(st, me, H, i + 1), H));
  const rvEst = estimatedCar(st, rv);
  const theirs = Array.from({ length: n }, (_, j) => cum(projectCar(st, rvEst, H, j + 1), H));
  const grid = mine.map((m) => theirs.map((r) => g0 + m - r));
  return { laps: Array.from({ length: n }, (_, i) => lap + i), gap0: g0, grid };
}

/** Where on track would we be if we were `loss` seconds further back — the pit-rejoin "ghost". */
export function ghostLocation(st: SimState, c: CarState, loss: number): { seg: number; frac: number } | null {
  const tr = getTrack(st.cfg.trackId);
  const tau = st.t - loss;
  if (tau < 0) return null;
  if (tau >= c.cross[c.progress]) {
    return { seg: c.seg, frac: (tau - c.segEnter) / Math.max(0.01, c.segExit - c.segEnter) };
  }
  let lo = 0;
  let hi = c.progress;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c.cross[mid] <= tau) lo = mid;
    else hi = mid;
  }
  return { seg: lo % tr.nSeg, frac: (tau - c.cross[lo]) / Math.max(0.01, c.cross[lo + 1] - c.cross[lo]) };
}

/** Gap to the leader (s) at the latest timing point, or laps down. */
export function gapToLeader(st: SimState, c: CarState) {
  const order = classify(st);
  const lead = st.cars[order[0]];
  return raceGap(st, lead, c);
}
