import type { Compound, Flag, PaceMode, Segment, TyreSet, TyreState } from './types';

/**
 * Tyre model.
 *
 * Each corner has a carcass (bulk) temperature, a surface temperature and a wear fraction.
 *  - Carcass temperature drives grip: below the compound's working window the tyre is slow
 *    (out-laps, restarts, hard compounds on cool days); above it the tyre is slow AND wears faster
 *    (pushing, following in dirty air).
 *  - Wear gives a roughly linear degradation plus a "cliff" once the tread is nearly used.
 * Lap-time effect is limited by the worse axle.
 */
export interface CompoundSpec {
  name: string;
  color: string;
  /** s/lap slower than soft when both are new and in their window */
  offset: number;
  /** laps of nominal running to reach wear = 1 */
  life: number;
  /** s/lap lost at wear = 1 (linear part) */
  deg: number;
  /** working window (carcass °C) */
  lo: number;
  hi: number;
}

export const COMPOUNDS: Record<Compound, CompoundSpec> = {
  // calibrated to the 2026 Australian GP: ≈ +0.07 / +0.045 / +0.03 s per lap of age, cliff beyond ~80% wear
  S: { name: 'Soft', color: '#FF3B3B', offset: 0, life: 34, deg: 2.4, lo: 85, hi: 105 },
  M: { name: 'Medium', color: '#FFD12E', offset: 0.35, life: 48, deg: 2.15, lo: 92, hi: 112 },
  H: { name: 'Hard', color: '#EDEDED', offset: 0.55, life: 70, deg: 2.1, lo: 97, hi: 118 },
};

export const BLANKET_TEMP = 70;

export const MODE = {
  push: { dt: -0.25, wear: 1.3, heat: 7, fuel: 1.04, soc: -0.1, err: 1.8 },
  race: { dt: 0, wear: 1, heat: 0, fuel: 1, soc: 0, err: 1 },
  manage: { dt: 0.4, wear: 0.78, heat: -5, fuel: 0.97, soc: 0.05, err: 0.7 },
  conserve: { dt: 0.85, wear: 0.65, heat: -9, fuel: 0.9, soc: 0.3, err: 0.6 },
} satisfies Record<PaceMode, { dt: number; wear: number; heat: number; fuel: number; soc: number; err: number }>;

export function fitTyres(set: TyreSet, startTemp = BLANKET_TEMP): TyreState {
  const w = set.usedLaps / COMPOUNDS[set.compound].life;
  return {
    compound: set.compound,
    setId: set.id,
    age: set.usedLaps,
    stintLaps: 0,
    carcass: [startTemp, startTemp, startTemp, startTemp],
    surface: [startTemp - 5, startTemp - 5, startTemp - 5, startTemp - 5],
    wear: [w, w, w, w],
    flatSpot: 0,
  };
}

export function tempPenalty(T: number, c: CompoundSpec): number {
  if (T < c.lo) return Math.min(5, 0.008 * (c.lo - T) ** 2);
  if (T > c.hi) return Math.min(3, 0.004 * (T - c.hi) ** 2);
  return 0;
}

export function wearPenalty(w: number, c: CompoundSpec): number {
  return c.deg * w + (w > 0.8 ? 25 * (w - 0.8) ** 2 : 0);
}

/** Lap-time penalty (s/lap) of this tyre set relative to a new soft in its window. */
export function tyrePenalty(t: TyreState): { total: number; front: number; rear: number; corner: number[] } {
  const c = COMPOUNDS[t.compound];
  const corner = [0, 1, 2, 3].map((i) => wearPenalty(t.wear[i], c) + tempPenalty(t.carcass[i], c));
  const front = (corner[0] + corner[1]) / 2;
  const rear = (corner[2] + corner[3]) / 2;
  const total = c.offset + 0.65 * Math.max(front, rear) + 0.35 * Math.min(front, rear) + t.flatSpot;
  return { total, front, rear, corner };
}

export interface TyreCtx {
  mode: PaceMode;
  /** 0..1 dirty-air intensity */
  dirty: number;
  flag: Flag;
  trackTemp: number;
  fuel: number;
  inPit: boolean;
  tyreMgmt: number;
  bias: [number, number, number, number];
  /** 0..1 how much the track has rubbered in */
  evo: number;
  /** extra front wear (e.g. a damaged front wing makes the fronts slide) */
  frontWear?: number;
}

const SIDE_LOAD = { slow: 3, medium: 4, fast: 5, straight: 0 };
const SURF_SPIKE = { slow: 8, medium: 10, fast: 12, straight: -6 };

/** Advance tyre temperatures and wear through one mini-sector taking dt seconds. */
export function updateTyres(t: TyreState, seg: Segment, dt: number, ctx: TyreCtx): void {
  const c = COMPOUNDS[t.compound];
  const kC = 1 - Math.exp(-dt / 45);
  const kS = 1 - Math.exp(-dt / 5);
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const left = i % 2 === 0;
    let target: number;
    if (ctx.inPit) target = 68;
    else if (ctx.flag === 'sc') target = 48 + 0.5 * ctx.trackTemp;
    else if (ctx.flag === 'vsc') target = 56 + 0.55 * ctx.trackTemp;
    else {
      const side = SIDE_LOAD[seg.kind];
      const sideHeat = seg.dir === 'R' ? (left ? side : -side / 2) : seg.dir === 'L' ? (left ? -side / 2 : side) : 0;
      target =
        72 +
        0.8 * ctx.trackTemp +
        MODE[ctx.mode].heat +
        seg.heat * 10 +
        (front ? 13 : 4) * ctx.dirty +
        (ctx.fuel / 70) * 3 +
        sideHeat;
    }
    t.carcass[i] += (target - t.carcass[i]) * kC;
    const sTarget = target + (ctx.inPit || ctx.flag !== 'green' ? -4 : SURF_SPIKE[seg.kind]);
    t.surface[i] += (sTarget - t.surface[i]) * kS;

    if (ctx.inPit) continue;
    let dw =
      (seg.wearW / c.life) *
      MODE[ctx.mode].wear *
      ctx.tyreMgmt *
      ctx.bias[i] *
      (1 + 0.045 * Math.max(0, t.carcass[i] - c.hi)) *
      (front ? (1 + 0.35 * ctx.dirty) * (ctx.frontWear ?? 1) : 1 + 0.1 * ctx.dirty) *
      (0.94 + (0.12 * ctx.fuel) / 70) *
      (1 + 0.015 * (ctx.trackTemp - 35)) *
      (1.08 - 0.12 * ctx.evo);
    if (ctx.flag !== 'green') dw *= 0.25;
    t.wear[i] += dw;
  }
}

export const avgWear = (t: TyreState) => (t.wear[0] + t.wear[1] + t.wear[2] + t.wear[3]) / 4;
export const maxWear = (t: TyreState) => Math.max(...t.wear);
export const avgCarcass = (t: TyreState) => (t.carcass[0] + t.carcass[1] + t.carcass[2] + t.carcass[3]) / 4;
