import { classify, currentLap, lapsDone, raceGap, requestPit, SOC_MAX } from '../sim/engine';
import { MECH_MODE, pendingDT, pendingTime, WING_CHANGE } from '../sim/stewards';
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
  const penT = pendingTime(c);
  const dt = pendingDT(c);
  const dmg = c.damage;
  const order = classify(st);
  const behindIdx = order[order.indexOf(idx) + 1];
  const behind = behindIdx !== undefined ? st.cars[behindIdx] : null;
  const gapBehindRace = behind && behind.status === 'running' ? raceGap(st, c, behind) : null;
  const mech = dmg.mech;
  const lapsToGo = tr.laps - lap + 1;
  const pFinish = mech ? (1 - mech.hazard * MECH_MODE[c.paceMode]) ** lapsToGo : 1;
  const hasIssues = penT > 0 || !!dt || dmg.wing > 0 || dmg.floor > 0 || !!mech || c.trackLimits > 0 || c.penalties.length > 0;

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

      {hasIssues && (
        <div className="issues small">
          {(penT > 0 || dt) && (
            <div>
              <b className="warn">PENALTY</b>{' '}
              {penT > 0 && (
                <>
                  <b>{penT} s</b> to serve — the car sits stationary for it at the next stop. No more stops? It's added at the flag:{' '}
                  {gapBehindRace && gapBehindRace.laps === 0 ? (
                    <>
                      gap to {behind!.driver} behind is <b className={gapBehindRace.gap > penT ? 'gain' : 'loss'}>{gapBehindRace.gap.toFixed(1)} s</b>
                      {gapBehindRace.gap > penT ? ' (enough)' : ` (need ${(penT - gapBehindRace.gap + 0.1).toFixed(1)} s more)`}.
                    </>
                  ) : (
                    'nobody close behind.'
                  )}
                </>
              )}
              {dt && (
                <div>
                  <b>Drive-through</b> ({dt.reason}) — serve by the end of lap <b>{dt.deadlineLap}</b> or it's a black flag. Costs ≈{(tr.laneDelta + 0.5).toFixed(0)} s, can't be
                  served under SC/VSC or combined with a stop.
                </div>
              )}
            </div>
          )}
          {c.trackLimits > 0 && (
            <div className="row-between">
              <span>
                Track limits{' '}
                <span className="tl-dots">
                  {[1, 2, 3, 4].map((k) => (
                    <i key={k} className={k <= c.trackLimits ? (k >= 3 ? 'flag' : 'on') : ''} />
                  ))}
                </span>{' '}
                {c.trackLimits}
                {c.trackLimits >= 3 ? ' — black-and-white flag shown' : ''}
              </span>
              <span className="dim">4th = 5 s, then +5 s every 3. Pushing and hot/worn tyres make it likelier.</span>
            </div>
          )}
          {(dmg.wing > 0 || dmg.floor > 0) && (
            <div>
              <b className="warn">DAMAGE</b>
              {dmg.wing > 0 && <> front wing ≈<b>{dmg.wing.toFixed(2)} s/lap</b> (+front tyre wear; change it at a stop: +{WING_CHANGE.lo}–{WING_CHANGE.hi} s)</>}
              {dmg.wing > 0 && dmg.floor > 0 && ' · '}
              {dmg.floor > 0 && <> floor ≈<b>{dmg.floor.toFixed(2)} s/lap</b> (can't be fixed)</>}
              {dmg.wing > 0 && (
                <div className="dim">
                  Over the {lapsToGo} laps left the wing costs ≈{(dmg.wing * lapsToGo).toFixed(0)} s — a nose change at a planned stop costs ≈{WING_CHANGE.mean} s, an extra stop ≈
                  {(tr.laneDelta + 3 + WING_CHANGE.mean).toFixed(0)} s.
                </div>
              )}
            </div>
          )}
          {mech && (
            <div>
              <b className="warn">{mech.kind.toUpperCase()} PROBLEM</b> since L{mech.since}: ≈{mech.loss.toFixed(2)} s/lap. Failure risk{' '}
              <b>{(mech.hazard * MECH_MODE[c.paceMode] * 100).toFixed(1)}%/lap</b> in {c.paceMode} mode → chance of reaching the flag ≈<b>{(pFinish * 100).toFixed(0)}%</b>
              <span className="dim">
                {' '}
                (Push {((1 - mech.hazard * MECH_MODE.push) ** lapsToGo * 100).toFixed(0)}% · Race {((1 - mech.hazard) ** lapsToGo * 100).toFixed(0)}% · Manage{' '}
                {((1 - mech.hazard * MECH_MODE.manage) ** lapsToGo * 100).toFixed(0)}% · L&C {((1 - mech.hazard * MECH_MODE.conserve) ** lapsToGo * 100).toFixed(0)}%)
              </span>
            </div>
          )}
          {c.penalties.filter((p) => p.served).length > 0 && (
            <div className="dim">
              Served: {c.penalties.filter((p) => p.served).map((p) => `${p.kind === 'dt' ? 'drive-through' : `${p.secs} s`} (${p.reason})${p.addedAtEnd ? ' added at flag' : ''}`).join(', ')}
            </div>
          )}
        </div>
      )}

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
        <div className="btn-row">
          {dmg.wing > 0 && (
            <label className="small" title="Fit a new nose at the next stop. Removes the wing damage; adds 5.5–9 s to the stop.">
              <input type="checkbox" checked={c.wingChange} onChange={(e) => { c.wingChange = e.target.checked; onChange(); }} /> Change front wing at the stop (+~{WING_CHANGE.mean} s)
            </label>
          )}
          {dt && (
            <button className={c.dtRequest ? 'on' : ''} disabled={c.status !== 'running'} onClick={() => { c.dtRequest = !c.dtRequest; onChange(); }}>
              {c.dtRequest ? 'Drive-through called — cancel' : 'Serve drive-through'}
            </button>
          )}
        </div>
        {(penT > 0 || (c.wingChange && dmg.wing > 0)) && c.pitRequest && (
          <div className="small warn">Stop will include {[penT ? `${penT} s penalty` : '', c.wingChange && dmg.wing > 0 ? 'a new front wing' : ''].filter(Boolean).join(' and ')}.</div>
        )}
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
