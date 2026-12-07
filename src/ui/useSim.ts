import { useEffect, useReducer, useRef, useState } from 'react';
import { advanceTo, createRace } from '../sim/engine';
import { getTrack } from '../sim/track';
import type { RaceConfig, RaceEvent, SimState } from '../sim/types';

export interface AutoPause {
  flags: boolean;
  rivalStops: boolean;
  decision: boolean;
  trouble: boolean;
}

export function useSim(cfg: RaceConfig) {
  const stRef = useRef<SimState | null>(null);
  if (!stRef.current) stRef.current = createRace(cfg);
  const st = stRef.current;
  const [, render] = useReducer((x: number) => x + 1, 0);
  const [paused, setPaused] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [pauseReason, setPauseReason] = useState<string | null>('Ready — press play for lights out');
  const [autoPause, setAutoPause] = useState<AutoPause>({ flags: true, rivalStops: false, decision: false, trouble: true });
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
          let reason: string | null = null;
          for (; evIdx < st.events.length; evIdx++) reason = reason ?? shouldPause(st.events[evIdx]);
          const me = st.cars[engineered.current];
          if (apRef.current.decision && me.seg !== prevSeg && me.seg === tr.pitEntrySeg - 2 && me.status === 'running' && !me.inPit) {
            reason = reason ?? `Lap ${Math.floor(me.progress / tr.nSeg) + 1}: decision point — box this lap?`;
          }
          prevSeg = me.seg;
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
  }, [st]);

  const play = () => {
    setPauseReason(null);
    setPaused(false);
  };

  /** Jump the sim forward without rendering in between (stops early for auto-pause flags). */
  const jump = (seconds: number) => {
    advanceTo(st, st.t + seconds);
    render();
  };

  return { st, paused, setPaused, play, speed, setSpeed, pauseReason, autoPause, setAutoPause, engineered, render, jump };
}
