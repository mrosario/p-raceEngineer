import { driverById, teamById } from './data/grid2026';
import { currentLap, pushEvent } from './engine';
import { chance, hash01, uniform, type Rng } from './rng';
import { getTrack } from './track';
import type { CarState, Damage, SimState } from './types';

/**
 * Stewards, contact and car damage.
 *
 * Penalties follow the F1 Sporting Regulations in spirit:
 *  - 5 s / 10 s time penalties are served at the car's next pit stop (the car sits stationary for the
 *    penalty before the crew may touch it). If the car doesn't stop again, the time is added at the flag.
 *  - A drive-through must be taken within 3 laps of being notified (it can't be served under SC/VSC).
 *    Ignoring it means a black flag. One given in the last 3 laps is converted to +20 s.
 *  - Track limits: a black-and-white flag on the 3rd offence, 5 s on the 4th, another 5 s every 3 after that.
 *
 * Rates are estimates (no public data), tuned so a realistic race has roughly 1–3 penalties and
 * 1–2 cars with damage.
 */

export const WING_CHANGE = { mean: 7.0, lo: 5.5, hi: 9.0 };
const DT_CONVERTED = 20;

const incidentRate = (st: SimState) => st.cfg.racingIncidents ?? 1;
const isReal = (st: SimState) => st.cfg.scenario === 'real';
const controlled = (st: SimState, c: CarState) => c.human && !st.cfg.playerAutopilot;

export const emptyDamage = (): Damage => ({ wing: 0, floor: 0, mech: null });

export function pendingTime(c: CarState): number {
  return c.penalties.filter((p) => p.kind === 'time' && !p.served).reduce((a, p) => a + p.secs, 0);
}
export function pendingDT(c: CarState) {
  return c.penalties.find((p) => p.kind === 'dt' && !p.served) ?? null;
}
/** Total s/lap the damage costs. */
export function damageLoss(d: Damage): number {
  return d.wing + d.floor + (d.mech?.loss ?? 0);
}
/** Per-lap retirement risk of a mechanical problem at a given pace mode. */
export const MECH_MODE = { push: 1.8, race: 1, manage: 0.55, conserve: 0.3 } as const;

function say(st: SimState, c: CarState, text: string) {
  pushEvent(st, 'radio', text, c.idx, true);
}

export function issuePenalty(st: SimState, c: CarState, kind: 'time' | 'dt', secs: number, reason: string) {
  if (c.status !== 'running') return;
  const tr = getTrack(st.cfg.trackId);
  const lap = currentLap(st, c);
  const p = { id: ++st.penSeq, kind, secs, reason, lap, served: false, deadlineLap: kind === 'dt' ? lap + 3 : undefined };
  c.penalties.push(p);
  const what = kind === 'dt' ? 'DRIVE-THROUGH PENALTY' : `${secs} SECOND TIME PENALTY`;
  pushEvent(st, 'steward', `${what} for ${c.driver} — ${reason}`, c.idx, true);
  if (kind === 'dt' && !controlled(st, c)) c.dtRequest = true;
  if (c.human) {
    if (kind === 'dt') {
      say(st, c, lap >= tr.laps - 2
        ? `Engineer: Drive-through, but it's too late to serve — it becomes +${DT_CONVERTED} s at the flag.`
        : `Engineer: Drive-through penalty. We must serve it by the end of lap ${p.deadlineLap}, or it's a black flag.`);
    } else {
      say(st, c, `Engineer: ${secs}-second penalty for ${reason}. It's served at our next stop, or added at the end if we don't stop again.`);
    }
  }
}

/** Called at the line. Track limits, problems developing, mechanical failures, drive-through deadlines. */
export function lapChecks(st: SimState, c: CarState, lap: number) {
  const tr = getTrack(st.cfg.trackId);
  const rate = incidentRate(st);
  const green = st.flag === 'green';
  const drv = driverById(c.driver);

  // drive-through deadline (laps under SC/VSC don't count: it can't be served then)
  const dt = pendingDT(c);
  if (dt && dt.deadlineLap !== undefined) {
    if (!green) dt.deadlineLap++;
    else if (lap > dt.deadlineLap) {
      dt.served = true;
      c.status = 'dnf';
      c.dnfReason = 'Black flag (drive-through not served)';
      pushEvent(st, 'steward', `BLACK FLAG for ${c.driver} — drive-through not served`, c.idx, true);
      return;
    } else if (c.human && !c.dtRequest) {
      say(st, c, `Engineer: Drive-through still to serve — box by the end of lap ${dt.deadlineLap}.`);
    }
  }

  if (rate <= 0 || !green || lap < 2) return;

  // track limits: more likely when pushing, on hot or worn tyres, or with damage
  const ty = c.tyres;
  const hot = Math.max(...ty.carcass) > 115 ? 1.8 : 1;
  const worn = Math.max(...ty.wear) > 0.8 ? 1.5 : 1;
  const mode = { push: 3, race: 1, manage: 0.45, conserve: 0.3 }[c.paceMode];
  const pTL = 0.009 * rate * mode * hot * worn * drv.err * (1 + c.damage.wing);
  if (hash01(st.incSeed, c.idx, lap, 11) < pTL) {
    c.trackLimits++;
    const n = c.trackLimits;
    if (n >= 4 && (n - 4) % 3 === 0) issuePenalty(st, c, 'time', 5, `track limits (offence ${n})`);
    else if (n === 3) {
      pushEvent(st, 'steward', `Black and white flag for ${c.driver} — track limits`, c.idx, c.human);
      if (c.human) say(st, c, `Engineer: That's three track-limits strikes, black-and-white flag. One more is 5 seconds.`);
    } else if (c.human) say(st, c, `Engineer: Track limits warning, that's ${n}.`);
  }

  // a non-terminal mechanical problem developing (gearbox, hydraulics, ERS cooling …)
  const team = teamById(c.team);
  const allowed = !isReal(st) || c.human;
  if (allowed && !c.damage.mech && c.failAt === null && hash01(st.incSeed, c.idx, lap, 13) < 0.00035 * rate * team.reliability) {
    const kinds = ['gearbox', 'hydraulics', 'ERS cooling', 'brake-by-wire', 'engine temperatures'];
    const kind = kinds[Math.floor(hash01(st.incSeed, c.idx, lap, 14) * kinds.length)];
    c.damage.mech = { kind, loss: 0.15 + hash01(st.incSeed, c.idx, lap, 15) * 0.55, hazard: 0.006 + hash01(st.incSeed, c.idx, lap, 16) * 0.03, since: lap };
    if (c.human) say(st, c, `Engineer: We're seeing a ${kind} problem. Manage it — the harder you push, the more likely it fails.`);
  }
  // … and possibly failing (rival AI cars manage theirs)
  const m = c.damage.mech;
  if (m && c.failAt === null && hash01(st.incSeed, c.idx, lap, 17) < m.hazard * MECH_MODE[c.paceMode]) {
    c.failAt = c.progress + 1 + Math.floor(hash01(st.incSeed, c.idx, lap, 18) * (tr.nSeg - 2));
    c.failKind = 'mech';
    c.dnfReason = `${m.kind[0].toUpperCase()}${m.kind.slice(1)} failure`;
  }
}

/** At a contested pass attempt: roll for contact, damage and the stewards' verdict. */
export function passContact(st: SimState, att: CarState, def: CarState, launch: boolean, closeness: number) {
  const rate = incidentRate(st);
  if (rate <= 0) return;
  const rng = st.rng;
  const a = driverById(att.driver);
  const d = driverById(def.driver);
  const lap1 = currentLap(st, att) === 1;
  let p = 0.0011 * rate * a.err * (0.6 + closeness) * (lap1 || launch ? 3 : 1) * (def.defending ? 1.5 : 1) * (att.paceMode === 'push' ? 1.3 : 1);
  p *= Math.sqrt(d.err);
  if (!chance(rng, p)) return;

  const seg = getTrack(st.cfg.trackId).segs[att.seg].name;
  pushEvent(st, 'steward', `Contact between ${att.driver} and ${def.driver} (${seg}) — under investigation`, att.idx, att.human || def.human);

  // damage
  const sev = uniform(rng, 0, 1);
  if (sev < 0.04 && !isReal(st)) {
    // heavy: the attacker is out (crash → SC/VSC chance handled in retire)
    att.failAt = att.progress + 1;
    att.failKind = 'crash';
  } else {
    if (chance(rng, 0.6)) addDamage(st, att, 'wing', uniform(rng, 0.2, 1.4), rng);
    if (chance(rng, 0.25)) puncture(st, def);
    else if (chance(rng, 0.3)) addDamage(st, def, 'floor', uniform(rng, 0.1, 0.6), rng);
    if (chance(rng, 0.15)) addDamage(st, def, 'wing', uniform(rng, 0.2, 0.9), rng);
  }

  // stewards' verdict
  const v = uniform(rng, 0, 1);
  const blameAtt = lap1 ? 0.45 : 0.65;
  const blameDef = def.defending ? 0.12 : 0.05;
  if (v < blameAtt) {
    const k = uniform(rng, 0, 1);
    if (k < 0.6) issuePenalty(st, att, 'time', 5, `causing a collision with ${def.driver}`);
    else if (k < 0.92) issuePenalty(st, att, 'time', 10, `causing a collision with ${def.driver}`);
    else issuePenalty(st, att, 'dt', 0, `causing a collision with ${def.driver}`);
  } else if (v < blameAtt + blameDef) {
    issuePenalty(st, def, 'time', 5, `moving under braking (${att.driver})`);
  } else {
    pushEvent(st, 'steward', `${att.driver}/${def.driver} contact — no further action (racing incident)`, att.idx, att.human || def.human);
  }
}

export function addDamage(st: SimState, c: CarState, kind: 'wing' | 'floor', loss: number, rng?: Rng) {
  void rng;
  if (c.status !== 'running') return;
  if (kind === 'wing') {
    c.damage.wing = Math.min(2.5, c.damage.wing + loss);
    if (c.human) say(st, c, `${c.driver}: Front wing damage! Front end feels ${loss > 0.8 ? 'terrible' : 'weak'}. (Engineer: we see about ${c.damage.wing.toFixed(1)} s a lap.)`);
    else pushEvent(st, 'info', `${c.driver} has front wing damage`, c.idx);
  } else {
    c.damage.floor = Math.min(1.5, c.damage.floor + loss);
    if (c.human) say(st, c, `Engineer: Floor damage from that. Data says about ${c.damage.floor.toFixed(1)} s a lap — we can't fix it in a stop.`);
  }
}

export function puncture(st: SimState, c: CarState) {
  if (c.puncture || c.status !== 'running') return;
  c.puncture = true;
  pushEvent(st, 'radio', `${c.driver}: PUNCTURE!`, c.idx, true);
}

/** At a kerb strike or mistake. */
export function mistakeDamage(st: SimState, c: CarState, rng: Rng) {
  const rate = incidentRate(st);
  if (rate <= 0) return;
  if (chance(rng, 0.02 * rate)) addDamage(st, c, 'floor', uniform(rng, 0.08, 0.35), rng);
  else if (chance(rng, 0.01 * rate)) addDamage(st, c, 'wing', uniform(rng, 0.15, 0.6), rng);
}

/** Cars running through debris after a crash. */
export function debrisCheck(st: SimState, c: CarState, seg: number, t: number) {
  const d = st.debris;
  if (!d) return;
  if (t > d.until) {
    st.debris = null;
    return;
  }
  if (d.seg === seg && chance(st.rng, 0.012 * incidentRate(st))) puncture(st, c);
}

/** Pit-lane offences, rolled at the box. */
export function pitOffences(st: SimState, c: CarState, t: number) {
  const rate = incidentRate(st);
  if (rate <= 0) return;
  const tr = getTrack(st.cfg.trackId);
  const boxSeg = tr.pitSegs[tr.boxSegPos];
  // another car arriving in the fast lane as we're released
  const close = st.cars.some((o) => o !== c && o.inPit && !o.servingDT && o.seg === boxSeg && Math.abs(o.segEnter - t) < 2.5 && o.team !== c.team);
  if (chance(st.rng, (close ? 0.04 : 0.002) * rate)) issuePenalty(st, c, 'time', 5, 'unsafe release');
  else if (chance(st.rng, 0.003 * rate)) issuePenalty(st, c, 'time', 5, 'speeding in the pit lane');
}

/** Jump-start check at the launch. */
export function launchCheck(st: SimState, c: CarState) {
  if (incidentRate(st) > 0 && hash01(st.incSeed, c.idx, 0, 19) < 0.002 * incidentRate(st)) issuePenalty(st, c, 'time', 10, 'jump start');
}

/** Serve time penalties at a stop: returns seconds to add to the stationary time. */
export function serveAtStop(st: SimState, c: CarState): number {
  const lap = currentLap(st, c);
  let add = 0;
  for (const p of c.penalties) {
    if (p.kind === 'time' && !p.served) {
      p.served = true;
      p.servedLap = lap;
      add += p.secs;
    }
  }
  if (add > 0) pushEvent(st, 'steward', `${c.driver} serves a ${add} s penalty in the pit stop`, c.idx, c.human);
  return add;
}

export function serveDT(st: SimState, c: CarState) {
  const p = pendingDT(c);
  c.servingDT = false;
  c.dtRequest = false;
  if (!p) return;
  p.served = true;
  p.servedLap = currentLap(st, c);
  pushEvent(st, 'steward', `${c.driver} has served the drive-through penalty`, c.idx, c.human);
}

/** At the flag: unserved time penalties (and late drive-throughs) are added to the race time. */
export function finishPenalties(c: CarState): number {
  let add = 0;
  for (const p of c.penalties) {
    if (p.served) continue;
    p.served = true;
    p.addedAtEnd = true;
    add += p.kind === 'dt' ? DT_CONVERTED : p.secs;
  }
  return add;
}

/** Scenario testing: give a car a problem on demand. */
export function inject(st: SimState, idx: number, what: 'pen5' | 'pen10' | 'dt' | 'wing' | 'floor' | 'mech' | 'puncture') {
  const c = st.cars[idx];
  if (c.status !== 'running') return;
  const lap = currentLap(st, c);
  if (what === 'pen5') issuePenalty(st, c, 'time', 5, 'track limits (test)');
  else if (what === 'pen10') issuePenalty(st, c, 'time', 10, 'causing a collision (test)');
  else if (what === 'dt') issuePenalty(st, c, 'dt', 0, 'unsafe release (test)');
  else if (what === 'wing') addDamage(st, c, 'wing', 0.7);
  else if (what === 'floor') addDamage(st, c, 'floor', 0.35);
  else if (what === 'puncture') puncture(st, c);
  else if (!c.damage.mech) {
    c.damage.mech = { kind: 'gearbox', loss: 0.3, hazard: 0.025, since: lap };
    if (c.human) say(st, c, `Engineer: We're seeing a gearbox problem. Manage it — the harder you push, the more likely it fails.`);
  }
}
