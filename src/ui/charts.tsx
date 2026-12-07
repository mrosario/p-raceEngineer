import { classify } from '../sim/engine';
import { fitAllStints } from '../sim/estimate';
import { bestSectors, timingColor } from './timing';
import { getTrack } from '../sim/track';
import { COMPOUNDS } from '../sim/tyres';
import type { SimState } from '../sim/types';
import { fmtDelta, fmtLap, teamColor } from './fmt';

// ---------------------------------------------------------------------------------------------
// Minimal SVG line chart

interface Series {
  name: string;
  color: string;
  pts: ([number, number] | null)[];
  width?: number;
  opacity?: number;
  dash?: string;
}

interface ChartProps {
  series: Series[];
  xRange: [number, number];
  yRange: [number, number];
  xTicks?: number[];
  yFmt?: (v: number) => string;
  xFmt?: (v: number) => string;
  vlines?: { x: number; label?: string; color?: string }[];
  bands?: { x0: number; x1: number; color: string; label?: string }[];
  zeroLine?: boolean;
  height?: number;
  yLabel?: string;
  markers?: { x: number; y: number; color: string; label: string }[];
}

const W = 760;

export function LineChart(p: ChartProps) {
  const H = p.height ?? 250;
  const m = { l: 56, r: 12, t: 10, b: 24 };
  const [x0, x1] = p.xRange;
  const [y0, y1] = p.yRange;
  const sx = (x: number) => m.l + ((x - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const sy = (y: number) => m.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const yt = niceTicks(y0, y1, 5);
  const xt = p.xTicks ?? niceTicks(x0, x1, 10);
  const pathOf = (pts: Series['pts']) => {
    let d = '';
    let pen = false;
    for (const q of pts) {
      if (!q || !isFinite(q[1])) {
        pen = false;
        continue;
      }
      const y = Math.max(y0 - (y1 - y0) * 0.05, Math.min(y1 + (y1 - y0) * 0.05, q[1]));
      d += `${pen ? 'L' : 'M'}${sx(q[0]).toFixed(1)},${sy(y).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart">
      {p.bands?.map((b, i) => (
        <g key={i}>
          <rect x={sx(b.x0)} y={m.t} width={Math.max(1, sx(b.x1) - sx(b.x0))} height={H - m.t - m.b} fill={b.color} />
          {b.label && <text x={sx(b.x0) + 2} y={m.t + 10} className="band-lbl">{b.label}</text>}
        </g>
      ))}
      {yt.map((v) => (
        <g key={v}>
          <line x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} className="grid" />
          <text x={m.l - 6} y={sy(v) + 3} className="tick" textAnchor="end">
            {p.yFmt ? p.yFmt(v) : v.toFixed(1)}
          </text>
        </g>
      ))}
      {xt.map((v) => (
        <text key={v} x={sx(v)} y={H - 8} className="tick" textAnchor="middle">
          {p.xFmt ? p.xFmt(v) : v}
        </text>
      ))}
      {p.zeroLine && y0 < 0 && y1 > 0 && <line x1={m.l} x2={W - m.r} y1={sy(0)} y2={sy(0)} className="zero" />}
      {p.vlines?.map((v, i) => (
        <g key={i}>
          <line x1={sx(v.x)} x2={sx(v.x)} y1={m.t} y2={H - m.b} stroke={v.color ?? '#555'} strokeDasharray="3 3" />
          {v.label && <text x={sx(v.x) + 3} y={H - m.b - 4} className="vlbl">{v.label}</text>}
        </g>
      ))}
      {p.series.map((s) => (
        <path key={s.name} d={pathOf(s.pts)} stroke={s.color} strokeWidth={s.width ?? 2} opacity={s.opacity ?? 1} strokeDasharray={s.dash} fill="none" />
      ))}
      {p.markers?.map((mk, i) => (
        <g key={i} transform={`translate(${sx(mk.x)},${sy(mk.y)})`}>
          <circle r={4} fill={mk.color} />
          <text x={6} y={-6} className="mk-lbl">{mk.label}</text>
        </g>
      ))}
      {p.yLabel && (
        <text x={12} y={H / 2} transform={`rotate(-90 12 ${H / 2})`} className="tick" textAnchor="middle">
          {p.yLabel}
        </text>
      )}
    </svg>
  );
}

function niceTicks(a: number, b: number, n: number): number[] {
  const span = b - a;
  if (!(span > 0)) return [a];
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => span / s <= n) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="legend-row">
      {items.map((i) => (
        <span key={i.name}>
          <i style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

function neutralBands(st: SimState) {
  // laps run under SC/VSC by the leader
  const lead = st.cars[classify(st)[0]];
  const bands: ChartProps['bands'] = [];
  for (const l of lead.laps) {
    if (l.flag !== 'green') bands.push({ x0: l.lap - 0.5, x1: l.lap + 0.5, color: l.flag === 'sc' ? 'rgba(255,200,0,0.12)' : 'rgba(255,200,0,0.06)' });
  }
  return bands;
}

// ---------------------------------------------------------------------------------------------

export function LapTimeChart({ st, cars }: { st: SimState; cars: number[] }) {
  const tr = getTrack(st.cfg.trackId);
  const all = cars.flatMap((i) => st.cars[i].laps.filter((l) => !l.pitIn && !l.pitOut && l.flag === 'green' && l.lap > 1).map((l) => l.time));
  const lo = all.length ? Math.min(...all) : 80;
  const yRange: [number, number] = [Math.floor((lo - 0.3) * 2) / 2, Math.floor((lo - 0.3) * 2) / 2 + 4];
  const series = cars.map((i) => {
    const c = st.cars[i];
    return {
      name: c.driver,
      color: teamColor(c),
      dash: st.humans.includes(i) ? undefined : '5 3',
      pts: c.laps.map((l) => (l.pitIn || l.pitOut || l.flag !== 'green' || l.lap === 1 ? null : ([l.lap, l.time] as [number, number]))),
    };
  });
  const markers = cars.flatMap((i) =>
    st.cars[i].laps.filter((l) => l.pitIn).map((l) => ({ x: l.lap, y: yRange[1] - 0.2, color: teamColor(st.cars[i]), label: `${st.cars[i].driver} pit` })),
  );
  return (
    <div>
      <Legend items={series} />
      <LineChart series={series} xRange={[1, tr.laps]} yRange={yRange} yFmt={(v) => fmtLap(v)} bands={neutralBands(st)} markers={markers} yLabel="lap time" />
      <p className="hint">Green-flag laps only; in/out laps hidden. Rising lines = tyre degradation outweighing fuel burn. Dashed = rivals.</p>
    </div>
  );
}

export function RaceHistoryChart({ st, focus }: { st: SimState; focus: number[] }) {
  const tr = getTrack(st.cfg.trackId);
  const order = classify(st);
  const lead = st.cars[order[0]];
  const green = lead.laps.filter((l) => l.flag === 'green' && !l.pitIn && !l.pitOut && l.lap > 1).map((l) => l.time).sort((a, b) => a - b);
  const ref = green.length ? green[Math.floor(green.length / 2)] : tr.refLap + 3;
  const series = order
    .slice()
    .reverse()
    .map((i) => {
      const c = st.cars[i];
      const f = focus.includes(i);
      return {
        name: c.driver,
        color: teamColor(c),
        width: f ? 2.5 : 1,
        opacity: f ? 1 : 0.35,
        pts: [[0, 0] as [number, number], ...c.laps.map((l) => [l.lap, l.lap * ref - l.raceTime] as [number, number])],
      };
    });
  const ys = series.flatMap((s) => s.pts.map((p) => p![1]));
  const yMin = Math.max(-200, Math.min(...ys, -5));
  const yMax = Math.max(...ys, 5);
  return (
    <div>
      <Legend items={focus.map((i) => ({ name: st.cars[i].driver, color: teamColor(st.cars[i]) }))} />
      <LineChart series={series} xRange={[0, tr.laps]} yRange={[yMin, yMax]} bands={neutralBands(st)} yFmt={(v) => `${v.toFixed(0)}s`} yLabel={`vs ${ref.toFixed(1)}s/lap`} zeroLine />
      <p className="hint">
        Race history: time ahead (+) / behind (−) a car lapping at the leader's median pace. Pit stops show as drops, degradation as downward slope;
        cars converging = a gap closing. Highlighted = you + selected rival.
      </p>
    </div>
  );
}

export function GapTrace({ st, me, rival, laps = 4 }: { st: SimState; me: number; rival: number | null; laps?: number }) {
  const tr = getTrack(st.cfg.trackId);
  if (rival === null || rival === me) return <p className="hint">Select a rival in the timing tower to compare.</p>;
  const a = st.cars[me];
  const b = st.cars[rival];
  const n = tr.nSeg;
  const pEnd = Math.min(a.progress, b.progress);
  const pStart = Math.max(1, pEnd - laps * n);
  const pts: [number, number][] = [];
  for (let p = pStart; p <= pEnd; p++) pts.push([p / n, a.cross[p] - b.cross[p]]);
  if (pts.length < 2) return <p className="hint">Not enough timing data yet.</p>;
  const ys = pts.map((q) => q[1]);
  const span = Math.max(1, Math.max(...ys) - Math.min(...ys));
  const vlines = [];
  for (let p = Math.ceil(pStart / n) * n; p <= pEnd; p += n) vlines.push({ x: p / n, label: `L${p / n}`, color: '#777' });
  // annotate per-mini-sector gain/loss over the window
  const segDelta = new Array(n).fill(0);
  for (let p = pStart + 1; p <= pEnd; p++) segDelta[(p - 1) % n] += a.cross[p] - a.cross[p - 1] - (b.cross[p] - b.cross[p - 1]);
  const lapsN = (pEnd - pStart) / n;
  return (
    <div>
      <Legend items={[{ name: `${a.driver} behind ${b.driver} (+) / ahead (−)`, color: teamColor(a) }]} />
      <LineChart
        series={[{ name: 'gap', color: teamColor(a), pts }]}
        xRange={[pStart / n, pEnd / n]}
        yRange={[Math.min(...ys) - span * 0.15, Math.max(...ys) + span * 0.15]}
        xTicks={vlines.map((v) => v.x)}
        xFmt={() => ''}
        vlines={vlines}
        yFmt={(v) => v.toFixed(2)}
        yLabel="gap (s)"
        height={200}
      />
      <div className="seg-strip">
        {tr.segs.map((s, i) => {
          const d = segDelta[i] / Math.max(1, lapsN);
          return (
            <div key={i} className={`seg-cell ${d < -0.01 ? 'gain' : d > 0.01 ? 'loss' : ''}`} title={`${s.name}: ${fmtDelta(d)} s/lap`}>
              <div className="nm">{s.name}</div>
              <div>{fmtDelta(d)}</div>
            </div>
          );
        })}
      </div>
      <p className="hint">
        Gap at every timing loop over the last {laps} laps, then average time gained (green) / lost (red) per mini-sector vs {b.driver}. Losing in fast
        corners while gaining on straights is the signature of dirty air + tow / Overtake Mode.
      </p>
    </div>
  );
}

export function MiniSectorTable({ st, me, rival }: { st: SimState; me: number; rival: number | null }) {
  const tr = getTrack(st.cfg.trackId);
  const a = st.cars[me];
  const b = rival !== null ? st.cars[rival] : null;
  const la = a.laps.at(-1);
  const lb = b?.laps.at(-1);
  const bs = bestSectors(st);
  const clean = (l: typeof la) => !!l && !l.pitIn && !l.pitOut && l.flag === 'green' && l.lap > 1;
  type Row = { name: string; segs: (number | undefined)[]; sectors?: number[]; mine?: boolean; car?: number; colour: boolean };
  const rows: Row[] = [
    { name: `${a.driver} last`, segs: la?.segs ?? [], sectors: la?.sectors, mine: true, car: a.idx, colour: clean(la) },
    { name: `${a.driver} best`, segs: a.bestSegs, sectors: bs.perCar[a.idx], car: a.idx, colour: true },
  ];
  if (b) rows.push({ name: `${b.driver} last`, segs: lb?.segs ?? [], sectors: lb?.sectors, car: b.idx, colour: clean(lb) }, { name: `${b.driver} best`, segs: b.bestSegs, sectors: bs.perCar[b.idx], car: b.idx, colour: true });
  rows.push({ name: 'Race best', segs: st.bestSegs, sectors: bs.overall, colour: true });
  const segCls = (r: Row, i: number) => {
    if (!r.colour) return 't-none';
    const personal = r.car !== undefined ? st.cars[r.car].bestSegs[i] : st.bestSegs[i];
    return `t-${timingColor(r.segs[i], st.bestSegs[i], personal)}`;
  };
  const secCls = (r: Row, k: number) => {
    if (!r.colour || !r.sectors) return 't-none';
    const personal = r.car !== undefined ? bs.perCar[r.car][k] : bs.overall[k];
    return `t-${timingColor(r.sectors[k], bs.overall[k], personal)}`;
  };
  return (
    <div className="minis">
      <table>
        <thead>
          <tr>
            <th></th>
            {tr.segs.map((s, i) => (
              <th key={i} className={`sec${s.sector}`} title={s.name}>
                {s.name.replace('Run to ', '→').replace('Pit straight', 'Str').replace('Exit to line', 'Exit').replace('Lakeside', 'Lake')}
              </th>
            ))}
            <th>S1</th>
            <th>S2</th>
            <th>S3</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className={r.mine ? 'mine' : ''}>
              <td className="drv">{r.name}</td>
              {tr.segs.map((_, i) => (
                <td key={i} className={`num cell ${segCls(r, i)}`}>
                  {r.segs[i] !== undefined && isFinite(r.segs[i]!) ? r.segs[i]!.toFixed(2) : '—'}
                </td>
              ))}
              {[0, 1, 2].map((k) => (
                <td key={k} className={`num cell ${secCls(r, k)}`}>{r.sectors && isFinite(r.sectors[k]) ? r.sectors[k].toFixed(3) : ''}</td>
              ))}
            </tr>
          ))}
          {la && lb && (
            <tr className="delta">
              <td className="drv">Δ last laps</td>
              {tr.segs.map((_, i) => {
                const d = la.segs[i] - lb.segs[i];
                return (
                  <td key={i} className={`num ${d < 0 ? 'gain' : 'loss'}`}>
                    {fmtDelta(d)}
                  </td>
                );
              })}
              {[0, 1, 2].map((k) => {
                const d = la.sectors[k] - lb.sectors[k];
                return (
                  <td key={k} className={`num ${d < 0 ? 'gain' : 'loss'}`}>
                    {fmtDelta(d)}
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
      <p className="hint">
        Mini-sector and sector times (s), coloured as on the live timing screens: <b className="purple">purple</b> = fastest of anyone in the race,{' '}
        <b className="green">green</b> = that driver's personal best, <b style={{ color: 'var(--yellow)' }}>yellow</b> = slower. In/out laps and SC/VSC laps aren't
        coloured. For every driver live, use <b>Sectors</b> in the timing tower.
      </p>
    </div>
  );
}

export function StintChart({ st }: { st: SimState }) {
  const tr = getTrack(st.cfg.trackId);
  const order = classify(st);
  const rowH = 15;
  const m = { l: 44, r: 10, t: 6 };
  const H = m.t + order.length * rowH + 18;
  const sx = (lap: number) => m.l + ((lap - 1) / tr.laps) * (W - m.l - m.r);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart">
        {order.map((idx, r) => {
          const c = st.cars[idx];
          const y = m.t + r * rowH;
          const curLap = c.laps.length + 1;
          return (
            <g key={idx}>
              <text x={m.l - 6} y={y + 10} className={`tick ${st.humans.includes(idx) ? 'mine-lbl' : ''}`} textAnchor="end">
                {c.driver}
              </text>
              {c.stints.map((s, k) => {
                const end = s.endLap ?? (c.status === 'running' ? Math.min(curLap, tr.laps) : c.laps.length);
                const spec = COMPOUNDS[s.compound];
                return (
                  <g key={k}>
                    <rect x={sx(s.startLap)} y={y + 2} width={Math.max(2, sx(end + 1) - sx(s.startLap) - 1)} height={rowH - 4} fill={spec.color} opacity={s.endLap ? 0.85 : 0.55} rx={2} />
                    <text x={sx(s.startLap) + 3} y={y + 10.5} className="stint-lbl">
                      {s.compound}
                      {s.startAge ? '*' : ''} {end - s.startLap + 1}
                    </text>
                  </g>
                );
              })}
              {c.status === 'dnf' && <text x={sx(c.laps.length + 1) + 4} y={y + 10} className="tick">DNF</text>}
            </g>
          );
        })}
        {niceTicks(1, tr.laps, 12).map((v) => (
          <text key={v} x={sx(v)} y={H - 4} className="tick" textAnchor="middle">
            {v}
          </text>
        ))}
      </svg>
      <p className="hint">Tyre stints in race order (number = laps on the set, * = used set). Shows who has stopped, who's extending, and the offset strategies.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Degradation analysis: fuel-corrected lap times with a fitted line per stint (the strategist's deg read)

export function DegChart({ st, cars }: { st: SimState; cars: number[] }) {
  const tr = getTrack(st.cfg.trackId);
  const fits = cars.map((i) => ({ c: st.cars[i], stints: fitAllStints(st, st.cars[i]) }));
  const ys = fits.flatMap((f) => f.stints.flatMap((s) => s.points.filter((p) => p.cls !== 'excluded').map((p) => p.corr)));
  const sorted = [...ys].sort((a, b) => a - b);
  const lo = sorted.length ? sorted[Math.floor(sorted.length * 0.03)] : 80;
  const hi = sorted.length ? sorted[Math.floor(sorted.length * 0.97)] : 84;
  const y0 = Math.floor((lo - 0.4) * 4) / 4;
  const y1 = Math.max(y0 + 2, Math.ceil((hi + 0.4) * 4) / 4);
  const H = 260;
  const m = { l: 56, r: 12, t: 10, b: 24 };
  const sx = (x: number) => m.l + ((x - 1) / (tr.laps - 1)) * (W - m.l - m.r);
  const sy = (y: number) => m.t + (1 - (y - y0) / (y1 - y0)) * (H - m.t - m.b);
  const clampY = (y: number) => Math.max(y0, Math.min(y1, y));
  const yt = niceTicks(y0, y1, 5);
  return (
    <div>
      <Legend items={fits.map((f) => ({ name: f.c.driver, color: teamColor(f.c) }))} />
      <svg viewBox={`0 0 ${W} ${H}`} className="chart">
        {neutralBands(st)?.map((b, i) => (
          <rect key={i} x={sx(b.x0)} y={m.t} width={Math.max(1, sx(b.x1) - sx(b.x0))} height={H - m.t - m.b} fill={b.color} />
        ))}
        {yt.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={m.l - 6} y={sy(v) + 3} className="tick" textAnchor="end">
              {fmtLap(v)}
            </text>
          </g>
        ))}
        {niceTicks(1, tr.laps, 10).map((v) => (
          <text key={v} x={sx(v)} y={H - 8} className="tick" textAnchor="middle">
            {v}
          </text>
        ))}
        {fits.map(({ c, stints }) => {
          const col = teamColor(c);
          return (
            <g key={c.idx}>
              {stints.map((s, si) => {
                const pts = s.points.filter((p) => p.cls !== 'excluded');
                const first = s.points.find((p) => p.cls !== 'excluded') ?? s.points[0];
                const last = s.points[s.points.length - 1];
                const line = first && last && isFinite(s.intercept) && last.lap > first.lap;
                const yA = s.intercept + s.slope * (first?.age ?? 0);
                const yB = s.intercept + s.slope * (last?.age ?? 0);
                return (
                  <g key={si}>
                    {pts.map((p) => (
                      <circle
                        key={p.lap}
                        cx={sx(p.lap)}
                        cy={sy(clampY(p.corr))}
                        r={3}
                        fill={p.cls === 'clean' ? col : 'none'}
                        stroke={col}
                        strokeWidth={1.2}
                        opacity={0.9}
                      >
                        <title>{`${c.driver} L${p.lap} ${COMPOUNDS[s.compound].name} age ${p.age}: ${fmtLap(p.time)} raw, ${fmtLap(p.corr)} corrected${p.why ? ` (${p.why})` : ''}`}</title>
                      </circle>
                    ))}
                    {line && (
                      <>
                        <line x1={sx(first.lap)} x2={sx(last.lap)} y1={sy(clampY(yA))} y2={sy(clampY(yB))} stroke={col} strokeWidth={2} strokeDasharray={s.n < 3 ? '4 3' : undefined} />
                        <text x={sx(last.lap) + 3} y={sy(clampY(yB)) - 4} className="mk-lbl" fill={col}>
                          {s.compound} {s.slope >= 0 ? '+' : ''}
                          {s.slope.toFixed(3)}±{s.slopeSD.toFixed(3)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
        <text x={12} y={H / 2} transform={`rotate(-90 12 ${H / 2})`} className="tick" textAnchor="middle">
          corrected lap time
        </text>
      </svg>
      <p className="hint">
        Each dot is a lap time with the expected fuel burn ({(tr.fuelEffect * (tr.raceFuel / tr.laps)).toFixed(3)} s/lap), track evolution and visible
        lift-and-coast removed, so what's left is mostly tyre. Filled = clean lap, hollow = in dirty air (not used in the fit); in/out laps, SC/VSC and
        restarts are dropped. The line is the fitted deg per lap of tyre age (s/lap ±1σ), blended with the compound's usual deg; dashed = too few clean
        laps, prior only. Click cars in the tower to compare.
      </p>
    </div>
  );
}
