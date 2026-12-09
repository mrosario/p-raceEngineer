import { useEffect, useReducer, useRef, useState } from 'react';
import { advanceTo, createRace } from '../sim/engine';
import { getTrack } from '../sim/track';
import type { CoachKind, CoachMoment, RaceConfig, RaceEvent, SimState } from '../sim/types';

export interface AutoPause {
  flags: boolean;
  rivalStops: boolean;
  decision: boolean;
  trouble: boolean;
}

/** The race as it stood when the leader started lap `lap`. Never mutated: restore a copy. */
export interface Snapshot {
  lap: number;
  state: SimState;
}

/** One timeline of the race. Rewinding starts a new branch and keeps the old one. */
export interface Branch {
  id: number;
  name: string;
  /** branch this one was rewound from, and the lap it split at */
  parent: number | null;
  fromLap: number;
  note: string;
  snaps: Snapshot[];
  st: SimState;
}

const MAX_BRANCHES = 8;

export const COACH_KINDS: [CoachKind, string][] = [
  ['pit', 'Pit calls'],
  ['pace', 'Pace & fuel'],
  ['defend', 'Defending'],
  ['ers', 'Battery (ERS)'],
  ['trouble', 'Penalties & damage'],
];
const branchName = (i: number) => String.fromCharCode(65 + i);

export function useSim(cfg: RaceConfig) {
  const branchesRef = useRef<Branch[] | null>(null);
  if (!branchesRef.current) {
    const st0 = createRace(cfg);
    branchesRef.current = [{ id: 0, name: 'A', parent: null, fromLap: 1, note: '', snaps: [{ lap: st0.leaderLap, state: structuredClone(st0) }], st: st0 }];
  }
  const branches = branchesRef.current;
  const [cur, setCur] = useState(0);
  const branch = branches[cur];
  const st = branch.st;
  const [, render] = useReducer((x: number) => x + 1, 0);
  const [paused, setPaused] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [pauseReason, setPauseReason] = useState<string | null>('Ready — press play for lights out');
  const [autoPause, setAutoPause] = useState<AutoPause>({ flags: true, rivalStops: false, decision: false, trouble: true });
  /** learning mode: cards waiting to be read, which kinds pause the race, and how often you matched the strategist */
  const [cards, setCards] = useState<CoachMoment[]>([]);
  const [coachKinds, setCoachKinds] = useState<Record<CoachKind, boolean>>({ pit: true, pace: true, defend: true, ers: true, trouble: true });
  const [score, setScore] = useState({ matched: 0, total: 0 });
  const kindsRef = useRef(coachKinds);
  kindsRef.current = coachKinds;
  const pausedRef = useRef(paused);
  const speedRef = useRef(speed);
  const apRef = useRef(autoPause);
  const engineered = useRef(st.humans[0]);
  pausedRef.current = paused;
  speedRef.current = speed;
  apRef.current = autoPause;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastRender = 0;
    let evIdx = st.events.length;
    let coachIdx = st.coach.moments.length;
    const tr = getTrack(st.cfg.trackId);
    let prevSeg = st.cars[engineered.current].seg;

    const shouldPause = (e: RaceEvent): string | null => {
      const ap = apRef.current;
      if (ap.flags && e.kind === 'flag' && /DEPLOYED/.test(e.text)) return e.text;
      if (ap.trouble && e.car !== undefined && st.humans.includes(e.car)) {
        if (e.kind === 'steward' && /PENALTY|BLACK FLAG/.test(e.text)) return e.text;
        if (e.kind === 'radio' && /damage|PUNCTURE|problem/i.test(e.text)) return e.text;
      }
      if (ap.rivalStops && e.kind === 'pit' && e.car !== undefined && !st.humans.includes(e.car)) {
        const me = st.cars[engineered.current];
        const o = st.cars[e.car];
        const myPos = me.laps.at(-1)?.pos ?? me.gridPos;
        const oPos = o.laps.at(-1)?.pos ?? o.gridPos;
        if (Math.abs(myPos - oPos) <= 2) return `Rival stop: ${e.text}`;
      }
      return null;
    };

    const loop = (now: number) => {
      // follow wall-clock time even if the browser throttles frames (background tabs, embedded panes)
      const dt = Math.min(1, (now - last) / 1000);
      last = now;
      if (!pausedRef.current && !st.finished) {
        const target = st.t + dt * speedRef.current;
        // small steps so auto-pause lands close to the event
        const step = 0.5;
        while (st.t < target && !st.finished) {
          advanceTo(st, Math.min(target, st.t + step));
          // keep a copy of the race at the start of every lap, for rewinding
          if (st.leaderLap > branch.snaps[branch.snaps.length - 1].lap) branch.snaps.push({ lap: st.leaderLap, state: structuredClone(st) });
          let reason: string | null = null;
          for (; evIdx < st.events.length; evIdx++) reason = reason ?? shouldPause(st.events[evIdx]);
          const me = st.cars[engineered.current];
          if (apRef.current.decision && me.seg !== prevSeg && me.seg === tr.pitEntrySeg - 2 && me.status === 'running' && !me.inPit) {
            reason = reason ?? `Lap ${Math.floor(me.progress / tr.nSeg) + 1}: decision point — box this lap?`;
          }
          prevSeg = me.seg;
          // learning mode: a new coach card pauses the race (unless that kind is switched off)
          const fresh: CoachMoment[] = [];
          for (; coachIdx < st.coach.moments.length; coachIdx++) {
            const m = st.coach.moments[coachIdx];
            if (kindsRef.current[m.kind]) fresh.push(m);
          }
          if (fresh.length) {
            setCards((q) => [...q, ...fresh]);
            reason = reason ?? `Coach: ${fresh[0].title}`;
          }
          if (reason) {
            pausedRef.current = true;
            setPaused(true);
            setPauseReason(reason);
            break;
          }
        }
        if (st.finished) {
          setPaused(true);
          setPauseReason('Race finished');
        }
      } else {
        evIdx = st.events.length;
        coachIdx = st.coach.moments.length;
        prevSeg = st.cars[engineered.current].seg;
      }
      if (now - lastRender > 70) {
        lastRender = now;
        render();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [st, branch]);

  const play = () => {
    setPauseReason(null);
    setCards([]);
    setPaused(false);
  };

  /** Close the top coach card; resume the race once none are left (unless asked to stay paused). */
  const nextCard = (resume: boolean) => {
    const rest = cards.slice(1);
    setCards(rest);
    if (!rest.length && resume) {
      setPauseReason(null);
      setPaused(false);
    }
  };
  const recordAnswer = (matched: boolean) => setScore((s) => ({ matched: s.matched + Number(matched), total: s.total + 1 }));

  /** Jump the sim forward without rendering in between (stops early for auto-pause flags). */
  const jump = (seconds: number) => {
    advanceTo(st, st.t + seconds);
    render();
  };

  /**
   * Go back to the start of lap `lap`. The race so far is kept as its own branch; play continues on a new
   * branch from that point. Same calls on the new branch give the same race (the random state is restored too).
   */
  const rewind = (lap: number) => {
    const snap = [...branch.snaps].reverse().find((s) => s.lap <= lap) ?? branch.snaps[0];
    if (branches.length >= MAX_BRANCHES) return;
    const nb: Branch = {
      id: branches.length,
      name: branchName(branches.length),
      parent: branch.id,
      fromLap: snap.lap,
      note: '',
      snaps: branch.snaps.filter((s) => s.lap <= snap.lap),
      st: structuredClone(snap.state),
    };
    branches.push(nb);
    setCur(nb.id);
    setCards([]);
    setPaused(true);
    setPauseReason(`Rewound to the start of lap ${snap.lap} — now on branch ${nb.name}. Branch ${branch.name} is kept for comparison.`);
  };

  /** Continue a different branch from where it was left. */
  const switchBranch = (id: number) => {
    if (id === cur) return;
    setCur(id);
    setCards([]);
    setPaused(true);
    const b = branches[id];
    setPauseReason(`Switched to branch ${b.name}${b.st.finished ? ' (finished)' : ` — lap ${b.st.leaderLap}`}`);
  };

  const setNote = (id: number, note: string) => {
    branches[id].note = note;
    render();
  };

  return {
    st,
    paused,
    setPaused,
    play,
    speed,
    setSpeed,
    pauseReason,
    autoPause,
    setAutoPause,
    engineered,
    render,
    jump,
    branches,
    branch,
    rewind,
    switchBranch,
    setNote,
    canBranch: branches.length < MAX_BRANCHES,
    cards,
    nextCard,
    coachKinds,
    setCoachKinds,
    score,
    recordAnswer,
  };
}
