import { useState } from 'react';
import { DRIVERS, TEAMS } from '../sim/data/grid2026';
import { getTrack } from '../sim/track';
import { COMPOUNDS } from '../sim/tyres';
import type { Compound, RaceConfig } from '../sim/types';
import { Tyre } from './fmt';

export function Setup({ onStart, initial }: { onStart: (c: RaceConfig) => void; initial?: RaceConfig }) {
  const [driver, setDriver] = useState(initial?.playerDriver ?? 'LEC');
  const [seed, setSeed] = useState(initial?.seed ?? Math.floor(Math.random() * 100000));
  const [temp, setTemp] = useState(initial?.trackTemp ?? 36);
  const [inc, setInc] = useState(initial?.incidentRate ?? 1);
  const [start, setStart] = useState<Compound | 'auto'>(initial?.playerStart ?? 'auto');
  const [mate, setMate] = useState(initial?.controlTeammate ?? false);
  const [auto, setAuto] = useState(initial?.playerAutopilot ?? false);
  const [learning, setLearning] = useState(initial?.learning ?? false);
  const [scenario, setScenario] = useState<'random' | 'real'>(initial?.scenario ?? 'real');
  const [realGrid, setRealGrid] = useState(initial?.realGrid ?? true);
  const [racing, setRacing] = useState(initial?.racingIncidents ?? 1);
  const tr = getTrack('aus');
  return (
    <div className="setup">
      <h1>
        Pit Wall <span className="dim">— 2026 race engineer simulator</span>
      </h1>
      <p className="lead">
        You're on the pit wall for one car. Read the gaps, tyres, battery and traffic; decide when to box and what to fit; tell the driver how hard to push.
        Rivals run their own strategies and react to yours.
      </p>
      <div className="setup-grid">
        <section>
          <h3>Event</h3>
          <div className="card">
            <b>{tr.name}</b>
            <div className="dim">
              {tr.laps} laps · {(tr.length / 1000).toFixed(3)} km · compounds {(['H', 'M', 'S'] as Compound[]).map((c) => `${tr.compoundNames[c]} ${COMPOUNDS[c].name}`).join(' / ')}
            </div>
            <ul className="small">
              {tr.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
          <h3>Scenario</h3>
          <div className="field">
            <span className="seg-toggle">
              <button className={scenario === 'real' ? 'on' : ''} onClick={() => setScenario('real')}>
                Replay the real 2026 race
              </button>
              <button className={scenario === 'random' ? 'on' : ''} onClick={() => setScenario('random')}>
                Random race
              </button>
            </span>
            <span className="small dim">
              {scenario === 'real'
                ? 'Real qualifying grid, the real VSCs (laps 12, 18, 34), retirements and DNSs. Make different calls than the real pit walls did.'
                : 'Random Safety Cars, VSCs and failures from the incident setting below.'}
            </span>
          </div>
          {scenario === 'random' && (
            <label className="field">
              <span>
                <input type="checkbox" checked={realGrid} onChange={(e) => setRealGrid(e.target.checked)} /> Real 2026 qualifying grid (otherwise simulated)
              </span>
            </label>
          )}
          <h3>Conditions</h3>
          <label className="field">
            Track temperature <b>{temp}°C</b>
            <input type="range" min={18} max={50} value={temp} onChange={(e) => setTemp(Number(e.target.value))} />
            <span className="small dim">Cool = hards struggle to warm up, long out-laps. Hot = softs overheat, more deg.</span>
          </label>
          <label className="field" style={{ display: scenario === 'real' ? 'none' : undefined }}>
            Incidents (Safety Cars, DNFs){' '}
            <select value={inc} onChange={(e) => setInc(Number(e.target.value))}>
              <option value={0}>Off — clean strategy study</option>
              <option value={1}>Realistic</option>
              <option value={2}>Chaotic</option>
            </select>
          </label>
          <label className="field">
            Contact, damage & penalties{' '}
            <select value={racing} onChange={(e) => setRacing(Number(e.target.value))}>
              <option value={0}>Off</option>
              <option value={1}>Realistic</option>
              <option value={2}>Lots</option>
            </select>
            <span className="small dim">
              Collisions (front wing / floor damage, punctures), track limits, unsafe releases and non-fatal car problems you have to nurse.
              {scenario === 'real' && ' In the real-race replay rival cars still finish as they really did; only your car can break down.'}
            </span>
          </label>
          <label className="field">
            Random seed <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
            <span className="small dim">Same seed + same calls = same race. Change one decision and see what happens.</span>
          </label>
        </section>
        <section>
          <h3>Your driver</h3>
          <div className="driver-grid">
            {TEAMS.map((t) => (
              <div key={t.id} className="team-col">
                <div className="team-name" style={{ borderColor: t.color }}>
                  {t.name} <span className="dim small">{t.powerUnit}</span>
                </div>
                {DRIVERS.filter((d) => d.team === t.id).map((d) => (
                  <button key={d.id} className={`drv-btn ${driver === d.id ? 'on' : ''}`} style={{ borderColor: driver === d.id ? t.color : undefined }} onClick={() => setDriver(d.id)}>
                    <b>{d.id}</b> {d.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <h3>Options</h3>
          <div className="field">
            Start tyre{' '}
            <span className="seg-toggle">
              <button className={start === 'auto' ? 'on' : ''} onClick={() => setStart('auto')}>
                Team choice
              </button>
              {(['S', 'M', 'H'] as Compound[]).map((c) => (
                <button key={c} className={start === c ? 'on' : ''} onClick={() => setStart(c)}>
                  <Tyre c={c} size={16} />
                </button>
              ))}
            </span>
          </div>
          <label className="field">
            <input type="checkbox" checked={mate} onChange={(e) => setMate(e.target.checked)} /> Also run my teammate's strategy
          </label>
          <label className="field">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Autopilot (AI strategist makes my calls — watch & learn)
          </label>
          <label className="field">
            <input type="checkbox" checked={learning} onChange={(e) => setLearning(e.target.checked)} /> Learning mode (pause at key calls and explain them)
          </label>
          {learning && (
            <p className="hint learning-hint">
              {auto
                ? 'The race pauses when the strategist makes a call for your car (pit stops, pace, defending, the battery, problems) and explains what it saw and why it chose that.'
                : 'The race pauses at key moments and asks what you would do. Then it shows what the strategist would pick and why, and you choose which call to go with.'}{' '}
              About 8–12 stops per race; you can turn any type off during the race.
            </p>
          )}
          <button
            className="primary big"
            onClick={() =>
              onStart({ trackId: 'aus', playerDriver: driver, seed, trackTemp: temp, incidentRate: inc, playerAutopilot: auto, controlTeammate: mate, playerStart: start === 'auto' ? undefined : start, scenario, realGrid: scenario === 'real' || realGrid, racingIncidents: racing, learning })
            }
          >
            Go to the pit wall →
          </button>
        </section>
      </div>
    </div>
  );
}
