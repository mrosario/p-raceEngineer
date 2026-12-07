import { currentLap, lapsDone, requestPit, SOC_MAX } from '../sim/engine';
import { getTrack } from '../sim/track';
import { COMPOUNDS, tempPenalty, tyrePenalty, wearPenalty } from '../sim/tyres';
import type { ErsMode, PaceMode, SimState } from '../sim/types';
import { Tyre, fmtGap, tempColor } from './fmt';

const PACE: { k: PaceMode; label: string; tip: string }[] = [
  { k: 'push', label: 'Push', tip: '−0.25 s/lap, +30% tyre wear, hotter tyres, more fuel, more mistakes' },
  { k: 'race', label: 'Race', tip: 'Baseline race pace' },
  { k: 'manage', label: 'Manage', tip: '+0.4 s/lap, −22% wear, cooler tyres, saves a little fuel' },
  { k: 'conserve', label: 'Lift & coast', tip: '+0.85 s/lap, −35% wear, −10% fuel, harvests extra energy' },
];
const ERS_MODES: { k: ErsMode; label: string; tip: string }[] = [
  { k: 'auto', label: 'Driver', tip: 'Driver manages deployment himself (attack/defend when close, recharge when low)' },
  { k: 'harvest', label: 'Harvest', tip: '+0.35 s/lap, recharges ~0.8 MJ/lap' },
  { k: 'balanced', label: 'Balanced', tip: 'Energy-neutral lap' },
  { k: 'attack', label: 'Attack', tip: '−0.3 s/lap, drains ~0.7 MJ/lap' },
];
const CORNER = ['FL', 'FR', 'RL', 'RR'];

export function CarPanel({ st, idx, onChange }: { st: SimState; idx: number; onChange: () => void }) {
  const tr = getTrack(st.cfg.trackId);
  const c = st.cars[idx];
  const comp = COMPOUNDS[c.tyres.compound];
  const pen = tyrePenalty(c.tyres);
  const lapsLeft = tr.laps - lapsDone(st, c);
  const fuelNeed = (lapsLeft * tr.raceFuel) / tr.laps;
  const fuelDelta = c.fuel - fuelNeed;
  const lap = currentLap(st, c);
  const committed = c.inPit || c.seg >= tr.pitEntrySeg;
  const boxSet = c.pitRequest ? c.sets.find((s) => s.id === c.pitRequest!.setId) : null;
  const wearTerm = c.tyres.wear.map((w) => wearPenalty(w, comp));
  const tempTerm = c.tyres.carcass.map((T) => tempPenalty(T, comp));
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

  return (
    <div className="panel car">
      <div className="panel-head">
        <span>
          {c.driver} — car telemetry {c.status !== 'running' && <b className="warn"> {c.status.toUpperCase()}</b>}
        </span>
        <span className="dim">Lap {lap}/{tr.laps}</span>
      </div>

      <div className="tyre-grid">
        <div className="tyre-meta">
          <Tyre c={c.tyres.compound} size={30} />
          <div>
            <b>{comp.name}</b> ({tr.compoundNames[c.tyres.compound]})<br />
            <span className="dim">age {c.tyres.age} laps · window {comp.lo}–{comp.hi}°C</span>
          </div>
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="tyre-box" style={{ borderColor: tempColor(c.tyres.carcass[i], comp.lo, comp.hi) }}>
            <div className="corner">{CORNER[i]}</div>
            <div className="temp" style={{ color: tempColor(c.tyres.carcass[i], comp.lo, comp.hi) }}>
              {c.tyres.carcass[i].toFixed(0)}°
            </div>
            <div className="dim small">surf {c.tyres.surface[i].toFixed(0)}°</div>
            <div className="wearbar">
              <i style={{ width: `${Math.min(100, c.tyres.wear[i] * 100)}%`, background: c.tyres.wear[i] > 0.85 ? '#e5484d' : c.tyres.wear[i] > 0.6 ? '#f5a524' : '#2ecc71' }} />
            </div>
            <div className="small">{(c.tyres.wear[i] * 100).toFixed(0)}% worn</div>
          </div>
        ))}
        <div className="tyre-pen small">
          Est. tyre cost vs new soft: <b>{pen.total.toFixed(2)} s/lap</b>
          <br />
          compound {comp.offset.toFixed(2)} · wear {avg(wearTerm).toFixed(2)} · temp {avg(tempTerm).toFixed(2)}
          {c.tyres.flatSpot > 0 && <> · flat-spot {c.tyres.flatSpot.toFixed(2)}</>}
          <br />
          limiting axle: <b>{pen.front > pen.rear ? 'front' : 'rear'}</b>
        </div>
      </div>

      <div className="gauges">
        <div>
          <label>Battery (ES)</label>
          <div className="bar">
            <i style={{ width: `${(c.soc / SOC_MAX) * 100}%`, background: c.soc < 0.5 ? '#e5484d' : '#3e8ef7' }} />
          </div>
          <span className="small">
            {c.soc.toFixed(2)} / {SOC_MAX} MJ · running <b>{c.ersActual}</b>
            {c.otActive && <b className="ot"> · OVERTAKE</b>}
            {c.soc <= 0.05 && <b className="warn"> · CLIPPING</b>}
          </span>
        </div>
        <div>
          <label>Fuel</label>
          <div className="bar">
            <i style={{ width: `${(c.fuel / tr.raceFuel) * 100}%`, background: fuelDelta < 0 ? '#e5484d' : '#2ecc71' }} />
          </div>
          <span className="small">
            {c.fuel.toFixed(1)} kg · target {fuelDelta >= 0 ? '+' : ''}
            {fuelDelta.toFixed(2)} kg {fuelDelta < 0 && <b className="warn">SAVE</b>}
          </span>
        </div>
        <div className="gaps small">
          <span>Car ahead (on road): <b>{fmtGap(c.gapAhead, false)}</b>s {c.aheadIdx >= 0 && c.gapAhead < 10 && `(${st.cars[c.aheadIdx].driver})`}</span>
          <span>Car behind: <b>{fmtGap(c.gapBehind, false)}</b>s</span>
          <span>{c.gapAhead < 1.5 ? <b className="warn">Dirty air</b> : c.gapAhead < 3 ? 'Light turbulence' : 'Free air'}</span>
        </div>
      </div>

      <div className="controls">
        <label>Pace</label>
        <div className="btn-row">
          {PACE.map((p) => (
            <button key={p.k} title={p.tip} className={c.paceMode === p.k ? 'on' : ''} onClick={() => { c.paceMode = p.k; onChange(); }}>
              {p.label}
            </button>
          ))}
        </div>
        <label>ERS</label>
        <div className="btn-row">
          {ERS_MODES.map((p) => (
            <button key={p.k} title={p.tip} className={c.ersMode === p.k ? 'on' : ''} onClick={() => { c.ersMode = p.k; if (p.k !== 'auto') c.ersActual = p.k; onChange(); }}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="btn-row">
          <button className={c.defending ? 'on' : ''} title="Cover the inside: −20% chance of being passed, costs ~0.12 s/lap" onClick={() => { c.defending = !c.defending; onChange(); }}>
            Defend {c.defending ? 'ON' : 'off'}
          </button>
        </div>

        <label>Pit stop</label>
        <div className="sets">
          {c.sets.map((s) => (
            <button
              key={s.id}
              disabled={!s.available || c.status !== 'running'}
              className={`set ${c.pitRequest?.setId === s.id ? 'on' : ''}`}
              onClick={() => { requestPit(st, idx, s.id); onChange(); }}
              title={s.available ? `Box for this set (${COMPOUNDS[s.compound].name}${s.usedLaps ? `, ${s.usedLaps} laps used` : ', new'})` : 'Used'}
            >
              <Tyre c={s.compound} size={20} />
              <span className="small">{s.available ? (s.usedLaps ? `used ${s.usedLaps}` : 'new') : 'gone'}</span>
            </button>
          ))}
        </div>
        {c.pitRequest ? (
          <div className="box-call">
            <b>BOX {committed && !c.inPit ? 'NEXT LAP' : c.inPit ? 'IN PROGRESS' : 'THIS LAP'}</b> for {boxSet && COMPOUNDS[boxSet.compound].name}s
            {!c.inPit && (
              <button onClick={() => { requestPit(st, idx, null); onChange(); }}>Cancel — stay out</button>
            )}
          </div>
        ) : (
          <div className="dim small">
            Pick a set to call the driver in. Pit entry is before {tr.segs[tr.pitEntrySeg].name}; call it before then or it carries to next lap.
          </div>
        )}
      </div>
    </div>
  );
}
