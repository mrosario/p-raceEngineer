import { useEffect, useRef, useState } from 'react';
import { classify, neutralise } from '../sim/engine';
import { inject } from '../sim/stewards';
import { getTrack } from '../sim/track';
import type { RaceConfig } from '../sim/types';
import { CarPanel } from './CarPanel';
import { DegChart, GapTrace, LapTimeChart, MiniSectorTable, RaceHistoryChart, StintChart } from './charts';
import { EventLog } from './EventLog';
import { fmtClock } from './fmt';
import { Results } from './Results';
import { STRATEGY_TABS, StrategyBody, StrategyPanel, type StrategyTab } from './Strategy';
import { TimingTower } from './TimingTower';
import { TrackMap } from './TrackMap';
import { useSim } from './useSim';

const SPEEDS = [1, 2, 4, 8, 16, 32, 64];
type ChartTab = 'laps' | 'deg' | 'history' | 'gap' | 'minis' | 'stints';
const CHART_TABS: [ChartTab, string][] = [
  ['laps', 'Lap times'],
  ['deg', 'Deg analysis'],
  ['history', 'Race history'],
  ['gap', 'Gap trace'],
  ['minis', 'Mini-sectors'],
  ['stints', 'Tyre stints'],
];
/** at this window width, analysis and strategy get a panel each */
const SPLIT_WIDTH = 1760;

function useWindowWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

/** A small dropdown menu that closes when you click elsewhere. */
function Menu({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details className="menu" ref={ref}>
      <summary>{label}</summary>
      <div className="menu-body">{children}</div>
    </details>
  );
}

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
  const [stratTab, setStratTab] = useState<StrategyTab>('window');
  /** in the single combined panel: which group is showing */
  const [group, setGroup] = useState<'analysis' | 'strategy'>('analysis');
  const [showResults, setShowResults] = useState(true);
  const [mapBig, setMapBig] = useState(false);
  const focus = [...st.humans, ...(rv !== null ? [rv] : [])];
  const split = useWindowWidth() >= SPLIT_WIDTH;
  const ap = sim.autoPause;
  const apCount = Object.values(ap).filter(Boolean).length;

  const select = (idx: number) => {
    if (st.humans.includes(idx)) setMe(idx);
    else setRival(idx);
  };

  const chartBody = (
    <div className="chart-body">
      {chart === 'laps' && <LapTimeChart st={st} cars={focus} />}
      {chart === 'deg' && <DegChart st={st} cars={focus} />}
      {chart === 'history' && <RaceHistoryChart st={st} focus={focus} />}
      {chart === 'gap' && <GapTrace st={st} me={me} rival={rv} />}
      {chart === 'minis' && <MiniSectorTable st={st} me={me} rival={rv} />}
      {chart === 'stints' && <StintChart st={st} />}
    </div>
  );
  const rivalNote = (
    <span className="rival-note">
      vs <b>{rv !== null ? st.cars[rv].driver : '—'}</b> <span className="dim">· click a car in the tower to compare</span>
    </span>
  );

  return (
    <div className="race">
      <header className="topbar">
        <div className="brand">PIT WALL</div>
        <div className="race-state">
          <div className="lapcount">
            <span className="dim">LAP</span> <b>{Math.min(tr.laps, st.leaderLap)}</b>
            <span className="dim">/{tr.laps}</span>
          </div>
          <div className={`flag flag-${st.flag}`}>{st.finished ? 'FINISHED' : st.chequered ? 'CHEQUERED' : st.flag === 'green' ? 'GREEN' : st.flag === 'sc' ? 'SAFETY CAR' : 'VSC'}</div>
          <div className="clock">{fmtClock(st.t)}</div>
        </div>
        <div className="speed">
          <button className="play" onClick={() => (sim.paused ? sim.play() : sim.setPaused(true))} disabled={st.finished} title={sim.paused ? 'Play' : 'Pause'}>
            {sim.paused ? '▶' : '❚❚'}
          </button>
          <div className="speed-group">
            {SPEEDS.map((s) => (
              <button key={s} className={sim.speed === s ? 'on' : ''} onClick={() => sim.setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
        <div className="tools">
          <Menu label={`Auto-pause${apCount ? ` · ${apCount}` : ''}`}>
            <label>
              <input type="checkbox" checked={ap.flags} onChange={(e) => sim.setAutoPause({ ...ap, flags: e.target.checked })} /> Safety Car / VSC
            </label>
            <label>
              <input type="checkbox" checked={ap.trouble} onChange={(e) => sim.setAutoPause({ ...ap, trouble: e.target.checked })} /> My penalties & damage
            </label>
            <label>
              <input type="checkbox" checked={ap.rivalStops} onChange={(e) => sim.setAutoPause({ ...ap, rivalStops: e.target.checked })} /> Rival stops (±2 places)
            </label>
            <label>
              <input type="checkbox" checked={ap.decision} onChange={(e) => sim.setAutoPause({ ...ap, decision: e.target.checked })} /> Every lap before pit entry
            </label>
          </Menu>
          <Menu label="Race control">
            <div className="menu-label">Neutralise</div>
            <button onClick={() => neutralise(st, 'sc', 2)} disabled={st.chequered}>
              Deploy Safety Car
            </button>
            <button onClick={() => neutralise(st, 'vsc', 2)} disabled={st.chequered}>
              Deploy VSC
            </button>
            <div className="menu-label">Give my car…</div>
            {(
              [
                ['pen5', '5 s penalty'],
                ['pen10', '10 s penalty'],
                ['dt', 'Drive-through'],
                ['wing', 'Front wing damage'],
                ['floor', 'Floor damage'],
                ['mech', 'Gearbox problem'],
                ['puncture', 'Puncture'],
              ] as [Parameters<typeof inject>[2], string][]
            ).map(([k, l]) => (
              <button
                key={k}
                disabled={st.chequered}
                onClick={() => {
                  inject(st, me, k);
                  sim.render();
                }}
              >
                {l}
              </button>
            ))}
          </Menu>
          <button onClick={onExit}>New race</button>
        </div>
      </header>
      {sim.pauseReason && (
        <div className="pause-banner" onClick={() => sim.play()}>
          <span className="pause-icon">❚❚</span> {sim.pauseReason} <span className="dim">— click or press ▶ to continue</span>
        </div>
      )}
      <div className="layout">
        <aside className="col-left">
          <TimingTower st={st} me={me} rival={rv} onSelect={select} />
        </aside>
        <main className="col-mid">
          <div className={`mid-top ${mapBig ? 'big' : ''}`}>
            <TrackMap st={st} me={me} rival={rv} big={mapBig} onToggleBig={() => setMapBig(!mapBig)} />
            {!mapBig && <EventLog st={st} />}
          </div>
          {split ? (
            <div className="workspace split">
              <div className="panel charts">
                <div className="panel-head">
                  <span className="panel-title">Analysis</span>
                  <div className="tabs">
                    {CHART_TABS.map(([k, l]) => (
                      <button key={k} className={chart === k ? 'on' : ''} onClick={() => setChart(k)}>
                        {l}
                      </button>
                    ))}
                  </div>
                  {rivalNote}
                </div>
                {chartBody}
              </div>
              <StrategyPanel st={st} me={me} rival={rv} setPaused={sim.setPaused} />
            </div>
          ) : (
            <div className="panel workspace">
              <div className="panel-head">
                <div className="group-toggle">
                  <button className={group === 'analysis' ? 'on' : ''} onClick={() => setGroup('analysis')}>
                    Analysis
                  </button>
                  <button className={group === 'strategy' ? 'on' : ''} onClick={() => setGroup('strategy')}>
                    Strategy
                  </button>
                </div>
                <div className="tabs">
                  {group === 'analysis'
                    ? CHART_TABS.map(([k, l]) => (
                        <button key={k} className={chart === k ? 'on' : ''} onClick={() => setChart(k)}>
                          {l}
                        </button>
                      ))
                    : STRATEGY_TABS.map(([k, l]) => (
                        <button key={k} className={stratTab === k ? 'on' : ''} onClick={() => setStratTab(k)}>
                          {l}
                        </button>
                      ))}
                </div>
                {rivalNote}
              </div>
              {group === 'analysis' ? chartBody : <StrategyBody st={st} me={me} rival={rv} setPaused={sim.setPaused} tab={stratTab} />}
            </div>
          )}
        </main>
        <aside className="col-right">
          {st.humans.length > 1 && (
            <div className="tabs car-switch">
              {st.humans.map((h) => (
                <button key={h} className={me === h ? 'on' : ''} onClick={() => setMe(h)}>
                  {st.cars[h].driver}
                </button>
              ))}
            </div>
          )}
          <CarPanel st={st} idx={me} onChange={sim.render} />
        </aside>
      </div>
      {st.finished && showResults && <Results st={st} onClose={() => setShowResults(false)} onNew={onExit} />}
    </div>
  );
}
