import { useState } from 'react';
import { classify, neutralise } from '../sim/engine';
import { inject } from '../sim/stewards';
import { getTrack } from '../sim/track';
import type { RaceConfig } from '../sim/types';
import { CarPanel } from './CarPanel';
import { DegChart, GapTrace, LapTimeChart, MiniSectorTable, RaceHistoryChart, StintChart } from './charts';
import { EventLog } from './EventLog';
import { fmtClock } from './fmt';
import { Results } from './Results';
import { StrategyPanel } from './Strategy';
import { TimingTower } from './TimingTower';
import { TrackMap } from './TrackMap';
import { useSim } from './useSim';

const SPEEDS = [1, 2, 4, 8, 16, 32, 64];
type ChartTab = 'laps' | 'deg' | 'history' | 'gap' | 'minis' | 'stints';

export function RaceScreen({ cfg, onExit }: { cfg: RaceConfig; onExit: () => void }) {
  const sim = useSim(cfg);
  const { st } = sim;
  const tr = getTrack(st.cfg.trackId);
  const [me, setMe] = useState(st.humans[0]);
  sim.engineered.current = me;
  const order = classify(st);
  const myPos = order.indexOf(me);
  const [rival, setRival] = useState<number | null>(null);
  const rv = rival ?? order[myPos === 0 ? 1 : myPos - 1] ?? null;
  const [chart, setChart] = useState<ChartTab>('laps');
  const [showResults, setShowResults] = useState(true);
  const focus = [...st.humans, ...(rv !== null ? [rv] : [])];

  const select = (idx: number) => {
    if (st.humans.includes(idx)) setMe(idx);
    else setRival(idx);
  };

  return (
    <div className="race">
      <header className="topbar">
        <div className="brand">PIT WALL</div>
        <div className="lapcount">
          LAP <b>{Math.min(tr.laps, st.leaderLap)}</b>/{tr.laps}
        </div>
        <div className={`flag flag-${st.flag}`}>{st.finished ? 'FINISHED' : st.chequered ? 'CHEQUERED' : st.flag === 'green' ? 'GREEN' : st.flag === 'sc' ? 'SAFETY CAR' : 'VSC'}</div>
        <div className="clock">{fmtClock(st.t)}</div>
        <div className="speed">
          <button className="play" onClick={() => (sim.paused ? sim.play() : sim.setPaused(true))} disabled={st.finished}>
            {sim.paused ? '▶' : '❚❚'}
          </button>
          {SPEEDS.map((s) => (
            <button key={s} className={sim.speed === s ? 'on' : ''} onClick={() => sim.setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <div className="autopause small">
          Auto-pause:
          <label>
            <input type="checkbox" checked={sim.autoPause.flags} onChange={(e) => sim.setAutoPause({ ...sim.autoPause, flags: e.target.checked })} /> SC/VSC
          </label>
          <label>
            <input type="checkbox" checked={sim.autoPause.rivalStops} onChange={(e) => sim.setAutoPause({ ...sim.autoPause, rivalStops: e.target.checked })} /> rival stops
          </label>
          <label>
            <input type="checkbox" checked={sim.autoPause.decision} onChange={(e) => sim.setAutoPause({ ...sim.autoPause, decision: e.target.checked })} /> every lap before pit entry
          </label>
          <label>
            <input type="checkbox" checked={sim.autoPause.trouble} onChange={(e) => sim.setAutoPause({ ...sim.autoPause, trouble: e.target.checked })} /> my penalties & damage
          </label>
        </div>
        <div className="tools small">
          <button title="Race control: deploy a Safety Car now (scenario testing)" onClick={() => neutralise(st, 'sc', 2)} disabled={st.chequered}>
            Trigger SC
          </button>
          <button title="Race control: deploy a Virtual Safety Car now" onClick={() => neutralise(st, 'vsc', 2)} disabled={st.chequered}>
            Trigger VSC
          </button>
          <span className="inject" title="Scenario testing: give your car a problem">
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) inject(st, me, e.target.value as Parameters<typeof inject>[2]);
                sim.render();
              }}
              disabled={st.chequered}
            >
              <option value="">Inject…</option>
              <option value="pen5">5 s penalty</option>
              <option value="pen10">10 s penalty</option>
              <option value="dt">Drive-through</option>
              <option value="wing">Front wing damage</option>
              <option value="floor">Floor damage</option>
              <option value="mech">Gearbox problem</option>
              <option value="puncture">Puncture</option>
            </select>
          </span>
          <button onClick={onExit}>New race</button>
        </div>
      </header>
      {sim.pauseReason && (
        <div className="pause-banner" onClick={() => sim.play()}>
          ⏸ {sim.pauseReason} <span className="dim">— click to continue</span>
        </div>
      )}
      <div className="layout">
        <div className="col-left">
          <TimingTower st={st} me={me} rival={rv} onSelect={select} />
        </div>
        <div className="col-mid">
          <TrackMap st={st} me={me} rival={rv} />
          <div className="panel charts">
            <div className="panel-head">
              <div className="seg-toggle">
                {(
                  [
                    ['laps', 'Lap times'],
                    ['deg', 'Deg analysis'],
                    ['history', 'Race history'],
                    ['gap', 'Gap trace vs rival'],
                    ['minis', 'Mini-sectors'],
                    ['stints', 'Tyre stints'],
                  ] as [ChartTab, string][]
                ).map(([k, l]) => (
                  <button key={k} className={chart === k ? 'on' : ''} onClick={() => setChart(k)}>
                    {l}
                  </button>
                ))}
              </div>
              <span className="dim small">rival: {rv !== null ? st.cars[rv].driver : '—'} (click the tower)</span>
            </div>
            {chart === 'laps' && <LapTimeChart st={st} cars={focus} />}
            {chart === 'deg' && <DegChart st={st} cars={focus} />}
            {chart === 'history' && <RaceHistoryChart st={st} focus={focus} />}
            {chart === 'gap' && <GapTrace st={st} me={me} rival={rv} />}
            {chart === 'minis' && <MiniSectorTable st={st} me={me} rival={rv} />}
            {chart === 'stints' && <StintChart st={st} />}
          </div>
        </div>
        <div className="col-right">
          {st.humans.length > 1 && (
            <div className="seg-toggle car-switch">
              {st.humans.map((h) => (
                <button key={h} className={me === h ? 'on' : ''} onClick={() => setMe(h)}>
                  {st.cars[h].driver}
                </button>
              ))}
            </div>
          )}
          <CarPanel st={st} idx={me} onChange={sim.render} />
          <StrategyPanel st={st} me={me} rival={rv} setPaused={sim.setPaused} />
          <EventLog st={st} />
        </div>
      </div>
      {st.finished && showResults && <Results st={st} onClose={() => setShowResults(false)} onNew={onExit} />}
    </div>
  );
}
