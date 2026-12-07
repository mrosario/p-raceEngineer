import { currentLap } from './engine';
import { normal, type Rng } from './rng';
import { getTrack } from './track';
import { COMPOUNDS, MODE } from './tyres';
import type { CarState, Compound, LapRecord, SimState, Track } from './types';

/**
 * What a strategist can actually know about another team's car.
 *
 * Rival tyre wear, fuel and battery are not visible. The pit wall only sees public timing: lap times,
 * the compound, stint length, gaps (so it knows which laps were in traffic) and GPS speed traces
 * (which show when a driver is lifting and coasting or managing). Degradation is estimated from that:
 * take clean green-flag laps, remove the expected fuel-burn, track-evolution and pace-mode effect, fit a line against tyre age, and combine the slope with a prior (what the compound usually
 * does here, from practice and Pirelli data). The uncertainty shrinks as the stint gets longer.
 */

/** Typical deg slope (s/lap per lap of age) of each compound in the linear region, from the tyre model. */
export const nominalSlope = (k: Compound) => COMPOUNDS[k].deg / COMPOUNDS[k].life;

/** relative uncertainty of the pre-race deg prior */
export const PRIOR_SD = 0.3;

/** Expected fuel on board at the end of lap L if the car burns to target (public assumption). */
const estFuel = (tr: Track, lap: number) => Math.max(0, tr.raceFuel * (1 - lap / tr.laps));
/** Expected track evolution gain at lap L (same shape the team's model uses). */
const estEvo = (tr: Track, lap: number) => tr.evolution * Math.min(1, lap / 15);

export type LapClass = 'clean' | 'traffic' | 'excluded';

export interface DegPoint {
  lap: number;
  age: number;
  /** raw lap time */
  time: number;
  /** lap time with the expected fuel and track-evolution effect removed */
  corr: number;
  cls: LapClass;
  why?: string;
}

export interface StintEstimate {
  compound: Compound;
  startLap: number;
  endLap: number | null;
  startAge: number;
  points: DegPoint[];
  /** clean laps used in the fit */
  n: number;
  /** slope from the lap times alone (NaN if < 3 clean laps) */
  rawSlope: number;
  rawSE: number;
  /** combined with the prior */
  slope: number;
  slopeSD: number;
  /** fitted corrected time at age 0 */
  intercept: number;
}

export interface TyreEstimate {
  stint: StintEstimate;
  /** wear-rate multiplier vs nominal (1 = typical), with 1-sigma range */
  rate: number;
  rateLo: number;
  rateHi: number;
  /** estimated wear fraction now (0 new, 1 = end of useful life) */
  wear: number;
  wearLo: number;
  wearHi: number;
  /** laps until wear reaches 1, with range */
  lifeLeft: number;
  lifeLo: number;
  lifeHi: number;
  /** 'prior' (too few laps to tell), 'low', 'medium', 'high' confidence */
  confidence: 'prior' | 'low' | 'medium' | 'high';
}

function classify(tr: Track, laps: LapRecord[], l: LapRecord, stintStart: number): { cls: LapClass; why?: string } {
  if (l.lap === 1) return { cls: 'excluded', why: 'start' };
  if (l.pitIn) return { cls: 'excluded', why: 'in-lap' };
  if (l.pitOut || l.lap === stintStart) return { cls: 'excluded', why: 'out-lap' };
  if (l.flag !== 'green') return { cls: 'excluded', why: l.flag.toUpperCase() };
  // the first laps after a neutralisation are slow (tyres cold, restart)
  for (let k = 1; k <= 2; k++) {
    const p = laps[l.lap - 1 - k];
    if (p && p.flag !== 'green') return { cls: 'excluded', why: 'restart' };
  }
  if (l.lap === stintStart + 1 && l.compound === 'H') return { cls: 'excluded', why: 'warm-up' };
  if (l.avgGapAhead < 1.5) return { cls: 'traffic', why: 'dirty air' };
  void tr;
  return { cls: 'clean' };
}

/** Fit one stint. Uses only public timing. */
export function fitStint(st: SimState, c: CarState, stintIdx: number): StintEstimate {
  const tr = getTrack(st.cfg.trackId);
  const s = c.stints[stintIdx];
  const laps = c.laps.filter((l) => l.lap >= s.startLap && (s.endLap === null || l.lap <= s.endLap));
  const points: DegPoint[] = laps.map((l) => {
    const { cls, why } = classify(tr, c.laps, l, s.startLap);
    // managed / lift-and-coast laps show up on GPS speed traces, so the pace-mode cost is removed too
    const corr = l.time - estFuel(tr, l.lap - 0.5) * tr.fuelEffect + estEvo(tr, l.lap) - MODE[l.mode].dt;
    return { lap: l.lap, age: l.tyreAge, time: l.time, corr, cls, why };
  });
  // reject mistakes: anything > 1.2 s slower than the median clean lap
  const clean = points.filter((p) => p.cls === 'clean');
  if (clean.length >= 3) {
    const med = [...clean].sort((a, b) => a.corr - b.corr)[Math.floor(clean.length / 2)].corr;
    for (const p of clean) if (p.corr > med + 1.2) { p.cls = 'excluded'; p.why = 'mistake/slow'; }
  }
  const use = points.filter((p) => p.cls === 'clean');
  const n = use.length;
  let rawSlope = NaN;
  let rawSE = Infinity;
  let intercept = NaN;
  if (n >= 2) {
    const mx = use.reduce((a, p) => a + p.age, 0) / n;
    const my = use.reduce((a, p) => a + p.corr, 0) / n;
    const sxx = use.reduce((a, p) => a + (p.age - mx) ** 2, 0);
    if (sxx > 0) {
      rawSlope = use.reduce((a, p) => a + (p.age - mx) * (p.corr - my), 0) / sxx;
      const resid = use.reduce((a, p) => a + (p.corr - my - rawSlope * (p.age - mx)) ** 2, 0);
      // lap-to-lap noise is at least ~0.15 s even when the sample looks quiet
      const s2 = Math.max(0.15 ** 2, n > 2 ? resid / (n - 2) : 0.3 ** 2);
      rawSE = Math.sqrt(s2 / sxx);
    }
    intercept = my - (isFinite(rawSlope) ? rawSlope : nominalSlope(s.compound)) * mx;
  }
  // prior: the compound's usual deg here (practice long runs, Pirelli data), ±30 %
  const p0 = nominalSlope(s.compound);
  const pSD = p0 * PRIOR_SD;
  let slope = p0;
  let slopeSD = pSD;
  if (n >= 3 && isFinite(rawSE)) {
    const wP = 1 / pSD ** 2;
    const wD = 1 / rawSE ** 2;
    slope = (p0 * wP + rawSlope * wD) / (wP + wD);
    slopeSD = Math.sqrt(1 / (wP + wD));
  }
  if (!isFinite(intercept) && n >= 1) intercept = use[0].corr - slope * use[0].age;
  return { compound: s.compound, startLap: s.startLap, endLap: s.endLap, startAge: s.startAge, points, n, rawSlope: n >= 3 ? rawSlope : NaN, rawSE, slope, slopeSD, intercept };
}

export function fitAllStints(st: SimState, c: CarState): StintEstimate[] {
  return c.stints.map((_, i) => fitStint(st, c, i));
}

/** Estimated state of a car's current tyres from public timing. */
export function estimateTyres(st: SimState, c: CarState): TyreEstimate {
  const stint = fitStint(st, c, c.stints.length - 1);
  const k = stint.compound;
  const life = COMPOUNDS[k].life;
  const p0 = nominalSlope(k);
  const clampR = (r: number) => Math.max(0.5, Math.min(2, r));
  const rate = clampR(stint.slope / p0);
  const rateLo = clampR((stint.slope - stint.slopeSD) / p0);
  const rateHi = clampR((stint.slope + stint.slopeSD) / p0);
  const age = c.tyres.age;
  const done = Math.max(0, age - stint.startAge);
  const w = (r: number) => (stint.startAge + done * r) / life;
  // the most-loaded corner wears faster than the average (track tyre bias); it sets the life
  const tr = getTrack(st.cfg.trackId);
  const kMax = Math.max(...tr.tyreBias) / (tr.tyreBias.reduce((a, b) => a + b, 0) / 4);
  const left = (r: number) => Math.max(0, ((1 - w(r) * kMax) * life) / (r * kMax));
  const confidence = stint.n < 3 ? 'prior' : stint.slopeSD < p0 * 0.15 ? 'high' : stint.slopeSD < p0 * 0.22 ? 'medium' : 'low';
  return {
    stint,
    rate,
    rateLo,
    rateHi,
    wear: w(rate),
    wearLo: w(rateLo),
    wearHi: w(rateHi),
    lifeLeft: left(rate),
    lifeLo: left(rateHi),
    lifeHi: left(rateLo),
    confidence,
  };
}

/** Do we have the true data for this car? Our own team's cars only. */
export function isOwnTeam(st: SimState, c: CarState): boolean {
  return st.humans.some((h) => st.cars[h].team === c.team);
}

/**
 * A copy of a rival car with its hidden state replaced by our estimate: tyre wear from the
 * lap-time fit, fuel at the expected level, tyres at mid-window and a half-full battery.
 * Used for projections (pit window, undercut matrix). `rateOverride` samples a different wear rate.
 */
export function estimatedCar(st: SimState, c: CarState, rateOverride?: number): CarState {
  if (isOwnTeam(st, c)) return c;
  const tr = getTrack(st.cfg.trackId);
  const est = estimateTyres(st, c);
  const comp = COMPOUNDS[c.tyres.compound];
  const done = Math.max(0, c.tyres.age - est.stint.startAge);
  const r = rateOverride ?? est.rate;
  const wear = Math.max(0, (est.stint.startAge + done * r) / comp.life);
  const mid = (comp.lo + comp.hi) / 2;
  return {
    ...c,
    tyres: { ...c.tyres, wear: [wear, wear, wear, wear], carcass: [mid, mid, mid, mid], surface: [mid, mid, mid, mid], flatSpot: 0 },
    fuel: estFuel(tr, currentLap(st, c) - 1),
    soc: 2,
    // floor damage and mechanical problems aren't visible from outside; a broken front wing is
    damage: { wing: c.damage.wing, floor: 0, mech: null },
    wingChange: c.damage.wing >= 0.3,
  };
}

/**
 * For Monte Carlo: replace every rival's tyre wear with a draw from our estimate, so the what-if
 * reflects what we actually know rather than the true state. Fuel and battery keep their true values
 * (they only change how the rival AI manages its race, not its strategy).
 */
export function obscureRivals(st: SimState, rng: Rng): void {
  for (const c of st.cars) {
    if (c.status !== 'running' || isOwnTeam(st, c)) continue;
    const est = estimateTyres(st, c);
    const comp = COMPOUNDS[c.tyres.compound];
    const sd = (est.rateHi - est.rateLo) / 2;
    const r = Math.max(0.5, est.rate + normal(rng, 0, sd));
    const done = Math.max(0, c.tyres.age - est.stint.startAge);
    const target = (est.stint.startAge + done * r) / comp.life;
    // keep the car's corner-to-corner pattern, scale it to the sampled average
    const avg = c.tyres.wear.reduce((a, b) => a + b, 0) / 4 || 1e-6;
    c.tyres.wear = c.tyres.wear.map((x) => Math.max(0, (x / avg) * target));
  }
}
