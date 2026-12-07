import { useState } from 'react';
import { classify } from '../sim/engine';
import { getTrack } from '../sim/track';
import type { SimState } from '../sim/types';
import { Legend, LineChart } from './charts';
import { Tyre, fmtDelta } from './fmt';
import type { Branch } from './useSim';

export const BRANCH_COL = ['#4c9aff', '#f5c518', '#34d17a', '#f0555a', '#b366ff', '#ff8c42', '#3dd6d0', '#e86fd0'];

function position(st: SimState, idx: number) {
  return classify(st).indexOf(idx) + 1;
}

interface Props {
  branches: Branch[];
  current: number;
  me: number;
  rival: number | null;
  onSwitch: (id: number) => void;
  onNote: (id: number, note: string) => void;
  onClose: () => void;
}

/** Side-by-side comparison of every branch of the race, from your car's point of view. */
export function BranchCompare({ branches, current, me, rival, onSwitch, onNote, onClose }: Props) {
  const [refId, setRefId] = useState(0);
  const ref = branches[refId];
  const tr = getTrack(ref.st.cfg.trackId);
  const refLaps = ref.st.cars[me].laps;
  const driver = ref.st.cars[me].driver;

  // time gained (+) or lost (−) against the reference branch, lap by lap
  const timeSeries = branches.map((b) => ({
    name: b.name,
    color: BRANCH_COL[b.id % BRANCH_COL.length],
    width: b.id === current ? 3 : 2,
    pts: b.st.cars[me].laps.map((l, i) => (refLaps[i] ? ([l.lap, refLaps[i].raceTime - l.raceTime] as [number, number]) : null)),
  }));
  const ys = timeSeries.flatMap((s) => s.pts.filter(Boolean).map((p) => p![1]));
  const yLim = Math.max(3, ...ys.map(Math.abs)) * 1.1;
  const posSeries = branches.map((b) => ({
    name: b.name,
    color: BRANCH_COL[b.id % BRANCH_COL.length],
    width: b.id === current ? 3 : 2,
    pts: b.st.cars[me].laps.map((l) => [l.lap, -l.pos] as [number, number]),
  }));
  const ps = posSeries.flatMap((s) => s.pts.map((p) => p![1]));
  const splits = branches.filter((b) => b.parent !== null).map((b) => ({ x: b.fromLap - 1, label: `${b.name} splits`, color: BRANCH_COL[b.id % BRANCH_COL.length] }));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Branches — {driver}</h2>
        <p className="hint">
          Each branch is the same race from the point you rewound, with whatever calls you made after it. Crashes, failures and penalties
          are rolled the same way in every branch; driver lap-to-lap noise can differ once the races diverge.
        </p>
        <table className="data branch-table">
          <thead>
            <tr>
              <th>Branch</th>
              <th>Split</th>
              <th>Progress</th>
              <th>{driver}</th>
              <th className="num">vs {ref.name}</th>
              {rival !== null && <th>{ref.st.cars[rival].driver}</th>}
              <th>Strategy</th>
              <th>Note</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {branches.map((b) => {
              const c = b.st.cars[me];
              const r = c.laps.at(-1);
              const common = Math.min(c.laps.length, refLaps.length);
              const dt = common > 0 ? refLaps[common - 1].raceTime - c.laps[common - 1].raceTime : NaN;
              const done = c.status === 'finished' && ref.st.cars[me].status === 'finished';
              const vs = done ? ref.st.cars[me].finishTime! - c.finishTime! : dt;
              return (
                <tr key={b.id} className={b.id === current ? 'mine' : ''}>
                  <td>
                    <span className="branch-dot" style={{ background: BRANCH_COL[b.id % BRANCH_COL.length] }} /> <b>{b.name}</b>
                    {b.id === current && <span className="dim"> · live</span>}
                  </td>
                  <td className="small">{b.parent === null ? 'original' : `from ${branches[b.parent].name}, lap ${b.fromLap}`}</td>
                  <td className="small">{b.st.finished ? 'finished' : `lap ${Math.min(tr.laps, b.st.leaderLap)}/${tr.laps}`}</td>
                  <td>
                    {c.status === 'dnf' ? <span className="bad">DNF</span> : <b>P{position(b.st, me)}</b>}
                    {c.penalties.length > 0 && <span className="small dim"> · {c.penalties.map((p) => (p.kind === 'dt' ? 'DT' : `${p.secs}s`)).join(', ')}</span>}
                  </td>
                  <td className={`num ${b.id === refId || !isFinite(vs) || Math.abs(vs) < 0.0005 ? '' : vs > 0 ? 'good' : 'bad'}`} title={done ? 'Finish time difference' : `Race time difference at lap ${common}`}>
                    {b.id === refId ? 'ref' : isFinite(vs) ? `${fmtDelta(vs)}s${done ? '' : ` @L${common}`}` : '—'}
                  </td>
                  {rival !== null && <td>{b.st.cars[rival].status === 'dnf' ? 'DNF' : `P${position(b.st, rival)}`}</td>}
                  <td>
                    {c.stints.map((s, j) => (
                      <span key={j} className="stint" title={`Laps ${s.startLap}–${s.endLap ?? (r?.lap ?? s.startLap)}`}>
                        <Tyre c={s.compound} size={16} />
                        {j > 0 ? `L${s.startLap}` : ''}
                      </span>
                    ))}
                  </td>
                  <td>
                    <input className="note" value={b.note} placeholder="what you changed…" onChange={(e) => onNote(b.id, e.target.value)} />
                  </td>
                  <td>
                    <div className="row-btns">
                      {b.id !== refId && (
                        <button className="small-btn" onClick={() => setRefId(b.id)} title="Compare every branch against this one">
                          Set ref
                        </button>
                      )}
                      {b.id !== current && (
                        <button className="small-btn" onClick={() => onSwitch(b.id)}>
                          {b.st.finished ? 'View' : 'Continue'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <h3>Time gained vs branch {ref.name}</h3>
        <Legend items={branches.map((b) => ({ name: b.name, color: BRANCH_COL[b.id % BRANCH_COL.length] }))} />
        <LineChart series={timeSeries} xRange={[0, tr.laps]} yRange={[-yLim, yLim]} vlines={splits} zeroLine yFmt={(v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}s`} height={230} />
        <p className="hint">Above zero = {driver} is ahead of where they were at the same lap in {ref.name}. A step down is a pit stop; it pays off if the line climbs back above zero.</p>
        <h3>Position</h3>
        <LineChart series={posSeries} xRange={[0, tr.laps]} yRange={[Math.min(...ps, -1) - 0.5, Math.max(...ps, -1) + 0.5]} vlines={splits} yFmt={(v) => (Number.isInteger(v) ? `P${-v}` : '')} height={170} />
        <div className="row-between">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
