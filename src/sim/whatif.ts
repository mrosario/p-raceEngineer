import { classify, currentLap, runToEnd } from './engine';
import { obscureRivals } from './estimate';
import { getTrack } from './track';
import type { Compound, SimState } from './types';

export interface WhatIfOption {
  label: string;
  /** null = let the AI strategist decide for this car */
  stops: { lap: number; compound: Compound }[] | null;
}

export interface WhatIfRequest {
  state: SimState;
  car: number;
  options: WhatIfOption[];
  runs: number;
  incidents: boolean;
  /** use the true hidden state of rivals instead of our estimate (debrief / cheat) */
  trueState?: boolean;
}

export interface WhatIfResult {
  label: string;
  /** finishing positions of runs where the car was classified (DNFs counted separately) */
  positions: number[];
  meanPos: number;
  /** mean gap to the winner at the flag (s), lead-lap finishes only */
  meanTime: number;
  dnf: number;
}

/**
 * Monte Carlo: replay the rest of the race many times for each option, with the same random seeds
 * across options (common random numbers) so differences come from the strategy, not the dice.
 */
export function runWhatIf(req: WhatIfRequest, onProgress?: (done: number, total: number) => void): WhatIfResult[] {
  const tr = getTrack(req.state.cfg.trackId);
  const total = req.options.length * req.runs;
  let done = 0;
  const results: WhatIfResult[] = req.options.map((opt) => {
    const positions: number[] = [];
    const times: number[] = [];
    let dnf = 0;
    for (let r = 0; r < req.runs; r++) {
      const s: SimState = structuredClone(req.state);
      s.headless = true;
      s.events = [];
      s.rng.s = (req.state.rng.s ^ Math.imul(r + 1, 0x9e3779b1)) | 0;
      s.incSeed = (req.state.incSeed ^ Math.imul(r + 7, 0x85ebca6b)) | 0;
      s.cfg = { ...s.cfg, incidentRate: req.incidents ? s.cfg.incidentRate : 0, racingIncidents: req.incidents ? s.cfg.racingIncidents : 0, playerAutopilot: true };
      if (!req.incidents) {
        for (const c of s.cars) if (c.failKind) { c.failAt = null; c.failKind = null; }
      }
      // rivals' tyre wear is drawn from our estimate (same draw for every option in run r)
      if (!req.trueState) obscureRivals(s, { s: (0x51ed27 ^ Math.imul(r + 3, 0x27d4eb2f)) | 0 });
      const car = s.cars[req.car];
      if (opt.stops) {
        car.script = { stops: opt.stops };
        car.pitRequest = null;
        const lap = currentLap(s, car);
        const now = opt.stops.find((x) => x.lap === lap);
        if (now && car.seg >= tr.pitEntrySeg - 1 && car.seg < tr.pitEntrySeg && !car.inPit) {
          const set = car.sets.filter((x) => x.available && x.compound === now.compound).sort((a, b) => a.usedLaps - b.usedLaps)[0];
          if (set) car.pitRequest = { setId: set.id };
        }
      } else {
        car.script = null;
      }
      runToEnd(s);
      if (car.status === 'dnf') {
        dnf++;
      } else {
        positions.push(classify(s).indexOf(req.car) + 1);
        const win = s.cars[s.finishOrder[0]];
        if (car.finishTime !== null && win?.finishTime != null && car.laps.length === tr.laps) times.push(car.finishTime - win.finishTime);
      }
      done++;
      onProgress?.(done, total);
    }
    return {
      label: opt.label,
      positions,
      meanPos: positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : NaN,
      meanTime: times.length ? times.reduce((a, b) => a + b, 0) / times.length : NaN,
      dnf,
    };
  });
  return results;
}
