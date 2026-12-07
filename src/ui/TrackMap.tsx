import { useEffect, useRef, useState } from 'react';
import { carLocation, classify, expectedPitLoss } from '../sim/engine';
import { ghostLocation } from '../sim/predict';
import { getGeometry, getTrack, pointOnPit, pointOnTrack } from '../sim/track';
import type { SimState } from '../sim/types';
import { teamColor } from './fmt';
import { timingColor } from './timing';

const SECTOR_COL = ['#f0555a', '#4c9aff', '#f5c518'];
const TIMING_COL = { purple: '#b366ff', green: '#34d17a', yellow: '#f5c518', none: '#4a505c' };

/** Black or white text, whichever reads better on a team colour. */
function inkFor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff';
}

interface Props {
  st: SimState;
  me: number;
  rival: number | null;
  big?: boolean;
  onToggleBig?: () => void;
}

export function TrackMap({ st, me, rival, big, onToggleBig }: Props) {
  const tr = getTrack(st.cfg.trackId);
  const geo = getGeometry(tr);
  const [view, setView] = useState<'sectors' | 'minis'>('sectors');
  const [ghost, setGhost] = useState(true);
  const [labels, setLabels] = useState<'all' | 'focus'>('all');
  const { minX, minY, maxX, maxY } = geo.bounds;
  const pad = Math.max(maxX - minX, maxY - minY) * 0.05;
  const vbW = maxX - minX + 2 * pad;
  const vbH = maxY - minY + 2 * pad;
  const vb = `${minX - pad} ${minY - pad} ${vbW} ${vbH}`;

  // size markers in screen pixels: u = map units per rendered pixel
  const svgRef = useRef<SVGSVGElement>(null);
  const [u, setU] = useState(vbW / 600);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setU(Math.max(vbW / r.width, vbH / r.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [vbW, vbH]);

  const meCar = st.cars[me];
  const order = classify(st);
  const pathOf = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');

  // mini-sector colouring from my last lap: purple = overall best, green = personal best, yellow = slower
  const last = meCar.laps.at(-1);
  const miniColor = (s: number) => {
    if (!last || last.pitIn || last.pitOut || last.flag !== 'green') return TIMING_COL.none;
    return TIMING_COL[timingColor(last.segs[s], st.bestSegs[s], meCar.bestSegs[s])];
  };

  const loss = expectedPitLoss(st, meCar);
  const g = ghost && meCar.status === 'running' && !meCar.inPit ? ghostLocation(st, meCar, loss) : null;
  const gp = g ? pointOnTrack(geo, g.seg, Math.min(1, Math.max(0, g.frac))) : null;

  // draw back-markers first, focus cars last so they sit on top
  const focusSet = new Set([...st.humans, ...(rival !== null ? [rival] : [])]);
  const drawOrder = [...order].reverse().sort((a, b) => Number(focusSet.has(a)) - Number(focusSet.has(b)));
  const fs = 12 * u; // base label size

  return (
    <div className={`panel map ${big ? 'big' : ''}`}>
      <div className="panel-head">
        <span className="panel-title">Track · {tr.shortName}</span>
        <div className="map-tools">
          <div className="seg-toggle">
            <button className={view === 'sectors' ? 'on' : ''} onClick={() => setView('sectors')}>Sectors</button>
            <button className={view === 'minis' ? 'on' : ''} onClick={() => setView('minis')} title="My last lap: purple = fastest overall, green = personal best, yellow = slower">
              My minis
            </button>
          </div>
          <button className={`icon-btn ${labels === 'all' ? 'on' : ''}`} onClick={() => setLabels(labels === 'all' ? 'focus' : 'all')} title="Show every driver's name, or only yours and the rival's">
            Names
          </button>
          <button className={`icon-btn ${ghost ? 'on' : ''}`} onClick={() => setGhost(!ghost)} title="Where you'd rejoin if you pitted right now">
            Pit ghost
          </button>
          {onToggleBig && (
            <button className="icon-btn" onClick={onToggleBig} title={big ? 'Shrink the map' : 'Enlarge the map'}>
              {big ? '⤡' : '⤢'}
            </button>
          )}
        </div>
      </div>
      <div className="map-area">
      <svg viewBox={vb} className="mapsvg" ref={svgRef}>
        <path d={pathOf(geo.pitPts)} fill="none" stroke="#39404b" strokeWidth={5 * u} strokeDasharray={`${6 * u} ${4 * u}`} />
        <path d={pathOf(geo.outline)} fill="none" stroke="#272c35" strokeWidth={15 * u} strokeLinejoin="round" strokeLinecap="round" />
        {geo.segPts.map((pts, s) => (
          <path key={s} d={pathOf(pts)} fill="none" stroke={view === 'sectors' ? SECTOR_COL[tr.segs[s].sector] : miniColor(s)} strokeWidth={(view === 'minis' ? 6 : 4) * u} strokeLinecap="round" opacity={0.9} />
        ))}
        {geo.segPts.map((pts, s) => (
          <circle key={`b${s}`} cx={pts[0][0]} cy={pts[0][1]} r={2.5 * u} fill="#0b0d11" stroke="#7a818d" strokeWidth={u} />
        ))}
        {(() => {
          const p = geo.segPts[0][0];
          return <rect x={p[0] - 2 * u} y={p[1] - 11 * u} width={4 * u} height={22 * u} fill="#fff" />;
        })()}
        {tr.segs.filter((sg) => sg.label).map((sg) => {
          const pts = geo.segPts[sg.index];
          const p = pts[Math.floor(pts.length / 2)];
          return (
            <text key={sg.label} x={p[0] + 9 * u} y={p[1] - 9 * u} className="corner-lbl" fontSize={11 * u}>
              {sg.label}
            </text>
          );
        })}
        {gp && (
          <g className="ghost">
            <circle cx={gp[0]} cy={gp[1]} r={10 * u} strokeWidth={2 * u} strokeDasharray={`${4 * u} ${3 * u}`} />
            <text x={gp[0] + 14 * u} y={gp[1] + 4 * u} fontSize={fs} strokeWidth={3 * u}>
              PIT {loss.toFixed(1)}s
            </text>
          </g>
        )}
        {drawOrder.map((idx) => {
          const c = st.cars[idx];
          if (c.status !== 'running') return null;
          const loc = carLocation(st, c);
          const p = loc.pitFrac !== null ? pointOnPit(geo, loc.pitFrac) : pointOnTrack(geo, loc.seg, loc.frac);
          const mine = st.humans.includes(idx);
          const isRival = rival === idx;
          const focus = mine || isRival;
          const col = teamColor(c);
          const pos = order.indexOf(idx) + 1;
          const r = (focus ? 10 : 7.5) * u;
          if (focus) {
            const ring = mine ? '#ffffff' : '#b366ff';
            const tagW = 3 * 0.68 * 14 * u + 10 * u;
            const tagH = 19 * u;
            return (
              <g key={idx} transform={`translate(${p[0]},${p[1]})`} className="car focus">
                <circle r={r + 7 * u} fill={ring} opacity={0.18} />
                <circle r={r} fill={col} stroke={ring} strokeWidth={3 * u} />
                <text textAnchor="middle" y={3.6 * u} fontSize={10 * u} fill={inkFor(col)} className="pos-num">
                  {pos}
                </text>
                {/* your tag up-right, the rival's down-left, so they don't cover each other when close */}
                <g transform={mine ? `translate(${r + 5 * u},${-r - tagH})` : `translate(${-r - 5 * u - tagW},${r})`}>
                  <rect width={tagW} height={tagH} rx={4 * u} fill={col} stroke={ring} strokeWidth={2 * u} />
                  <text x={tagW / 2} y={tagH * 0.72} textAnchor="middle" fontSize={14 * u} fill={inkFor(col)} className="tag-txt">
                    {c.driver}
                  </text>
                </g>
              </g>
            );
          }
          return (
            <g key={idx} transform={`translate(${p[0]},${p[1]})`} className="car">
              <circle r={r} fill={col} stroke="#000" strokeWidth={1.5 * u} />
              <text textAnchor="middle" y={3 * u} fontSize={8.5 * u} fill={inkFor(col)} className="pos-num">
                {pos}
              </text>
              {labels === 'all' && (
                <text x={r + 3 * u} y={-r + 1 * u} fontSize={10.5 * u} className="name" strokeWidth={3 * u}>
                  {c.driver}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="map-legend">
        {view === 'sectors'
          ? ['S1', 'S2', 'S3'].map((s, i) => (
              <span key={s}>
                <i style={{ background: SECTOR_COL[i] }} />
                {s}
              </span>
            ))
          : (
              [
                ['purple', 'fastest overall'],
                ['green', 'personal best'],
                ['yellow', 'slower'],
              ] as const
            ).map(([k, s]) => (
              <span key={k}>
                <i style={{ background: TIMING_COL[k] }} />
                {s}
              </span>
            ))}
        <span className="map-key-car">
          <b className="ring-me" /> you
        </span>
        <span className="map-key-car">
          <b className="ring-rival" /> rival
        </span>
        <span className="dim">number = position · click the tower to change rival</span>
      </div>
      </div>
    </div>
  );
}
