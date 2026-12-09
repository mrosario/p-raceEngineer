import { useState } from 'react';
import { classify, raceGap } from '../sim/engine';
import { pendingDT, pendingTime } from '../sim/stewards';
import { getTrack } from '../sim/track';
import type { SimState } from '../sim/types';
import { Tyre, fmtGap, fmtLap, teamColor } from './fmt';
import { bestSectors, liveMinis, liveSectors, timingColor } from './timing';

interface Props {
  st: SimState;
  me: number;
  rival: number | null;
  onSelect: (idx: number) => void;
}

export function TimingTower({ st, me, rival, onSelect }: Props) {
  const [mode, setMode] = useState<'int' | 'leader' | 'sectors'>('int');
  const tr = getTrack(st.cfg.trackId);
  const order = classify(st);
  const leader = st.cars[order[0]];
  return (
    <div className="panel tower">
      <div className="panel-head">
        <span className="panel-title">Timing</span>
        <div className="seg-toggle">
          <button className={mode === 'int' ? 'on' : ''} onClick={() => setMode('int')}>Interval</button>
          <button className={mode === 'leader' ? 'on' : ''} onClick={() => setMode('leader')}>Leader</button>
          <button className={mode === 'sectors' ? 'on' : ''} onClick={() => setMode('sectors')} title="Live sector and mini-sector times: purple = fastest overall, green = personal best, yellow = slower">
            Sectors
          </button>
        </div>
      </div>
      {mode === 'sectors' ? (
        <SectorTable st={st} me={me} rival={rival} onSelect={onSelect} order={order} />
      ) : (
      <table>
        <thead>
          <tr>
            <th>P</th>
            <th></th>
            <th>Driver</th>
            <th className="num">{mode === 'int' ? 'Int' : 'Gap'}</th>
            <th className="num">Last</th>
            <th className="num col-best">Best</th>
            <th>Tyre</th>
            <th className="num col-pit">Pit</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {order.map((idx, i) => {
            const c = st.cars[idx];
            const prev = i > 0 ? st.cars[order[i - 1]] : null;
            const ref = mode === 'int' ? prev : leader;
            let gapTxt = i === 0 ? (st.flag === 'green' ? 'Leader' : st.flag.toUpperCase()) : '';
            if (c.status === 'dnf') gapTxt = 'OUT';
            else if (ref && i > 0) {
              const g = raceGap(st, ref, c);
              gapTxt = g.laps > 0 ? `+${g.laps} LAP${g.laps > 1 ? 'S' : ''}` : fmtGap(g.gap);
            }
            const last = c.laps.at(-1);
            const lastCls = last && last.time === st.bestLap.time ? 'purple' : last && last.time === c.bestLap ? 'green' : '';
            const pos = i + 1;
            const delta = c.gridPos - pos;
            const tags: string[] = [];
            if (c.inPit) tags.push('PIT');
            else if (c.outLap) tags.push('OUT');
            if (c.otActive) tags.push('OT');
            if (c.pitRequest && !c.inPit && st.humans.includes(idx)) tags.push('BOX');
            const pt = pendingTime(c);
            if (pt) tags.push(`+${pt}s`);
            if (pendingDT(c)) tags.push('DT');
            if (c.damage.wing > 0 && c.status === 'running') tags.push('DMG');
            if (c.status === 'finished') tags.push('🏁');
            return (
              <tr
                key={idx}
                className={`${st.humans.includes(idx) ? 'mine' : ''} ${rival === idx ? 'rival' : ''} ${c.status === 'dnf' ? 'dnf' : ''} ${idx === me ? 'focus' : ''}`}
                onClick={() => onSelect(idx)}
                title="Click to compare against this car"
              >
                <td className="pos">{pos}</td>
                <td>
                  <span className="teambar" style={{ background: teamColor(c) }} />
                </td>
                <td className="drv">
                  {c.driver}
                  <span className={`chg ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}`}>{delta > 0 ? `▲${delta}` : delta < 0 ? `▼${-delta}` : ''}</span>
                </td>
                <td className="num">{gapTxt}</td>
                <td className={`num ${lastCls}`}>{last ? fmtLap(last.time) : '—'}</td>
                <td className="num dim col-best">{fmtLap(c.bestLap)}</td>
                <td>
                  <Tyre c={c.tyres.compound} age={c.tyres.age} />
                </td>
                <td className="num col-pit">{c.pitStops}</td>
                <td className="tags">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className={`tag tag-${t.startsWith('+') ? 'pen' : t.toLowerCase()}`}
                      title={t.startsWith('+') ? 'Time penalty to serve at the next stop (or added at the end)' : t === 'DT' ? 'Drive-through penalty to serve' : t === 'DMG' ? 'Visible front wing damage' : undefined}
                    >
                      {t}
                    </span>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      )}
      <div className="foot dim">
        Lap {Math.min(tr.laps, st.leaderLap)}/{tr.laps} · Fastest {st.bestLap.car >= 0 ? `${st.cars[st.bestLap.car].driver} ${fmtLap(st.bestLap.time)} (L${st.bestLap.lap})` : '—'}
      </div>
    </div>
  );
}

/** Live timing: sector times and the mini-sectors of the lap in progress, coloured purple / green / yellow. */
function SectorTable({ st, me, rival, onSelect, order }: Props & { order: number[] }) {
  const tr = getTrack(st.cfg.trackId);
  const bs = bestSectors(st);
  return (
    <>
      <table className="sector-table">
        <thead>
          <tr>
            <th>P</th>
            <th>Driver</th>
            <th className="num">S1</th>
            <th className="num">S2</th>
            <th className="num">S3</th>
            <th>Mini-sectors</th>
          </tr>
        </thead>
        <tbody>
          {order.map((idx, i) => {
            const c = st.cars[idx];
            const secs = liveSectors(st, c);
            const minis = liveMinis(st, c);
            return (
              <tr
                key={idx}
                className={`${st.humans.includes(idx) ? 'mine' : ''} ${rival === idx ? 'rival' : ''} ${c.status === 'dnf' ? 'dnf' : ''} ${idx === me ? 'focus' : ''}`}
                onClick={() => onSelect(idx)}
              >
                <td className="pos">{i + 1}</td>
                <td className="drv" style={{ boxShadow: `inset 3px 0 0 ${teamColor(c)}` }}>
                  {c.driver}
                  {c.inPit && <span className="tag tag-pit sm">PIT</span>}
                </td>
                {secs.map((sc, k) => {
                  const col = sc.neutral ? 'none' : timingColor(sc.t, bs.overall[k], bs.perCar[idx][k]);
                  return (
                    <td key={k} className={`num sec-time t-${col} ${sc.live ? '' : 'stale'}`}>
                      {c.status === 'dnf' || sc.t === undefined || !isFinite(sc.t) ? '' : sc.t.toFixed(2)}
                    </td>
                  );
                })}
                <td>
                  <div className="mini-bars">
                    {minis.map((m, s) => {
                      const col = m.neutral ? 'none' : timingColor(m.t, st.bestSegs[s], c.bestSegs[s]);
                      const gapAfter = s < tr.nSeg - 1 && tr.segs[s + 1].sector !== tr.segs[s].sector;
                      return (
                        <i
                          key={s}
                          className={`mb-${col} ${m.live ? '' : 'stale'} ${gapAfter ? 'sec-end' : ''}`}
                          title={`${tr.segs[s].name}: ${m.t !== undefined && isFinite(m.t) ? m.t.toFixed(2) + ' s' : '—'}${m.live ? '' : ' (last lap)'}`}
                        />
                      );
                    })}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="timing-key">
        <span><i className="mb-purple" /> fastest overall</span>
        <span><i className="mb-green" /> personal best</span>
        <span><i className="mb-yellow" /> slower</span>
        <span><i className="mb-none" /> pit / SC / VSC</span>
        <span className="dim">faded = last lap, bright = this lap</span>
      </div>
    </>
  );
}
