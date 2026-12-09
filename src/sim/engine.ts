import { aiModes, aiPitDecision, makePlan, replanAfterStop } from './ai';
import { coachAtLine, coachPitPoint, coachPuncture } from './coach';
import { DRIVERS, driverById, teamById } from './data/grid2026';
import { chance, hash01, normal, uniform, type Rng } from './rng';
import { debrisCheck, emptyDamage, finishPenalties, launchCheck, lapChecks, mistakeDamage, passContact, pendingDT, pitOffences, serveAtStop, serveDT, WING_CHANGE } from './stewards';
import { getTrack } from './track';
import { COMPOUNDS, MODE, fitTyres, maxWear, tyrePenalty, updateTyres } from './tyres';
import type { CarState, Compound, Flag, RaceConfig, RaceEvent, Segment, SimState, Track, TyreSet } from './types';

// ---------------------------------------------------------------------------------------------
// Constants (2026 regulations flavour)

export const SOC_MAX = 4.0; // MJ usable battery window
/** per-lap lap-time (s) and battery (MJ) effect of each ERS mode */
export const ERS = {
  harvest: { dt: 0.35, soc: 0.8 },
  balanced: { dt: 0, soc: -0.03 },
  attack: { dt: -0.3, soc: -0.7 },
};
/** Overtake Mode: extra deployment when within 1 s of the car ahead at the detection point */
export const OVERTAKE = { dt: -0.6, soc: -0.5, window: 1.0 };
const CLIP = { dt: 0.5, soc: 0.4 };
const DIRTY_LOSS = 0.8; // s/lap at zero gap through aero-sensitive corners
const TOW_GAIN = 0.5; // s/lap at zero gap on the straights
const MIN_GAP_CORNER = 0.22;
const MIN_GAP_STRAIGHT = 0.08;
const SC_GAP = 0.8;

const track = (st: SimState): Track => getTrack(st.cfg.trackId);

export function currentLap(st: SimState, c: CarState): number {
  return Math.min(track(st).laps, Math.floor(c.progress / track(st).nSeg) + 1);
}
export const lapsDone = (st: SimState, c: CarState) => Math.floor(c.progress / track(st).nSeg);

function log(st: SimState, kind: RaceEvent['kind'], text: string, car?: number, important = false) {
  if (st.headless) return;
  st.events.push({ t: st.t, lap: Math.max(1, st.leaderLap), kind, text, car, important });
  if (st.events.length > 600) st.events.splice(0, st.events.length - 600);
}
export const pushEvent = log;

// ---------------------------------------------------------------------------------------------
// Setup

export function defaultSets(rng: Rng, startComp: Compound): TyreSet[] {
  const sets: TyreSet[] = [
    { id: 1, compound: 'H', usedLaps: 0, available: true },
    { id: 2, compound: 'H', usedLaps: 0, available: true },
    { id: 3, compound: 'M', usedLaps: 0, available: true },
    { id: 4, compound: 'M', usedLaps: Math.round(uniform(rng, 2, 4)), available: true },
    { id: 5, compound: 'S', usedLaps: Math.round(uniform(rng, 3, 5)), available: true },
    { id: 6, compound: 'S', usedLaps: Math.round(uniform(rng, 3, 6)), available: true },
  ];
  // the start set is a lightly scrubbed set from qualifying for soft/medium starters
  const s = sets.find((x) => x.compound === startComp)!;
  return [s, ...sets.filter((x) => x !== s)];
}

export function createRace(cfg0: RaceConfig, headless = false): SimState {
  let cfg = cfg0;
  const tr = getTrack(cfg.trackId);
  const rng: Rng = { s: cfg.seed | 0 || 1 };
  // qualifying: pace + noise
  let quali = DRIVERS.map((d) => ({ d, q: teamById(d.team).pace + d.pace + normal(rng, 0, 0.14) })).sort((a, b) => a.q - b.q);
  const real = cfg.scenario === 'real' && tr.realRace ? tr.realRace : null;
  if (real) cfg = { ...cfg, realGrid: true, incidentRate: 0 };
  if (cfg.realGrid && tr.realGrid) quali = tr.realGrid.map((id, i) => ({ d: driverById(id), q: i }));
  const player = driverById(cfg.playerDriver);
  const humans: string[] = [player.id];
  if (cfg.controlTeammate) humans.push(DRIVERS.find((d) => d.team === player.team && d.id !== player.id)!.id);

  const cars: CarState[] = quali.map(({ d }, gridPos) => {
    const team = teamById(d.team);
    const plan = makePlan(rng, tr, gridPos);
    const isHuman = humans.includes(d.id);
    const startComp: Compound = isHuman && cfg.playerStart ? cfg.playerStart : plan.start;
    if (isHuman && cfg.playerStart && cfg.playerStart !== plan.start) plan.stops = makePlanFor(rng, tr, cfg.playerStart);
    const sets = defaultSets(rng, startComp);
    sets[0].available = false;
    return {
      idx: gridPos,
      driver: d.id,
      team: d.team,
      status: 'running',
      progress: 0,
      seg: 0,
      segEnter: 0,
      segExit: 0,
      cross: [0],
      lapStart: 0,
      curSegs: new Array(tr.nSeg).fill(0),
      gridPos: gridPos + 1,
      tyres: fitTyres(sets[0], 78),
      sets,
      stints: [{ compound: startComp, startLap: 1, endLap: null, setId: sets[0].id, startAge: sets[0].usedLaps }],
      fuel: tr.raceFuel * (1 + uniform(rng, -0.016, 0.004)),
      soc: SOC_MAX,
      paceMode: 'race',
      ersMode: isHuman ? 'auto' : 'balanced',
      ersActual: 'balanced',
      defending: false,
      otActive: false,
      pitRequest: null,
      inPit: false,
      pitStops: 0,
      lastPitLap: -10,
      lastStationary: 0,
      pressure: 0,
      gapAhead: Infinity,
      gapBehind: Infinity,
      aheadIdx: -1,
      lapGapSum: 0,
      lapGapN: 0,
      puncture: false,
      failAt: null,
      failKind: null,
      laps: [],
      bestLap: Infinity,
      bestSegs: new Array(tr.nSeg).fill(Infinity),
      finishTime: null,
      ai: { stops: plan.stops, style: plan.style, doneStops: 0 },
      script: null,
      human: isHuman,
      radioCooldown: {},
      outLap: false,
      paceFactor: (tr.refLap + team.pace + d.pace) / tr.refLap,
      penalties: [],
      trackLimits: 0,
      damage: emptyDamage(),
      wingChange: false,
      dtRequest: false,
      servingDT: false,
    };
  });

  const st: SimState = {
    cfg,
    t: 0,
    rng,
    incSeed: (cfg.seed * 7919) | 0,
    cars,
    flag: 'green',
    neutral: null,
    scInThisLap: false,
    greenSinceLap: 1,
    leaderLap: 1,
    leaderIdx: 0,
    chequered: false,
    finishOrder: [],
    finished: false,
    lastEntry: tr.segs.map(() => ({ car: -1, enter: -1 })),
    boxFreeAt: {},
    bestSegs: new Array(tr.nSeg).fill(Infinity),
    bestLap: { time: Infinity, car: -1, lap: 0 },
    lineTimes: [0],
    events: [],
    trackTemp: cfg.trackTemp,
    headless,
    humans: cars.filter((c) => c.human).map((c) => c.idx),
    scripted: real ? real.neutral.map((n) => ({ ...n })) : [],
    debris: null,
    penSeq: 0,
    coach: { moments: [], seen: {}, last: {}, trouble: {} },
  };
  if (real) {
    for (const c of cars) {
      if (c.human) continue;
      if (real.dns.includes(c.driver)) {
        c.status = 'dnf';
        c.dnfReason = 'DNS';
      }
      const r = real.retire.find((x) => x.driver === c.driver);
      if (r) {
        c.failAt = (r.lap - 1) * tr.nSeg + r.seg;
        c.failKind = 'mech';
        c.dnfReason = r.reason;
      }
    }
  }

  // lap-1 first-corner incident
  if (cfg.incidentRate > 0 && chance(rng, 0.06 * cfg.incidentRate * tr.incidentRate)) {
    const victim = cars[Math.floor(uniform(rng, 4, cars.length))];
    victim.failAt = 2;
    victim.failKind = 'crash';
  }

  log(st, 'info', `Lights out at ${tr.name}. ${tr.laps} laps. Track ${cfg.trackTemp}°C.`, undefined, true);
  for (const c of cars) if (c.status === 'running') launchCheck(st, c);
  // launch: process cars in grid order so blocking off the line works
  for (const c of cars) if (c.status === 'running') enterSegment(st, c, 0, true);
  return st;
}

function makePlanFor(rng: Rng, tr: Track, start: Compound) {
  const lap = (a: number, b: number) => Math.round((uniform(rng, a, b) * tr.laps) / 58);
  if (start === 'S') return [{ lap: lap(9, 16), compound: 'H' as Compound }];
  if (start === 'H') return [{ lap: lap(24, 40), compound: 'M' as Compound }];
  return [{ lap: lap(14, 27), compound: 'H' as Compound }];
}

// ---------------------------------------------------------------------------------------------
// Physics of one mini-sector

export interface SegOpts {
  flag: Flag;
  rng: Rng | null;
  scLeader: boolean;
  launch: boolean;
  evo: number;
  trackTemp: number;
}

/** Time for car c to cover segment seg given the gap to the car ahead. Mutates tyres, fuel, battery. */
export function segmentPhysics(tr: Track, c: CarState, seg: Segment, gap: number, o: SegOpts): { time: number; dirty: number; mistake: boolean } {
  const drv = driverById(c.driver);
  const green = o.flag === 'green';
  let time = seg.refTime * c.paceFactor;
  time += c.fuel * tr.fuelEffect * seg.timeShare;
  time += tyrePenalty(c.tyres).total * seg.gripW;
  time += MODE[c.paceMode].dt * seg.timeShare;

  // ERS / battery
  let ersDt = 0;
  let socD = 1.0; // recharge freely behind SC / VSC
  if (green) {
    const e = ERS[c.ersActual];
    ersDt = e.dt;
    socD = e.soc + MODE[c.paceMode].soc;
    if (c.otActive) {
      ersDt += OVERTAKE.dt;
      socD += OVERTAKE.soc;
    }
    if (c.soc <= 0.05 && socD < 0) {
      ersDt = CLIP.dt;
      socD = CLIP.soc;
    }
  }
  time += ersDt * seg.powerW;
  c.soc = Math.max(0, Math.min(SOC_MAX, c.soc + socD * seg.timeShare));

  // dirty air (aero corners) and tow (straights)
  const dirty = green && gap < 3 ? Math.exp(-gap / 0.9) : 0;
  time += DIRTY_LOSS * dirty * seg.aeroW;
  if (green && gap < 1.5) time -= TOW_GAIN * Math.exp(-gap / 0.6) * seg.powerW;

  time -= tr.evolution * o.evo * seg.timeShare;
  if (c.defending && green) time += 0.12 * seg.timeShare;
  // damage: wing and floor cost downforce (corners); a mechanical problem costs everywhere
  const dmg = c.damage;
  time += (dmg.wing + dmg.floor) * seg.aeroW + (dmg.mech?.loss ?? 0) * seg.timeShare;

  let mistake = false;
  if (o.rng) {
    time += normal(o.rng, 0, drv.consistency * Math.sqrt(seg.timeShare));
    if (green && chance(o.rng, 0.012 * drv.err * MODE[c.paceMode].err * seg.gripW)) {
      mistake = true;
      time += uniform(o.rng, 0.3, 1.6);
      if (chance(o.rng, 0.12)) c.tyres.flatSpot += 0.12;
    }
  }
  if (o.launch) time += 8.5 + (c.gridPos - 1) * 0.15 + (o.rng ? normal(o.rng, 0, 0.18) : 0);
  if (c.puncture) time *= 1.9;

  if (o.flag === 'vsc') time = Math.max(time, seg.refTime * tr.vscLapTimeFactor);
  if (o.flag === 'sc') time = o.scLeader ? seg.refTime * tr.scLapTimeFactor : Math.max(time, seg.refTime * 1.2);

  const flagFuel = o.flag === 'sc' ? 0.45 : o.flag === 'vsc' ? 0.55 : 1;
  c.fuel -= (tr.raceFuel / tr.laps) * MODE[c.paceMode].fuel * flagFuel * seg.timeShare;

  updateTyres(c.tyres, seg, time, {
    mode: c.paceMode,
    dirty,
    flag: o.flag,
    trackTemp: o.trackTemp,
    fuel: c.fuel,
    inPit: false,
    tyreMgmt: drv.tyreMgmt,
    bias: tr.tyreBias,
    evo: o.evo,
    frontWear: 1 + 0.25 * dmg.wing,
  });
  return { time, dirty, mistake };
}

/** Time spent in the pit lane alongside one pit segment, excluding stationary time. */
export function laneTime(tr: Track, segIdx: number): number {
  const lenSum = tr.pitSegs.reduce((a, s) => a + tr.segs[s].length, 0);
  return tr.segs[segIdx].refTime * 1.0 + (tr.laneDelta * tr.segs[segIdx].length) / lenSum;
}

// ---------------------------------------------------------------------------------------------
// Event loop

/** track rubbering-in: most of it comes in the first ~15 laps of the race (fitted to 2026 AUS) */
function evo(st: SimState) {
  return Math.min(1, st.leaderLap / 15);
}

function enterSegment(st: SimState, c: CarState, t: number, launch = false) {
  const tr = track(st);
  const s = c.seg;
  const seg = tr.segs[s];
  c.segEnter = t;

  if (c.inPit) {
    let time = laneTime(tr, s);
    const boxSeg = tr.pitSegs[tr.boxSegPos];
    if (s === boxSeg) {
      if (c.servingDT) serveDT(st, c);
      else time = doPitStop(st, c, t, time);
    }
    updateTyres(c.tyres, seg, time, {
      mode: c.paceMode, dirty: 0, flag: st.flag, trackTemp: st.trackTemp, fuel: c.fuel, inPit: true,
      tyreMgmt: 1, bias: tr.tyreBias, evo: evo(st),
    });
    c.fuel -= (tr.raceFuel / tr.laps) * 0.3 * seg.timeShare;
    c.segExit = t + time;
    return;
  }

  // physical gap to the car ahead at this timing line
  const le = st.lastEntry[s];
  let gap = Infinity;
  let aheadIdx = -1;
  if (!launch && le.car >= 0 && le.car !== c.idx) {
    const a = st.cars[le.car];
    if (a.status === 'running' && !a.inPit) {
      gap = t - le.enter;
      aheadIdx = le.car;
      a.gapBehind = gap;
    }
  }
  c.gapAhead = gap;
  c.aheadIdx = aheadIdx;
  c.lapGapSum += Math.min(gap, 5);
  c.lapGapN++;

  if (s === 0) {
    const lap = currentLap(st, c);
    c.otActive = st.flag === 'green' && lap >= 3 && lap - st.greenSinceLap >= 2 && gap < OVERTAKE.window;
  }

  const scLeader = st.flag === 'sc' && st.leaderIdx === c.idx;
  const phys = segmentPhysics(tr, c, seg, gap, { flag: st.flag, rng: st.rng, scLeader, launch, evo: evo(st), trackTemp: st.trackTemp });
  if (phys.mistake && c.human) radio(st, c, 'mistake', `${c.driver}: Sorry, lost it a bit in ${seg.name}.`, 0);
  if (phys.mistake) mistakeDamage(st, c, st.rng);
  debrisCheck(st, c, s, t);
  let exit = t + phys.time;

  // traffic: the car we would arrive behind at the end of this mini-sector
  let blocker: CarState | null = null;
  for (const o of st.cars) {
    if (o === c || o.status !== 'running' || o.inPit || o.seg !== s || o.segEnter > t) continue;
    if (!blocker || o.segExit > blocker.segExit) blocker = o;
  }
  const neutral = st.flag !== 'green';
  const minGap = neutral ? (st.flag === 'sc' ? SC_GAP : MIN_GAP_CORNER) : seg.kind === 'straight' ? MIN_GAP_STRAIGHT : MIN_GAP_CORNER;
  if (blocker && exit < blocker.segExit + minGap) {
    const b = blocker;
    const need = b.segExit + minGap;
    const deficit = need - exit;
    const lapped = c.progress - b.progress > tr.nSeg / 2;
    let passed = false;
    if (!neutral) {
      if (lapped && (seg.pass > 0 || seg.kind === 'straight')) passed = chance(st.rng, 0.85);
      else if (!lapped && (seg.pass > 0 || launch)) {
        const bDrv = driverById(b.driver);
        const drv = driverById(c.driver);
        const bDur = b.segExit - b.segEnter;
        const x = Math.max(0, c.pressure + (bDur - phys.time) + Math.max(0, 0.25 - gap) * 0.5);
        const zone = launch ? 0.3 : seg.pass * (currentLap(st, c) === 1 ? 1.3 : 1);
        let p = zone * (1 - Math.exp(-x / 0.2)) * (drv.craft / bDrv.craft) ** 2;
        if (b.defending) p *= 0.8;
        if (b.soc < 0.3) p *= 1.25;
        passed = chance(st.rng, Math.min(0.95, p));
        // a closely fought move can end in contact
        if (st.flag === 'green') passContact(st, c, b, launch, Math.min(1, x / 0.4));
      }
    }
    if (passed) {
      exit = Math.min(exit + 0.15, b.segExit - 0.1);
      exit = Math.max(exit, t + phys.time * 0.9);
      b.segExit = Math.max(b.segExit + (lapped ? 0.5 : 0.15), exit + MIN_GAP_CORNER);
      c.pressure = 0;
      if (!lapped && (c.human || b.human || currentLap(st, c) === 1)) {
        const posTxt = c.human || b.human ? ` (${seg.name})` : '';
        log(st, 'pass', `${c.driver} passes ${b.driver}${posTxt}`, c.idx, c.human || b.human);
      }
    } else {
      c.pressure = Math.min(1.5, c.pressure * 0.5 + deficit);
      exit = need + (seg.pass > 0 && !neutral ? 0.05 : 0);
    }
  } else {
    c.pressure = 0;
  }

  st.lastEntry[s] = { car: c.idx, enter: t };
  c.segExit = exit;
}

function doPitStop(st: SimState, c: CarState, t: number, lane: number): number {
  const team = teamById(c.team);
  const arrive = t + lane * 0.5;
  const start = Math.max(arrive, st.boxFreeAt[c.team] ?? 0);
  let stat = Math.max(1.9, normal(st.rng, team.pitMean, team.pitSd));
  if (chance(st.rng, 0.03)) stat += uniform(st.rng, 1.5, 8);
  // time penalties are served first: the car sits for the penalty before the crew can work on it
  const pen = serveAtStop(st, c);
  stat += pen;
  let nose = 0;
  if (c.wingChange && c.damage.wing > 0) {
    nose = uniform(st.rng, WING_CHANGE.lo, WING_CHANGE.hi);
    stat += nose;
    c.damage.wing = 0;
  }
  c.wingChange = false;
  st.boxFreeAt[c.team] = start + stat + 1.0;
  const queued = start - arrive;

  const req = c.pitRequest!;
  const set = c.sets.find((x) => x.id === req.setId && x.available) ?? c.sets.find((x) => x.available) ?? c.sets[0];
  set.available = false;
  // the in-lap is the lap on which the car entered the pit lane; the box may be before or after the line
  const tr = track(st);
  const boxSeg = tr.pitSegs[tr.boxSegPos];
  const inLap = currentLap(st, c) - (boxSeg >= tr.pitEntrySeg ? 0 : 1);
  const prev = c.stints[c.stints.length - 1];
  prev.endLap = inLap;
  c.tyres = fitTyres(set);
  c.stints.push({ compound: set.compound, startLap: inLap + 1, endLap: null, setId: set.id, startAge: set.usedLaps });
  c.pitRequest = null;
  c.pitStops++;
  c.lastPitLap = inLap;
  c.lastStationary = stat + queued;
  c.puncture = false;
  c.outLap = true;
  replanAfterStop(st, c);
  pitOffences(st, c, t);
  let extra = queued > 0.3 ? ` (+${queued.toFixed(1)}s queued behind teammate)` : '';
  if (pen) extra += ` incl. ${pen}s penalty`;
  if (nose) extra += ` incl. new front wing (${nose.toFixed(1)}s)`;
  log(st, 'pit', `${c.driver} pits: ${COMPOUNDS[set.compound].name}${set.usedLaps ? ` (used ${set.usedLaps})` : ''}, ${stat.toFixed(1)}s${extra}`, c.idx, c.human);
  return start - t + stat + lane * 0.5;
}

function processExit(st: SimState, c: CarState) {
  const tr = track(st);
  const t = c.segExit;
  const s = c.seg;
  const segTime = t - c.segEnter;
  c.curSegs[s] = segTime;
  c.progress++;
  c.cross[c.progress] = t;

  if (!c.inPit && st.flag === 'green' && c.progress > tr.nSeg) {
    if (segTime < c.bestSegs[s]) c.bestSegs[s] = segTime;
    if (segTime < st.bestSegs[s]) st.bestSegs[s] = segTime;
  }
  const lead = st.cars[st.leaderIdx];
  if (lead.status !== 'running' || c.progress > lead.progress) st.leaderIdx = c.idx;

  if (c.inPit && s === tr.pitSegs[tr.pitSegs.length - 1]) c.inPit = false;

  if (c.failAt !== null && c.progress >= c.failAt) return retire(st, c);
  if (c.fuel <= 0) return retire(st, c, 'Out of fuel');

  c.seg = (s + 1) % tr.nSeg;
  if (c.seg === 0) {
    completeLap(st, c, t);
    if (c.status !== 'running') return;
  }

  // tyre failure risk once the tread is gone
  if (!c.puncture && maxWear(c.tyres) > 1.05 && chance(st.rng, 0.02 * (maxWear(c.tyres) - 1.0) * 10 * tr.segs[s].gripW * 17)) {
    c.puncture = true;
    log(st, 'radio', `${c.driver}: PUNCTURE! The tyre's gone!`, c.idx, true);
  }

  if (c.seg === tr.pitEntrySeg - 1) {
    const call = aiPitDecision(st, c);
    if (c.human) coachPitPoint(st, c, call);
  }
  if (c.seg === tr.pitEntrySeg && c.puncture && !c.pitRequest) {
    const set = c.sets.filter((x) => x.available).sort((a, b) => COMPOUNDS[b.compound].life - COMPOUNDS[a.compound].life)[0];
    if (set) c.pitRequest = { setId: set.id };
    if (set && c.human) coachPuncture(st, c, set.compound);
  }
  if (c.seg === tr.pitEntrySeg && c.dtRequest && pendingDT(c) && st.flag === 'green' && currentLap(st, c) < tr.laps) {
    // a drive-through can't be combined with a stop: serve it first, any stop comes next lap
    c.inPit = true;
    c.servingDT = true;
    c.outLap = true;
    if (c.human) log(st, 'engineer', `${c.driver} in the pit lane for the drive-through.`, c.idx);
  } else if (c.seg === tr.pitEntrySeg && c.pitRequest && currentLap(st, c) < tr.laps) {
    c.inPit = true;
    if (c.human) log(st, 'engineer', `${c.driver} in the pit lane.`, c.idx);
  }
  enterSegment(st, c, t);
}

function retire(st: SimState, c: CarState, reason?: string) {
  const tr = track(st);
  c.status = 'dnf';
  const kind = c.failKind;
  c.dnfReason = reason ?? c.dnfReason ?? (kind === 'crash' ? 'Accident' : 'Mechanical');
  log(st, 'dnf', `${c.driver} OUT — ${c.dnfReason} (${tr.segs[c.seg].name}, lap ${currentLap(st, c)})`, c.idx, true);
  if (st.leaderIdx === c.idx) recomputeLeader(st);
  if (kind === 'crash' && !reason) st.debris = { seg: c.seg, until: st.t + 100 };
  if (reason || st.cfg.scenario === 'real') return;
  const r = hash01(st.incSeed, c.idx, c.progress, 3);
  const kindNeutral: 'sc' | 'vsc' | null =
    kind === 'crash' ? (r < 0.62 ? 'sc' : r < 0.9 ? 'vsc' : null) : r < 0.2 ? 'sc' : r < 0.65 ? 'vsc' : null;
  if (kindNeutral) neutralise(st, kindNeutral);
}

function recomputeLeader(st: SimState) {
  let best = -1;
  for (const o of st.cars) {
    if (o.status !== 'running') continue;
    if (best < 0 || o.progress > st.cars[best].progress || (o.progress === st.cars[best].progress && o.cross[o.progress] < st.cars[best].cross[o.progress])) best = o.idx;
  }
  if (best >= 0) st.leaderIdx = best;
}

/** Deploy (or extend/upgrade) a Safety Car or Virtual Safety Car. */
export function neutralise(st: SimState, kind: 'sc' | 'vsc', delay?: number) {
  const tr = track(st);
  if (st.chequered) return;
  const dur = kind === 'vsc' ? uniform(st.rng, 60, 120) : uniform(st.rng, 3, 4.5) * tr.refLap * tr.scLapTimeFactor;
  const at = st.t + (delay ?? uniform(st.rng, 4, 12));
  const n = st.neutral;
  if (n) {
    if (kind === 'sc' && n.kind === 'vsc') {
      st.neutral = { kind, deployAt: at, endAt: at + dur, ending: false, deployed: false };
    } else n.endAt = Math.max(n.endAt, at + dur * 0.6);
    return;
  }
  st.neutral = { kind, deployAt: at, endAt: at + dur, ending: false, deployed: false };
}

function checkFlags(st: SimState, t: number) {
  const next = st.scripted[0];
  if (next && t >= next.start - 1 && !st.neutral && !st.chequered) {
    st.scripted.shift();
    st.neutral = { kind: next.kind, deployAt: next.start, endAt: next.end, ending: false, deployed: false };
  }
  const n = st.neutral;
  if (!n) return;
  if (!n.deployed && t >= n.deployAt) {
    n.deployed = true;
    st.flag = n.kind;
    for (const c of st.cars) c.otActive = false;
    log(st, 'flag', n.kind === 'sc' ? 'SAFETY CAR DEPLOYED' : 'VIRTUAL SAFETY CAR DEPLOYED', undefined, true);
    return;
  }
  if (!n.deployed) return;
  if (n.kind === 'vsc') {
    if (!n.ending && t >= n.endAt) {
      n.ending = true;
      n.endAt = t + 10;
      log(st, 'flag', 'VSC ENDING', undefined, true);
    } else if (n.ending && t >= n.endAt) {
      st.flag = 'green';
      st.neutral = null;
      st.greenSinceLap = st.leaderLap;
      log(st, 'flag', 'GREEN FLAG — VSC over', undefined, true);
    }
  } else if (!n.ending && t >= n.endAt) {
    n.ending = true;
    log(st, 'flag', 'SAFETY CAR IN THIS LAP', undefined, true);
  }
}

function completeLap(st: SimState, c: CarState, t: number) {
  const tr = track(st);
  const lap = c.progress / tr.nSeg;
  const time = t - c.lapStart;
  c.lapStart = t;
  if (st.lineTimes[lap] === undefined) st.lineTimes[lap] = t;
  if (lap >= st.leaderLap) st.leaderLap = Math.min(tr.laps, lap + 1);
  const sectors = [0, 0, 0];
  tr.segs.forEach((sg, i) => (sectors[sg.sector] += c.curSegs[i]));
  const pitIn = c.inPit;
  // if the tyres were changed before the line, the in-lap was done on the previous set
  const changedThisLap = pitIn && c.tyres.stintLaps === 0 && c.stints.length > 1;
  const lapStint = changedThisLap ? c.stints[c.stints.length - 2] : c.stints[c.stints.length - 1];
  const order = classify(st);
  const rec = {
    lap,
    time,
    sectors,
    segs: c.curSegs.slice(),
    compound: lapStint.compound,
    tyreAge: changedThisLap ? lapStint.startAge + (lap - lapStint.startLap + 1) : c.tyres.age,
    pos: order.indexOf(c.idx) + 1,
    gap: t - st.lineTimes[lap],
    raceTime: t,
    pitIn,
    pitOut: c.outLap && !pitIn,
    flag: st.flag,
    fuel: c.fuel,
    soc: c.soc,
    wear: (c.tyres.wear[0] + c.tyres.wear[1] + c.tyres.wear[2] + c.tyres.wear[3]) / 4,
    avgGapAhead: c.lapGapN ? c.lapGapSum / c.lapGapN : 5,
    mode: c.paceMode,
  };
  c.laps.push(rec);
  if (rec.pitOut) c.outLap = false;
  c.lapGapSum = 0;
  c.lapGapN = 0;
  if (!changedThisLap) {
    c.tyres.age++;
    c.tyres.stintLaps++;
  }
  if (!pitIn && !rec.pitOut && st.flag === 'green' && lap > 1 && time < c.bestLap) {
    c.bestLap = time;
    if (time < st.bestLap.time) {
      st.bestLap = { time, car: c.idx, lap };
      if (lap > 3) log(st, 'fastest', `Fastest lap: ${c.driver} ${fmtLap(time)}`, c.idx);
    }
  }

  // finish
  if (st.chequered || lap >= tr.laps) {
    if (!st.chequered) {
      st.chequered = true;
      log(st, 'flag', `CHEQUERED FLAG — ${c.driver} wins`, c.idx, true);
    }
    c.status = 'finished';
    const add = finishPenalties(c);
    c.finishTime = t + add;
    if (add) log(st, 'steward', `${c.driver}: +${add}s added to race time (penalty not served in a stop)`, c.idx, true);
    st.finishOrder.push(c.idx);
    st.finishOrder.sort((a, b) => st.cars[b].laps.length - st.cars[a].laps.length || st.cars[a].finishTime! - st.cars[b].finishTime!);
    return;
  }

  // Safety Car comes in: race goes green when the leader crosses the line
  if (st.neutral?.kind === 'sc' && st.neutral.ending && st.lineTimes[lap] === t) {
    st.flag = 'green';
    st.neutral = null;
    st.greenSinceLap = lap + 1;
    log(st, 'flag', 'GREEN FLAG — racing resumes', undefined, true);
  }

  lapChecks(st, c, lap);
  if (c.status !== 'running') {
    log(st, 'dnf', `${c.driver} OUT — ${c.dnfReason}`, c.idx, true);
    if (st.leaderIdx === c.idx) recomputeLeader(st);
    return;
  }

  // random incidents
  const rate = st.cfg.incidentRate * tr.incidentRate;
  if (rate > 0 && st.flag === 'green' && c.failAt === null) {
    const drv = driverById(c.driver);
    const team = teamById(c.team);
    const pCrash = 0.00028 * rate * drv.err * (c.paceMode === 'push' ? 1.6 : 1);
    const pMech = 0.00025 * rate * team.reliability;
    const r = hash01(st.incSeed, c.idx, lap);
    if (r < pCrash + pMech) {
      c.failAt = c.progress + 1 + Math.floor(hash01(st.incSeed, c.idx, lap, 7) * (tr.nSeg - 1));
      c.failKind = r < pCrash ? 'crash' : 'mech';
    }
  }

  if (!c.human || st.cfg.playerAutopilot) aiModes(st, c);
  else if (c.ersMode === 'auto') aiModes(st, c, true);
  if (c.human) {
    humanRadio(st, c);
    coachAtLine(st, c);
  }
}

/** Next event: car whose mini-sector exit comes first. */
function nextCar(st: SimState): CarState | null {
  let best: CarState | null = null;
  for (const c of st.cars) if (c.status === 'running' && (!best || c.segExit < best.segExit)) best = c;
  return best;
}

export function advanceTo(st: SimState, T: number) {
  for (;;) {
    const c = nextCar(st);
    if (!c) {
      st.finished = true;
      break;
    }
    if (c.segExit > T) break;
    st.t = c.segExit;
    checkFlags(st, st.t);
    processExit(st, c);
  }
  if (!st.finished) {
    checkFlags(st, T);
    st.t = Math.max(st.t, T);
  }
}

export function runToEnd(st: SimState, maxT = 4 * 3600) {
  advanceTo(st, maxT);
}

// ---------------------------------------------------------------------------------------------
// Queries used by the UI and the AI

/** Race order: finished/running by timing points crossed, then by time crossed. DNFs last. */
export function classify(st: SimState): number[] {
  return st.cars
    .map((c) => c.idx)
    .sort((a, b) => {
      const A = st.cars[a];
      const B = st.cars[b];
      const da = A.status === 'dnf' ? 1 : 0;
      const db = B.status === 'dnf' ? 1 : 0;
      if (da !== db) return da - db;
      if (A.progress !== B.progress) return B.progress - A.progress;
      // at the flag, time penalties count
      if (A.finishTime !== null && B.finishTime !== null) return A.finishTime - B.finishTime;
      return A.cross[A.progress] - B.cross[B.progress];
    });
}

/** Race gap: how far b is behind a (s) at their latest common timing point, and laps down. */
export function raceGap(st: SimState, a: CarState, b: CarState): { gap: number; laps: number } {
  const n = track(st).nSeg;
  const p = Math.min(a.progress, b.progress);
  const gap = b.cross[p] - a.cross[p];
  let laps = 0;
  const pb = b.progress;
  while (a.cross[pb + (laps + 1) * n] !== undefined && a.cross[pb + (laps + 1) * n] <= b.cross[pb]) laps++;
  return { gap, laps };
}

/** Where a car is: segment and fraction through it, or the fraction along the pit lane. */
export function carLocation(st: SimState, c: CarState, now = st.t): { seg: number; frac: number; pitFrac: number | null } {
  const tr = track(st);
  const span = c.segExit - c.segEnter || 1;
  const frac = Math.max(0, Math.min(1, (now - c.segEnter) / span));
  if (c.inPit) {
    const k = tr.pitSegs.indexOf(c.seg);
    return { seg: c.seg, frac, pitFrac: (k + frac) / tr.pitSegs.length };
  }
  return { seg: c.seg, frac, pitFrac: null };
}

/** The last time car c passed the point (seg, frac), at or before now. */
export function timeAtPoint(st: SimState, c: CarState, seg: number, frac: number, now = st.t): number | null {
  const n = track(st).nSeg;
  // progress index of the most recent entry into seg
  let p = c.progress - ((c.seg - seg + n) % n);
  for (let k = 0; k < 2; k++, p -= n) {
    if (p < 0) return null;
    const enter = c.cross[p];
    const exit = p === c.progress ? c.segExit : c.cross[p + 1];
    if (enter === undefined || exit === undefined) continue;
    const tt = enter + frac * (exit - enter);
    if (tt <= now) return tt;
  }
  return null;
}

/** How many seconds behind `ref` (on the road) car o currently is: 0 .. one lap. */
export function physicalGapBehind(st: SimState, ref: CarState, o: CarState): number | null {
  const loc = carLocation(st, o);
  const tt = timeAtPoint(st, ref, loc.seg, loc.frac);
  return tt === null ? null : st.t - tt;
}

/** Expected time lost by making a pit stop now (lane + stationary − time on track). */
export function expectedPitLoss(st: SimState, c: CarState, flag: Flag = st.flag): number {
  const tr = track(st);
  const team = teamById(c.team);
  const f = flag === 'sc' ? tr.scLapTimeFactor * 0.92 : flag === 'vsc' ? tr.vscLapTimeFactor : 1;
  let lane = 0;
  let onTrack = 0;
  for (const s of tr.pitSegs) {
    lane += laneTime(tr, s);
    onTrack += tr.segs[s].refTime * (flag === 'green' ? c.paceFactor : f);
  }
  return lane + team.pitMean - onTrack;
}

export function fmtLap(t: number): string {
  if (!isFinite(t)) return '—';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

// ---------------------------------------------------------------------------------------------
// User commands

export function requestPit(st: SimState, carIdx: number, setId: number | null) {
  const c = st.cars[carIdx];
  if (setId === null) {
    c.pitRequest = null;
    log(st, 'engineer', `${c.driver}: stay out, stay out.`, c.idx, true);
    return;
  }
  const set = c.sets.find((x) => x.id === setId);
  if (!set || !set.available) return;
  c.pitRequest = { setId };
  const tr = track(st);
  const late = c.seg >= tr.pitEntrySeg || c.inPit;
  log(st, 'engineer', `${c.driver}: box, box${late ? ' (next lap — too late for this one)' : ''}. ${COMPOUNDS[set.compound].name}s.`, c.idx, true);
}

// ---------------------------------------------------------------------------------------------
// Driver radio for user-controlled cars

function radio(st: SimState, c: CarState, key: string, text: string, cooldownLaps = 5) {
  const lap = currentLap(st, c);
  if ((c.radioCooldown[key] ?? -99) + cooldownLaps > lap) return;
  c.radioCooldown[key] = lap;
  log(st, 'radio', text, c.idx, true);
}

function humanRadio(st: SimState, c: CarState) {
  const tr = track(st);
  const comp = COMPOUNDS[c.tyres.compound];
  const ty = c.tyres;
  const fronts = (ty.carcass[0] + ty.carcass[1]) / 2;
  const rears = (ty.carcass[2] + ty.carcass[3]) / 2;
  const d = c.driver;
  const lastGap = c.laps.length ? c.laps[c.laps.length - 1].avgGapAhead : 5;
  if (fronts > comp.hi + 4 && lastGap < 1.5) radio(st, c, 'dirty', `${d}: Fronts are overheating in the dirty air, I can't follow.`);
  else if (fronts > comp.hi + 4 || rears > comp.hi + 4) radio(st, c, 'hot', `${d}: Tyres are too hot, they're sliding.`);
  if (c.tyres.stintLaps === 1 && fronts < comp.lo - 3) radio(st, c, 'cold', `${d}: No grip, tyres are still cold.`, 2);
  const w = maxWear(ty);
  if (w > 0.85 && w < 0.95) radio(st, c, 'wear85', `${d}: Rears are starting to go. How long on these?`, 6);
  if (w >= 0.95) radio(st, c, 'wear95', `${d}: The tyres are finished! Box?`, 3);
  if (c.soc < 0.25 && st.flag === 'green') radio(st, c, 'soc', `${d}: Battery's empty, I'm clipping down every straight.`, 4);
  if (c.gapBehind < 1.0 && st.flag === 'green') radio(st, c, 'behind', `Engineer: Car behind within a second, he'll have Overtake Mode.`, 4);
  if (c.otActive) radio(st, c, 'ot', `Engineer: Overtake Mode available this lap.`, 4);
  const lapsLeft = tr.laps - lapsDone(st, c);
  const fuelNeed = (lapsLeft * tr.raceFuel) / tr.laps;
  const margin = c.fuel - fuelNeed;
  if (margin < 0) radio(st, c, 'fuel', `Engineer: Fuel is ${margin.toFixed(1)} kg to target. We need lift and coast (Manage / Conserve).`, 5);
}
