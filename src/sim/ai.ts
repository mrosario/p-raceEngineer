import { chance, rand, uniform, type Rng } from './rng';
import { classify, currentLap, lapsDone, pushEvent, raceGap } from './engine';
import { MECH_MODE, pendingDT } from './stewards';
import { getTrack } from './track';
import { COMPOUNDS, maxWear } from './tyres';
import type { AiPlan, CarState, Compound, SimState, Track } from './types';

/**
 * Pre-race strategy for an AI car. Stop windows reflect what teams actually did in Melbourne 2026: with very low
 * degradation the stop is about track position (laps ~12–27 for Medium starters), not tyre life.
 */
export function makePlan(rng: Rng, tr: Track, gridPos: number): { start: Compound; stops: AiPlan['stops']; style: AiPlan['style'] } {
  const r = rand(rng);
  const style: AiPlan['style'] = r < 0.25 ? 'aggressive' : r < 0.8 ? 'normal' : 'conservative';
  const q = rand(rng);
  const lap = (a: number, b: number) => Math.round(uniform(rng, a, b) * tr.laps / 58);
  // back-markers gamble more on the alternate strategy
  const alt = gridPos > 12 ? 0.3 : 0.15;
  if (q < alt) return { start: 'H', stops: [{ lap: lap(24, 40), compound: 'M' }], style };
  if (q < alt + 0.08) return { start: 'S', stops: [{ lap: lap(9, 16), compound: 'H' }], style };
  if (q < alt + 0.18) {
    const a = lap(10, 16);
    return { start: 'M', stops: [{ lap: a, compound: 'H' }, { lap: a + lap(18, 26), compound: 'S' }], style };
  }
  return { start: 'M', stops: [{ lap: lap(14, 27), compound: 'H' }], style };
}

export function bestSet(c: CarState, comp: Compound) {
  return c.sets.filter((s) => s.available && s.compound === comp).sort((a, b) => a.usedLaps - b.usedLaps)[0];
}

function usedCompounds(c: CarState): Set<Compound> {
  return new Set(c.stints.map((s) => s.compound));
}

/** Pick the compound to finish (or continue) the race on. */
export function chooseCompound(c: CarState, remaining: number, preferred: Compound | undefined, moreStops: boolean): Compound {
  const used = usedCompounds(c);
  const needNew = used.size < 2;
  const options = (['S', 'M', 'H'] as Compound[]).filter((k) => bestSet(c, k) && (!needNew || !used.has(k) || moreStops));
  if (preferred && moreStops && bestSet(c, preferred)) return preferred;
  // softest compound that lasts to the flag with margin
  for (const k of options) {
    const s = bestSet(c, k)!;
    const laps = COMPOUNDS[k].life * 0.95 - s.usedLaps;
    if (laps >= remaining) return k;
  }
  return options[options.length - 1] ?? 'H';
}

function undercutThreat(st: SimState, c: CarState, lap: number): boolean {
  // did a car that was just behind us in the race pit last lap?
  const myRec = c.laps[lap - 3];
  if (!myRec) return false;
  for (const o of st.cars) {
    if (o === c || o.status !== 'running' || o.lastPitLap !== lap - 1) continue;
    const rec = o.laps[lap - 3];
    if (!rec) continue;
    if (rec.pos > myRec.pos && rec.pos <= myRec.pos + 2 && rec.gap - myRec.gap < 4) return true;
  }
  return false;
}

export type PitWhy =
  | 'wing-heavy'
  | 'wing'
  | 'tyres-finished'
  | 'mandatory'
  | 'neutral-cheap'
  | 'neutral-opportunistic'
  | 'planned'
  | 'undercut-cover'
  | 'script';

export interface PitAdvice {
  box: boolean;
  why: PitWhy | null;
  compound?: Compound;
  setId?: number;
  wingChange?: boolean;
}

/**
 * The strategist's pit call for this lap, without acting on it. `roll(p)` decides the calls that depend on the
 * team's style (the AI rolls the race RNG; the learning-mode coach uses a fixed threshold so it never changes the race).
 */
export function pitAdvice(st: SimState, c: CarState, roll: (p: number) => boolean): PitAdvice {
  const tr = getTrack(st.cfg.trackId);
  const lap = currentLap(st, c);
  const remaining = tr.laps - lap;
  const plan = c.ai;
  const next = plan.stops[plan.doneStops];
  const used = usedCompounds(c);
  const w = maxWear(c.tyres);
  const neutral = st.flag !== 'green';
  let why: PitWhy | null = null;

  // front wing damage: heavy → box now; moderate → box now if waiting for the planned stop costs more than an extra stop
  const wing = c.damage.wing;
  const lapsToNext = next ? Math.max(0, next.lap - lap) : remaining;
  if (wing >= 0.7 && remaining > 3) why = 'wing-heavy';
  else if (wing >= 0.25 && remaining > 5 && wing * Math.min(lapsToNext, remaining) > 20) why = 'wing';
  else if (w >= 0.97 && remaining > 2) why = 'tyres-finished';
  else if (used.size < 2 && remaining <= 3) why = 'mandatory';
  else if (neutral && remaining > 3) {
    if (next && lap >= next.lap - 14) why = 'neutral-cheap';
    else if (!next && w > 0.4 && remaining >= 6 && remaining <= 24) {
      const p = plan.style === 'aggressive' ? 0.75 : plan.style === 'normal' ? 0.5 : 0.3;
      if (roll(p)) why = 'neutral-opportunistic';
    }
  } else if (next && lap >= next.lap) why = 'planned';
  else if (next && lap >= next.lap - 7 && undercutThreat(st, c, lap)) {
    const p = plan.style === 'aggressive' ? 0.9 : plan.style === 'normal' ? 0.65 : 0.35;
    if (roll(p)) why = 'undercut-cover';
  }
  if (!why) return { box: false, why: null };
  const moreStops = !!next && plan.doneStops + 1 < plan.stops.length;
  const compound = chooseCompound(c, remaining, next?.compound, moreStops);
  const set = bestSet(c, compound) ?? c.sets.find((s) => s.available);
  if (!set) return { box: false, why: null };
  // change a damaged wing if what it costs over the rest of the race beats the ~7 s nose change
  return { box: true, why, compound: set.compound, setId: set.id, wingChange: wing > 0 && wing * remaining > 7 };
}

/** Called as a car starts the mini-sector before pit entry: box this lap or not. Returns the call it made, if any. */
export function aiPitDecision(st: SimState, c: CarState): PitAdvice | null {
  const tr = getTrack(st.cfg.trackId);
  if (c.pitRequest || c.status !== 'running') return null;
  const lap = currentLap(st, c);
  const remaining = tr.laps - lap;
  if (remaining < 1) return null;

  const auto = !c.human || st.cfg.playerAutopilot || !!c.script;
  if (auto && pendingDT(c)) c.dtRequest = true;

  if (c.script) {
    const stop = c.script.stops.find((s) => s.lap === lap);
    if (stop) {
      const set = bestSet(c, stop.compound) ?? c.sets.find((s) => s.available);
      if (set) c.pitRequest = { setId: set.id };
      c.wingChange = c.damage.wing >= 0.2;
      return { box: !!set, why: 'script', compound: set?.compound, setId: set?.id };
    }
    return null;
  }
  if (!auto) return null;

  const a = pitAdvice(st, c, (p) => chance(st.rng, p));
  if (a.box) {
    c.pitRequest = { setId: a.setId! };
    c.wingChange = !!a.wingChange;
  }
  return a;
}

/** After a stop: tick off the plan and decide whether another stop is still needed. */
export function replanAfterStop(st: SimState, c: CarState) {
  const tr = getTrack(st.cfg.trackId);
  const plan = c.ai;
  if (plan.doneStops < plan.stops.length) plan.doneStops++;
  const lap = c.lastPitLap + 1;
  const remaining = tr.laps - c.lastPitLap;
  const comp = COMPOUNDS[c.tyres.compound];
  const lapsLeftOnSet = comp.life * 0.98 - c.tyres.age;
  if (lapsLeftOnSet >= remaining && new Set(c.stints.map((s) => s.compound)).size >= 2) {
    plan.doneStops = plan.stops.length;
  } else if (plan.doneStops < plan.stops.length) {
    plan.stops[plan.doneStops].lap = Math.max(lap + 4, Math.min(plan.stops[plan.doneStops].lap, lap + Math.round(comp.life * 0.8)));
  } else if (lapsLeftOnSet < remaining) {
    plan.stops.push({ lap: lap + Math.round(lapsLeftOnSet * 0.9), compound: remaining - lapsLeftOnSet > 18 ? 'M' : 'S' });
  }
}

export type ErsWhy = 'empty' | 'fight' | 'defend' | 'full' | 'low' | 'steady';
export type DefendWhy = 'rival-close' | 'lapped-car' | 'clear';
export type PaceWhy = 'fuel-critical' | 'fuel-tight' | 'tyres' | 'in-lap' | 'out-lap' | 'mech-high' | 'mech' | 'mech-ease' | 'normal';

export interface ModeAdvice {
  ers: 'harvest' | 'balanced' | 'attack';
  ersWhy: ErsWhy;
  defend: boolean;
  defendWhy: DefendWhy;
  pace: CarState['paceMode'];
  paceWhy: PaceWhy;
  /** fuel above (+) or below (−) what's needed to finish, kg */
  fuelMargin: number;
  /** expected tyre wear when the car reaches its next planned stop (or the flag) */
  wearAtTarget: number;
  targetLap: number;
  /** chance the mechanical problem (if any) stops the car before the flag at race pace */
  pFail: number;
}

/** What the strategist and driver would do with pace, battery and defending on this lap. Doesn't change anything. */
export function modeAdvice(st: SimState, c: CarState): ModeAdvice {
  const tr = getTrack(st.cfg.trackId);
  const lap = currentLap(st, c);
  const done = lapsDone(st, c);

  // battery: the driver's own ERS management
  const fighting = c.gapAhead < 1.2 && st.flag === 'green';
  const defendingNow = c.gapBehind < 1.0 && st.flag === 'green';
  let ers: ModeAdvice['ers'];
  let ersWhy: ErsWhy;
  if (c.soc < 0.7) [ers, ersWhy] = ['harvest', 'empty'];
  else if (fighting && c.soc > 1.6) [ers, ersWhy] = ['attack', 'fight'];
  else if (defendingNow && c.soc > 1.3) [ers, ersWhy] = ['attack', 'defend'];
  else if (c.soc > 3.6) [ers, ersWhy] = ['attack', 'full'];
  else if (c.soc < 1.4) [ers, ersWhy] = ['harvest', 'low'];
  else [ers, ersWhy] = ['balanced', 'steady'];

  // defending a genuine race rival (not a lapping car)
  let defend = false;
  let defendWhy: DefendWhy = 'clear';
  if (defendingNow) {
    const order = classify(st);
    const myPos = order.indexOf(c.idx);
    const behind = st.cars[order[myPos + 1]];
    if (behind && raceGap(st, c, behind).laps === 0 && raceGap(st, c, behind).gap < 1.5) {
      defend = true;
      defendWhy = 'rival-close';
    } else defendWhy = 'lapped-car';
  }

  // pace
  const lapsLeft = tr.laps - done;
  const fuelNeed = (lapsLeft * tr.raceFuel) / tr.laps;
  const margin = c.fuel - fuelNeed;
  const next = c.script ? c.script.stops.find((x) => x.lap >= lap) : c.ai.stops[c.ai.doneStops];
  const target = next ? next.lap : tr.laps;
  const comp = COMPOUNDS[c.tyres.compound];
  const wearAtTarget = maxWear(c.tyres) + (target - lap) / comp.life;
  let pace: CarState['paceMode'] = 'race';
  let paceWhy: PaceWhy = 'normal';
  if (margin < -0.4) [pace, paceWhy] = ['conserve', 'fuel-critical'];
  else if (margin < 0.15) [pace, paceWhy] = ['manage', 'fuel-tight'];
  else if (wearAtTarget > 1.0 && target - lap > 2) [pace, paceWhy] = ['manage', 'tyres'];
  else if (c.pitRequest) [pace, paceWhy] = ['push', 'in-lap'];
  else if (c.tyres.stintLaps < 1) [pace, paceWhy] = ['push', 'out-lap'];
  // nurse a mechanical problem: the risk of failure falls sharply with pace
  const m = c.damage.mech;
  let pFail = 0;
  if (m) {
    const lapsLeftNow = tr.laps - lap;
    pFail = 1 - (1 - m.hazard * MECH_MODE.race) ** lapsLeftNow;
    if (pace !== 'conserve') {
      if (pFail > 0.5) [pace, paceWhy] = ['conserve', 'mech-high'];
      else if (pFail > 0.15) [pace, paceWhy] = ['manage', 'mech'];
      else if (pace === 'push') [pace, paceWhy] = ['race', 'mech-ease'];
    }
  }
  return { ers, ersWhy, defend, defendWhy, pace, paceWhy, fuelMargin: margin, wearAtTarget, targetLap: target, pFail };
}

/** Driving modes for AI drivers (and ERS for user cars left on 'auto'). Called at the line. */
export function aiModes(st: SimState, c: CarState, ersOnly = false) {
  const a = modeAdvice(st, c);
  c.ersActual = a.ers;
  if (c.human && c.ersMode !== 'auto') c.ersActual = c.ersMode as 'harvest' | 'balanced' | 'attack';
  if (ersOnly) return;
  c.defending = a.defend;
  if (a.pace !== c.paceMode && c.human && !st.headless) pushEvent(st, 'engineer', `${c.driver} autopilot: pace mode ${a.pace}`, c.idx);
  c.paceMode = a.pace;
}
