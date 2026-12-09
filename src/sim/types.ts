// Core types for the race simulation.
// Units: time in seconds, distance in metres, energy in MJ, fuel in kg, temperature in °C.

export type Compound = 'S' | 'M' | 'H';
export type PaceMode = 'push' | 'race' | 'manage' | 'conserve';
export type ErsMode = 'auto' | 'harvest' | 'balanced' | 'attack';
export type Flag = 'green' | 'vsc' | 'sc';
export type CornerKind = 'straight' | 'fast' | 'medium' | 'slow';
export type CarStatus = 'running' | 'finished' | 'dnf';

export type Pt = [number, number];

/** A mini-sector as authored in a track file. */
export interface SegmentDef {
  name: string;
  sector: 0 | 1 | 2;
  /** metres */
  length: number;
  /** typical average speed through the mini-sector, km/h (only used for relative timing) */
  speed: number;
  kind: CornerKind;
  /** dominant corner direction: R loads the left-side tyres */
  dir: 'L' | 'R' | '-';
  /** base overtaking chance when a faster car arrives alongside (0 = no realistic chance) */
  pass: number;
  /** measured reference time through the mini-sector (overrides length/speed) */
  time?: number;
  /** corner label for the map */
  label?: string;
  /** map waypoints; the first one is the start of this mini-sector */
  path: Pt[];
}

/** A mini-sector after derivation of weights. All *W fields sum to 1 over a lap. */
export interface Segment extends SegmentDef {
  index: number;
  /** reference time at refLap pace */
  refTime: number;
  /** share of lap time (sums to 1) */
  timeShare: number;
  /** where tyre grip shows up in lap time */
  gripW: number;
  /** where engine / ERS deployment shows up in lap time */
  powerW: number;
  /** where aero load (and therefore dirty air) shows up */
  aeroW: number;
  /** where tyre wear is generated */
  wearW: number;
  /** -1..1 local tyre heating relative to lap average */
  heat: number;
  /** distance from start line to start of segment */
  startDist: number;
}

export interface TrackDef {
  id: string;
  name: string;
  shortName: string;
  laps: number;
  /** metres */
  length: number;
  /** clean lap for the reference (fastest) car, zero fuel, warm new soft tyres */
  refLap: number;
  /** segment index where a car has to be committed to pit (it enters pit lane while in this one) */
  pitEntrySeg: number;
  /** segments the pit lane runs alongside, in order; the last is where cars rejoin at its exit */
  pitSegs: number[];
  /** index into pitSegs of the segment where the garages are */
  boxSegPos: number;
  /** extra time vs driving the pitSegs at race pace, excluding stationary time (speed limit 80 km/h) */
  laneDelta: number;
  pitPath: Pt[];
  segments: SegmentDef[];
  defaultTrackTemp: number;
  airTemp: number;
  compoundNames: Record<Compound, string>;
  /** s/lap per kg of fuel */
  fuelEffect: number;
  /** total lap-time gain from rubbering-in across the race */
  evolution: number;
  /** full race fuel requirement at 'race' pace, kg */
  raceFuel: number;
  /** relative tyre wear on this circuit [FL, FR, RL, RR] */
  tyreBias: [number, number, number, number];
  /** per-car per-lap probability scalers */
  incidentRate: number;
  scLapTimeFactor: number;
  vscLapTimeFactor: number;
  notes: string[];
  /** real qualifying order for this event, if known */
  realGrid?: string[];
  /** what actually happened, for the "replay the real race" scenario */
  realRace?: {
    dns: string[];
    /** retirement at the given lap (1-based) and mini-sector */
    retire: { driver: string; lap: number; seg: number; reason: string }[];
    /** neutralisations in race seconds from lights out (end = "VSC ENDING") */
    neutral: { kind: 'sc' | 'vsc'; start: number; end: number }[];
  };
}

export interface Track extends TrackDef {
  segs: Segment[];
  nSeg: number;
}

export interface TeamDef {
  id: string;
  name: string;
  color: string;
  /** s/lap slower than reference car */
  pace: number;
  pitMean: number;
  pitSd: number;
  /** multiplier on mechanical failure probability */
  reliability: number;
  powerUnit: string;
}

export interface DriverDef {
  id: string; // 3-letter code
  name: string;
  number: number;
  team: string;
  /** s/lap relative to team's car potential */
  pace: number;
  /** lap-to-lap σ in s */
  consistency: number;
  /** wear multiplier: < 1 is gentler on tyres */
  tyreMgmt: number;
  /** racecraft for attacking/defending, ~1 */
  craft: number;
  /** error multiplier */
  err: number;
}

export interface TyreSet {
  id: number;
  compound: Compound;
  /** laps already done on this set before the race (e.g. from qualifying) */
  usedLaps: number;
  available: boolean;
}

/** One tyre set fitted to a car: four corners [FL, FR, RL, RR]. */
export interface TyreState {
  compound: Compound;
  setId: number;
  /** laps on this set including laps from before the race */
  age: number;
  stintLaps: number;
  carcass: number[];
  surface: number[];
  /** 0 = new, 1 = nominal end of useful life */
  wear: number[];
  flatSpot: number;
}

export interface LapRecord {
  lap: number;
  time: number;
  sectors: number[];
  segs: number[];
  compound: Compound;
  tyreAge: number;
  pos: number;
  /** gap to race leader at the line, s */
  gap: number;
  /** cumulative race time at line */
  raceTime: number;
  pitIn: boolean;
  pitOut: boolean;
  flag: Flag;
  fuel: number;
  soc: number;
  wear: number;
  /** average gap to the car in front through the lap (Infinity = clear air) */
  avgGapAhead: number;
  mode: PaceMode;
}

export interface Stint {
  compound: Compound;
  startLap: number;
  endLap: number | null;
  setId: number;
  startAge: number;
}

export interface AiPlan {
  stops: { lap: number; compound: Compound }[];
  style: 'aggressive' | 'normal' | 'conservative';
  doneStops: number;
}

export interface ScriptedPlan {
  /** absolute lap numbers on which to box (box at end of that lap), with compound */
  stops: { lap: number; compound: Compound }[];
}

export interface Penalty {
  id: number;
  /** 'time' = 5/10 s served at the next stop (or added at the end); 'dt' = drive-through */
  kind: 'time' | 'dt';
  secs: number;
  reason: string;
  lap: number;
  served: boolean;
  servedLap?: number;
  /** drive-through: last lap on which the car may enter the pits to serve it */
  deadlineLap?: number;
  /** added to the race time at the flag (not served in a stop) */
  addedAtEnd?: boolean;
}

export interface MechIssue {
  kind: string;
  /** s/lap lost */
  loss: number;
  /** chance per lap (in Race mode) that it turns into a retirement */
  hazard: number;
  since: number;
}

export interface Damage {
  /** front wing: s/lap lost (0 = none). Fixable with a nose change at a stop. Visible to everyone. */
  wing: number;
  /** floor / sidepod / bargeboard: s/lap lost. Not fixable during the race. Not visible to rivals. */
  floor: number;
  mech: MechIssue | null;
}

export interface CarState {
  idx: number;
  driver: string;
  team: string;
  status: CarStatus;
  dnfReason?: string;
  /** timing points crossed (each mini-sector exit is one). Lap L done at progress = L * nSeg */
  progress: number;
  seg: number;
  segEnter: number;
  segExit: number;
  /** cross[p] = time the car crossed timing point p (cross[0] = 0 start) */
  cross: number[];
  lapStart: number;
  curSegs: number[];
  gridPos: number;
  tyres: TyreState;
  sets: TyreSet[];
  stints: Stint[];
  fuel: number;
  soc: number;
  paceMode: PaceMode;
  ersMode: ErsMode;
  /** what the driver is actually running when ersMode is auto */
  ersActual: Exclude<ErsMode, 'auto'>;
  defending: boolean;
  otActive: boolean;
  pitRequest: { setId: number } | null;
  inPit: boolean;
  pitStops: number;
  lastPitLap: number;
  lastStationary: number;
  /** blocked-time pressure built up behind a slower car */
  pressure: number;
  gapAhead: number;
  gapBehind: number;
  aheadIdx: number;
  lapGapSum: number;
  lapGapN: number;
  puncture: boolean;
  failAt: number | null;
  failKind: 'crash' | 'mech' | null;
  laps: LapRecord[];
  bestLap: number;
  bestSegs: number[];
  finishTime: number | null;
  ai: AiPlan;
  /** if set, this car follows a fixed pit plan (used by what-if runs) */
  script: ScriptedPlan | null;
  /** player-controlled cars ignore the AI except when autopilot is on */
  human: boolean;
  radioCooldown: Record<string, number>;
  outLap: boolean;
  paceFactor: number;
  penalties: Penalty[];
  /** track-limits offences this race */
  trackLimits: number;
  damage: Damage;
  /** change the front wing at the next stop */
  wingChange: boolean;
  /** go through the pit lane to serve a drive-through at the next pit entry */
  dtRequest: boolean;
  /** currently in the pit lane serving a drive-through */
  servingDT: boolean;
}

export interface RaceEvent {
  t: number;
  lap: number;
  kind: 'flag' | 'pit' | 'dnf' | 'pass' | 'radio' | 'engineer' | 'info' | 'fastest' | 'steward';
  text: string;
  car?: number;
  important?: boolean;
}

export interface Neutralisation {
  kind: 'sc' | 'vsc';
  deployAt: number;
  endAt: number;
  ending: boolean;
  deployed: boolean;
}

export interface RaceConfig {
  trackId: string;
  playerDriver: string;
  seed: number;
  trackTemp: number;
  /** 0 = no random incidents, 1 = realistic, 2 = chaotic */
  incidentRate: number;
  /** AI makes the player's strategy calls too */
  playerAutopilot: boolean;
  /** also let the user drive the teammate's strategy */
  controlTeammate: boolean;
  playerStart?: Compound;
  /** start from the real 2026 qualifying order instead of a simulated one */
  realGrid?: boolean;
  /** 'real' = real grid + scripted real VSCs/retirements, no random incidents */
  scenario?: 'random' | 'real';
  /** contact, damage, penalties and non-terminal car problems: 0 = off, 1 = realistic (default), 2 = lots */
  racingIncidents?: number;
  /** learning mode: pause at key calls and explain what the strategist would do and why */
  learning?: boolean;
}

export type CoachKind = 'pit' | 'pace' | 'defend' | 'ers' | 'trouble';

export interface CoachOption {
  key: string;
  label: string;
  detail?: string;
}

/** One teaching moment from the learning-mode coach. */
export interface CoachMoment {
  id: string;
  kind: CoachKind;
  car: number;
  lap: number;
  title: string;
  /** the facts on screen right now, with numbers */
  situation: string[];
  /** the choices (empty = information only) */
  options: CoachOption[];
  /** the option the strategist picks */
  pick: string | null;
  /** the strategist's reasoning */
  why: string[];
  /** the general rule this moment teaches */
  principle: string;
  /** the autopilot has already made this call (watching), rather than waiting for yours */
  decided: boolean;
}

export interface CoachState {
  moments: CoachMoment[];
  /** moment ids (and once-per-race topics) already shown */
  seen: Record<string, true>;
  /** last advice per car, to spot changes */
  last: Record<number, { pace: string; ers: string; defend: boolean }>;
  /** what trouble a car had last time we looked, to spot new penalties and damage */
  trouble: Record<number, { pens: number; wing: number; floor: number; mech: boolean }>;
}

export interface SimState {
  cfg: RaceConfig;
  t: number;
  rng: { s: number };
  /** seed for incident rolls (kept separate so strategy changes don't change who crashes) */
  incSeed: number;
  cars: CarState[];
  flag: Flag;
  neutral: Neutralisation | null;
  scInThisLap: boolean;
  /** lap (of leader) since which racing is green; used for overtake-mode enabling */
  greenSinceLap: number;
  leaderLap: number;
  leaderIdx: number;
  chequered: boolean;
  finishOrder: number[];
  finished: boolean;
  /** last car to enter each segment on track (not pit lane) */
  lastEntry: { car: number; enter: number }[];
  boxFreeAt: Record<string, number>;
  bestSegs: number[];
  bestLap: { time: number; car: number; lap: number };
  /** time at which the leader crossed line at end of lap L: lineTimes[L] */
  lineTimes: number[];
  events: RaceEvent[];
  trackTemp: number;
  headless: boolean;
  /** cars controlled by the user */
  humans: number[];
  /** scripted neutralisations still to come (real-race replay) */
  scripted: { kind: 'sc' | 'vsc'; start: number; end: number }[];
  /** debris on track after a crash: punctures possible in that mini-sector until `until` */
  debris: { seg: number; until: number } | null;
  penSeq: number;
  coach: CoachState;
}
