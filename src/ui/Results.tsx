import { classify } from '../sim/engine';
import { getTrack } from '../sim/track';
import type { SimState } from '../sim/types';
import { Tyre, fmtClock, fmtLap, teamColor } from './fmt';

export function Results({ st, onClose, onNew, onBranches }: { st: SimState; onClose: () => void; onNew: () => void; onBranches?: () => void }) {
  const tr = getTrack(st.cfg.trackId);
  const order = classify(st);
  const win = st.cars[order[0]];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Classification — {tr.name}</h2>
        <table className="data">
          <thead>
            <tr>
              <th>P</th>
              <th>Driver</th>
              <th>Grid</th>
              <th>Time / gap</th>
              <th>Penalties</th>
              <th>Best</th>
              <th>Strategy</th>
            </tr>
          </thead>
          <tbody>
            {order.map((i, k) => {
              const c = st.cars[i];
              const used = new Set(c.stints.map((s) => s.compound));
              const dsq = c.status === 'finished' && used.size < 2;
              let gap = '';
              if (c.status === 'dnf') gap = `DNF — ${c.dnfReason}`;
              else if (k === 0) gap = `${fmtClock(c.finishTime!)}.${String(Math.round((c.finishTime! % 1) * 1000)).padStart(3, '0')}`;
              else if (c.laps.length < win.laps.length) gap = `+${win.laps.length - c.laps.length} lap${win.laps.length - c.laps.length > 1 ? 's' : ''}`;
              else gap = `+${(c.finishTime! - win.finishTime!).toFixed(3)}`;
              return (
                <tr key={i} className={st.humans.includes(i) ? 'mine' : ''}>
                  <td>{k + 1}</td>
                  <td>
                    <span className="teambar" style={{ background: teamColor(c) }} /> {c.driver}
                  </td>
                  <td>{c.gridPos}</td>
                  <td>
                    {gap}
                    {dsq && <b className="warn"> (only one compound used — would be penalised)</b>}
                  </td>
                  <td className="small">
                    {c.penalties.map((p) => `${p.kind === 'dt' ? 'DT' : `${p.secs}s`}${p.addedAtEnd ? ' (added)' : ''}`).join(', ') || '—'}
                  </td>
                  <td>{fmtLap(c.bestLap)}</td>
                  <td>
                    {c.stints.map((s, j) => (
                      <span key={j} className="stint">
                        <Tyre c={s.compound} size={16} />
                        {(s.endLap ?? c.laps.length) - s.startLap + 1}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row-between">
          <button onClick={onClose}>Review the race data</button>
          {onBranches && <button onClick={onBranches}>Compare branches</button>}
          <button className="primary" onClick={onNew}>
            New race
          </button>
        </div>
      </div>
    </div>
  );
}
