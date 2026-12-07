import { useState } from 'react';
import { carLocation, classify, expectedPitLoss } from '../sim/engine';
import { ghostLocation } from '../sim/predict';
import { getGeometry, getTrack, pointOnPit, pointOnTrack } from '../sim/track';
import type { SimState } from '../sim/types';
import { teamColor } from './fmt';

const SECTOR_COL = ['#e5484d', '#3e8ef7', '#f5c518'];

export function TrackMap({ st, me, rival }: { st: SimState; me: number; rival: number | null }) {
  const tr = getTrack(st.cfg.trackId);
  const geo = getGeometry(tr);
  const [view, setView] = useState<'sectors' | 'minis'>('sectors');
  const [ghost, setGhost] = useState(true);
  const { minX, minY, maxX, maxY } = geo.bounds;
  const pad = 40;
  const vb = `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad + 20}`;
  const meCar = st.cars[me];
  const order = classify(st);
  const pathOf = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');

  // mini-sector colouring from my last lap: purple = overall best, green = personal best, yellow = slower
  const last = meCar.laps.at(-1);
  const miniColor = (s: number) => {
    if (!last || last.pitIn || last.pitOut || last.flag !== 'green') return '#444';
    const t = last.segs[s];
    if (t <= st.bestSegs[s] + 1e-6) return '#b14cff';
    if (t <= meCar.bestSegs[s] + 1e-6) return '#2ecc71';
    return '#f1c40f';
  };

  const loss = expectedPitLoss(st, meCar);
  const g = ghost && meCar.status === 'running' && !meCar.inPit ? ghostLocation(st, meCar, loss) : null;
  const gp = g ? pointOnTrack(geo, g.seg, Math.min(1, Math.max(0, g.frac))) : null;

  return (
    <div className="panel map">
      <div className="panel-head">
        <span className="panel-title">Track · {tr.shortName}</span>
        <div className="seg-toggle">
          <button className={view === 'sectors' ? 'on' : ''} onClick={() => setView('sectors')}>Sectors</button>
          <button className={view === 'minis' ? 'on' : ''} onClick={() => setView('minis')}>My mini-sectors</button>
          <button className={ghost ? 'on' : ''} onClick={() => setGhost(!ghost)} title="Where you'd rejoin if you pitted right now">Pit ghost</button>
        </div>
      </div>
      <svg viewBox={vb} className="mapsvg">
        <path d={pathOf(geo.pitPts)} className="pitlane" />
        <path d={pathOf(geo.outline)} className="track-bg" />
        {geo.segPts.map((pts, s) => (
          <path key={s} d={pathOf(pts)} stroke={view === 'sectors' ? SECTOR_COL[tr.segs[s].sector] : miniColor(s)} className="track-seg" />
        ))}
        {geo.segPts.map((pts, s) => (
          <circle key={`b${s}`} cx={pts[0][0]} cy={pts[0][1]} r={2.2} className="mini-tick" />
        ))}
        {(() => {
          const p = geo.segPts[0][0];
          return <rect x={p[0] - 2} y={p[1] - 12} width={4} height={24} fill="#fff" />;
        })()}
        {tr.segs.filter((sg) => sg.label).map((sg) => {
          const s = sg.index;
          const name = sg.label!;
          const pts = geo.segPts[s];
          const p = pts[Math.floor(pts.length / 2)];
          return (
            <text key={name} x={p[0] - 26} y={p[1] - 10} className="corner-lbl">
              {name}
            </text>
          );
        })}
        {gp && (
          <g className="ghost">
            <circle cx={gp[0]} cy={gp[1]} r={11} />
            <text x={gp[0] + 14} y={gp[1] + 4}>
              PIT {loss.toFixed(1)}s
            </text>
          </g>
        )}
        {[...order].reverse().map((idx) => {
          const c = st.cars[idx];
          if (c.status !== 'running') return null;
          const loc = carLocation(st, c);
          const p = loc.pitFrac !== null ? pointOnPit(geo, loc.pitFrac) : pointOnTrack(geo, loc.seg, loc.frac);
          const mine = st.humans.includes(idx);
          const isRival = rival === idx;
          return (
            <g key={idx} transform={`translate(${p[0]},${p[1]})`} className={`car ${mine ? 'mine' : ''} ${isRival ? 'rival' : ''}`}>
              <circle r={mine ? 11 : 8.5} fill={teamColor(c)} />
              <text x={10} y={-8}>{c.driver}</text>
            </g>
          );
        })}
        <g className="legend" transform={`translate(${minX - pad + 8},${maxY + pad + 6})`}>
          {view === 'sectors' ? (
            ['S1', 'S2', 'S3'].map((s, i) => (
              <g key={s} transform={`translate(${i * 60},0)`}>
                <rect width={14} height={6} y={-6} fill={SECTOR_COL[i]} />
                <text x={18}>{s}</text>
              </g>
            ))
          ) : (
            [['#b14cff', 'overall best'], ['#2ecc71', 'personal best'], ['#f1c40f', 'slower']].map(([c, s], i) => (
              <g key={s} transform={`translate(${i * 120},0)`}>
                <rect width={14} height={6} y={-6} fill={c} />
                <text x={18}>{s}</text>
              </g>
            ))
          )}
        </g>
      </svg>
    </div>
  );
}
