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

  const pct = (h: number) => `${(Math.pow(1 - h, lapsToGo) * 100).toFixed(0)}%`;
  const air = c.gapAhead < 1.5 ? { t: 'Dirty air', cls: 'bad' } : c.gapAhead < 3 ? { t: 'Light turbulence', cls: 'meh' } : { t: 'Free air', cls: 'good' };
  const served = c.penalties.filter((p) => p.served);

  return (
    <div className="panel car">
      <div className="panel-head">
        <span className="panel-title">
          Car · <b className="drv-name">{c.driver}</b> {c.status !== 'running' && <b className="warn"> {c.status === 'dnf' ? `OUT — ${c.dnfReason}` : 'FINISHED'}</b>}
        </span>
        <span className="dim">
          Lap {lap}/{tr.laps}
        </span>
      </div>

      {hasIssues && (
        <div className="alerts">
          {penT > 0 && (
            <div className="alert">
              <span className="alert-tag">PENALTY {penT} s</span>
              <div>
                Served at the next stop (the car sits still for it). If you don't stop again it's added at the flag —{' '}
                {gapBehindRace && gapBehindRace.laps === 0 ? (
                  <>
                    gap to {behind!.driver} is <b className={gapBehindRace.gap > penT ? 'gain' : 'loss'}>{gapBehindRace.gap.toFixed(1)} s</b>
                    {gapBehindRace.gap > penT ? ' (enough).' : ` (need ${(penT - gapBehindRace.gap + 0.1).toFixed(1)} s more).`}
                  </>
                ) : (
                  'nobody close behind.'
                )}
              </div>
            </div>
          )}
          {dt && (
            <div className="alert">
              <span className="alert-tag">DRIVE-THROUGH</span>
              <div>
                {dt.reason}. Serve by the end of <b>lap {dt.deadlineLap}</b> or it's a black flag. Costs ≈{(tr.laneDelta + 0.5).toFixed(0)} s; not under SC/VSC, not with a stop.
              </div>
            </div>
          )}
          {(dmg.wing > 0 || dmg.floor > 0) && (
            <div className="alert">
              <span className="alert-tag">DAMAGE</span>
              <div>
                {dmg.wing > 0 && (
                  <>
                    Front wing <b>≈{dmg.wing.toFixed(2)} s/lap</b> and extra front-tyre wear: ≈{(dmg.wing * lapsToGo).toFixed(0)} s over the {lapsToGo} laps left. A nose change costs ≈
                    {WING_CHANGE.mean} s at a planned stop, ≈{(tr.laneDelta + 3 + WING_CHANGE.mean).toFixed(0)} s as an extra stop.
                  </>
                )}
                {dmg.wing > 0 && dmg.floor > 0 && <br />}
                {dmg.floor > 0 && (
                  <>
                    Floor <b>≈{dmg.floor.toFixed(2)} s/lap</b> — can't be fixed.
                  </>
                )}
              </div>
            </div>
          )}
          {mech && (
            <div className="alert">
              <span className="alert-tag">{mech.kind.toUpperCase()}</span>
              <div>
                Since L{mech.since}, ≈{mech.loss.toFixed(2)} s/lap. Failure risk <b>{(mech.hazard * MECH_MODE[c.paceMode] * 100).toFixed(1)}%/lap</b> → reaches the flag{' '}
                <b>≈{(pFinish * 100).toFixed(0)}%</b>.
                <div className="mode-odds">
                  {(['push', 'race', 'manage', 'conserve'] as PaceMode[]).map((m) => (
                    <span key={m} className={c.paceMode === m ? 'on' : ''}>
                      {PACE.find((p) => p.k === m)!.label} {pct(mech.hazard * MECH_MODE[m])}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
          {c.trackLimits > 0 && (
            <div className="alert minor">
              <span className="alert-tag">TRACK LIMITS</span>
              <div>
                <span className="tl-dots">
                  {[1, 2, 3, 4].map((k) => (
                    <i key={k} className={k <= c.trackLimits ? (k >= 3 ? 'flag' : 'on') : ''} />
                  ))}
                </span>{' '}
                {c.trackLimits} strike{c.trackLimits > 1 ? 's' : ''}
                {c.trackLimits >= 3 ? ' — black-and-white flag' : ''}. 4th = 5 s, then +5 s every 3.
              </div>
            </div>
          )}
          {served.length > 0 && (
            <div className="served dim">
              Served: {served.map((p) => `${p.kind === 'dt' ? 'drive-through' : `${p.secs} s`} (${p.reason})${p.addedAtEnd ? ' — added at flag' : ''}`).join(', ')}
            </div>
          )}
        </div>
      )}

      <section>
        <div className="sec-head">
          <span>Tyres</span>
          <span className="dim">
            <Tyre c={c.tyres.compound} size={18} /> {comp.name} ({tr.compoundNames[c.tyres.compound]}) · {c.tyres.age} laps · window {comp.lo}–{comp.hi}°C
          </span>
        </div>
        <div className="tyre-grid">
          {[0, 1, 2, 3].map((i) => {
            const col = tempColor(c.tyres.carcass[i], comp.lo, comp.hi);
            const w = c.tyres.wear[i];
            return (
              <div key={i} className="tyre-box" style={{ borderColor: col }}>
                <div className="tyre-top">
                  <span className="corner">{CORNER[i]}</span>
                  <span className="temp" style={{ color: col }}>
                    {c.tyres.carcass[i].toFixed(0)}°
                  </span>
                  <span className="surf">surf {c.tyres.surface[i].toFixed(0)}°</span>
                </div>
                <div className="wearbar">
                  <i style={{ width: `${Math.min(100, w * 100)}%`, background: w > 0.85 ? 'var(--bad)' : w > 0.6 ? 'var(--amber)' : 'var(--good)' }} />
                </div>
                <div className="wear-txt">{(w * 100).toFixed(0)}% worn</div>
              </div>
            );
          })}
        </div>
        <div className="kv-row">
          <div className="kv">
            <span>Tyre cost</span>
            <b>{pen.total.toFixed(2)} s/lap</b>
          </div>
          <div className="kv">
            <span>Compound · wear · temp</span>
            <b className="mono">
              {comp.offset.toFixed(2)} · {avg(wearTerm).toFixed(2)} · {avg(tempTerm).toFixed(2)}
              {c.tyres.flatSpot > 0 && ` · flat-spot ${c.tyres.flatSpot.toFixed(2)}`}
            </b>
          </div>
          <div className="kv">
            <span>Limiting axle</span>
            <b>{pen.front > pen.rear ? 'Front' : 'Rear'}</b>
          </div>
        </div>
      </section>

      <section>
        <div className="sec-head">
          <span>Energy, fuel & traffic</span>
        </div>
        <div className="gauges">
          <div>
            <div className="gauge-label">
              <span>Battery</span>
              <span>
                <b>{c.soc.toFixed(2)}</b> / {SOC_MAX} MJ · {c.ersActual}
                {c.otActive && <b className="ot"> · OVERTAKE</b>}
                {c.soc <= 0.05 && <b className="warn"> · CLIPPING</b>}
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${(c.soc / SOC_MAX) * 100}%`, background: c.soc < 0.5 ? 'var(--bad)' : 'var(--blue)' }} />
            </div>
          </div>
          <div>
            <div className="gauge-label">
              <span>Fuel</span>
              <span>
                <b>{c.fuel.toFixed(1)}</b> kg · target <b className={fuelDelta < 0 ? 'loss' : 'gain'}>{fuelDelta >= 0 ? '+' : ''}{fuelDelta.toFixed(2)}</b> kg {fuelDelta < 0 && <b className="warn">SAVE</b>}
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${(c.fuel / tr.raceFuel) * 100}%`, background: fuelDelta < 0 ? 'var(--bad)' : 'var(--good)' }} />
            </div>
          </div>
        </div>
        <div className="kv-row">
          <div className="kv">
            <span>Ahead on road</span>
            <b>
              {fmtGap(c.gapAhead, false)} s {c.aheadIdx >= 0 && c.gapAhead < 10 && <span className="dim">{st.cars[c.aheadIdx].driver}</span>}
            </b>
          </div>
          <div className="kv">
            <span>Behind</span>
            <b>{fmtGap(c.gapBehind, false)} s</b>
          </div>
          <div className="kv">
            <span>Air</span>
            <b className={`air air-${air.cls}`}>{air.t}</b>
          </div>
        </div>
      </section>

      <section className="controls">
        <div className="sec-head">
          <span>Driver instructions</span>
        </div>
        <div className="ctl-row">
          <span className="ctl-label">Pace</span>
          <div className="segmented">
            {PACE.map((p) => (
              <button key={p.k} title={p.tip} className={c.paceMode === p.k ? 'on' : ''} onClick={() => { c.paceMode = p.k; onChange(); }}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="ctl-row">
          <span className="ctl-label">ERS</span>
          <div className="segmented">
            {ERS_MODES.map((p) => (
              <button key={p.k} title={p.tip} className={c.ersMode === p.k ? 'on' : ''} onClick={() => { c.ersMode = p.k; if (p.k !== 'auto') c.ersActual = p.k; onChange(); }}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="ctl-row">
          <span className="ctl-label">Defend</span>
          <div className="segmented">
            <button className={!c.defending ? 'on' : ''} onClick={() => { c.defending = false; onChange(); }}>Off</button>
            <button className={c.defending ? 'on' : ''} title="Cover the inside: −20% chance of being passed, costs ~0.12 s/lap, more contact risk" onClick={() => { c.defending = true; onChange(); }}>
              Cover the inside
            </button>
          </div>
        </div>
      </section>

      <section className="controls">
        <div className="sec-head">
          <span>Pit stop</span>
          <span className="dim">entry before {tr.segs[tr.pitEntrySeg].name}</span>
        </div>
        <div className="sets">
          {c.sets.map((s) => (
            <button
              key={s.id}
              disabled={!s.available || c.status !== 'running'}
              className={`set ${c.pitRequest?.setId === s.id ? 'on' : ''}`}
              onClick={() => { requestPit(st, idx, s.id); onChange(); }}
              title={s.available ? `Box for this set (${COMPOUNDS[s.compound].name}${s.usedLaps ? `, ${s.usedLaps} laps used` : ', new'})` : 'Used'}
            >
              <Tyre c={s.compound} size={22} />
              <span className="small">{s.available ? (s.usedLaps ? `used ${s.usedLaps}` : 'new') : 'gone'}</span>
            </button>
          ))}
        </div>
        {(dmg.wing > 0 || dt) && (
          <div className="pit-opts">
            {dmg.wing > 0 && (
              <label title="Fit a new nose at the next stop. Removes the wing damage; adds 5.5–9 s to the stop.">
                <input type="checkbox" checked={c.wingChange} onChange={(e) => { c.wingChange = e.target.checked; onChange(); }} /> Change front wing at the stop (+~{WING_CHANGE.mean} s)
              </label>
            )}
            {dt && (
              <button className={c.dtRequest ? 'on' : ''} disabled={c.status !== 'running'} onClick={() => { c.dtRequest = !c.dtRequest; onChange(); }}>
                {c.dtRequest ? 'Drive-through called — cancel' : 'Serve drive-through'}
              </button>
            )}
          </div>
        )}
        {c.pitRequest ? (
          <div className="box-call">
            <div>
              <b>BOX {committed && !c.inPit ? 'NEXT LAP' : c.inPit ? 'IN PROGRESS' : 'THIS LAP'}</b> for {boxSet && COMPOUNDS[boxSet.compound].name}s
              {(penT > 0 || (c.wingChange && dmg.wing > 0)) && (
                <div className="small">+ {[penT ? `${penT} s penalty` : '', c.wingChange && dmg.wing > 0 ? 'new front wing' : ''].filter(Boolean).join(' + ')}</div>
              )}
            </div>
            {!c.inPit && <button onClick={() => { requestPit(st, idx, null); onChange(); }}>Stay out</button>}
          </div>
        ) : (
          <div className="dim small">Pick a set to call the driver in. Called after pit entry, it carries to next lap.</div>
        )}
      </section>
    </div>
  );
}
