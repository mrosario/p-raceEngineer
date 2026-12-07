import { useMemo, useRef, useState } from 'react';
import { bestSet, chooseCompound } from '../sim/ai';
import { classify, currentLap, expectedPitLoss, physicalGapBehind, raceGap } from '../sim/engine';
import { estimateTyres, isOwnTeam } from '../sim/estimate';
import { pitWindow, projectCar, undercutMatrix } from '../sim/predict';
import { pendingTime, WING_CHANGE } from '../sim/stewards';
import { getTrack } from '../sim/track';
import { COMPOUNDS, maxWear } from '../sim/tyres';
import type { Compound, SimState } from '../sim/types';
import type { WhatIfOption, WhatIfResult } from '../sim/whatif';
import { Tyre, fmtGap, teamColor } from './fmt';

export type StrategyTab = 'window' | 'rejoin' | 'undercut' | 'whatif' | 'rivals';
export const STRATEGY_TABS: [StrategyTab, string][] = [
  ['window', 'Pit window'],
  ['rejoin', 'Box now?'],
  ['undercut', 'Undercut'],
  ['whatif', 'What-if sim'],
  ['rivals', 'Rival tyres'],
];

interface StrategyProps {
  st: SimState;
  me: number;
  rival: number | null;
  setPaused: (p: boolean) => void;
}

/** Strategy as its own panel with its own tabs (wide screens). */
export function StrategyPanel(props: StrategyProps) {
  const [tab, setTab] = useState<StrategyTab>('window');
  return (
    <div className="panel strategy">
      <div className="panel-head">
        <span className="panel-title">Strategy</span>
        <div className="tabs">
          {STRATEGY_TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <StrategyBody {...props} tab={tab} />
    </div>
  );
}

export function StrategyBody({ st, me, rival, setPaused, tab }: StrategyProps & { tab: StrategyTab }) {
  return (
    <div className="strategy-body">
      {tab === 'window' && <PitWindowView st={st} me={me} />}
      {tab === 'rejoin' && <RejoinView st={st} me={me} />}
      {tab === 'undercut' && <UndercutView st={st} me={me} rival={rival} />}
      {tab === 'whatif' && <WhatIfView st={st} me={me} setPaused={setPaused} />}
      {tab === 'rivals' && <RivalsView st={st} me={me} />}
    </div>
  );
}

function CompoundPicker({ value, onChange, st, me }: { value: Compound; onChange: (c: Compound) => void; st: SimState; me: number }) {
  const c = st.cars[me];
  return (
    <span className="seg-toggle">
      {(['S', 'M', 'H'] as Compound[]).map((k) => (
        <button key={k} disabled={!bestSet(c, k)} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          <Tyre c={k} size={16} />
        </button>
      ))}
    </span>
  );
}

function useDefaultCompound(st: SimState, me: number): Compound {
  const c = st.cars[me];
  const tr = getTrack(st.cfg.trackId);
  return chooseCompound(c, tr.laps - currentLap(st, c), undefined, false);
}

function PitWindowView({ st, me }: { st: SimState; me: number }) {
  const def = useDefaultCompound(st, me);
  const [comp, setComp] = useState<Compound | null>(null);
  const k = comp ?? def;
  const c = st.cars[me];
  const lapKey = Math.floor(c.progress / 4);
  const rows = useMemo(() => pitWindow(st, me, 10, k), [lapKey, k, st, me]);
  const loss = expectedPitLoss(st, c);
  const tr = getTrack(st.cfg.trackId);
  const myPos = classify(st).indexOf(me) + 1;
  // projected free-air lap times: stay out vs fresh tyres
  const stay = useMemo(() => projectCar(st, c, 8), [lapKey, st, c]);
  const fresh = useMemo(() => projectCar(st, c, 9, 1, k).slice(2), [lapKey, k, st, c]);
  return (
    <div>
      <div className="row-between">
        <span>
          Box for <CompoundPicker value={k} onChange={setComp} st={st} me={me} /> · pit loss now <b>{loss.toFixed(1)}s</b>
          {st.flag !== 'green' && <b className="ot"> ({st.flag.toUpperCase()} — cheap stop!)</b>}
          {pendingTime(c) > 0 && <b className="warn"> +{pendingTime(c)}s penalty</b>}
          {c.wingChange && c.damage.wing > 0 && <b className="warn"> +{WING_CHANGE.mean}s nose</b>}
        </span>
        <span className="dim">currently P{myPos}</span>
      </div>
      <table className="data">
        <thead>
          <tr>
            <th>Box end of lap</th>
            <th>Rejoin</th>
            <th>Car ahead</th>
            <th>Car behind</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.stopLap}>
              <td>L{r.stopLap}{r.stopLap === currentLap(st, c) ? ' (this lap)' : ''}</td>
              <td>
                <b>P{r.pos}</b> {r.pos > myPos ? <span className="loss">▼{r.pos - myPos}</span> : r.pos < myPos ? <span className="gain">▲{myPos - r.pos}</span> : ''}
              </td>
              <td>{r.ahead ? `${r.ahead.driver} ${r.ahead.gap.toFixed(1)}s` : 'clear'}</td>
              <td>{r.behind ? `${r.behind.driver} ${r.behind.gap.toFixed(1)}s` : '—'}</td>
              <td>{r.traffic ? <span className="tag tag-traffic">TRAFFIC</span> : <span className="tag tag-free">free air</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="small">
        <b>Free-air pace projection</b> (s/lap): stay out on {COMPOUNDS[c.tyres.compound].name}s{' '}
        <span className="mono">{stay.slice(0, 6).map((x) => x.toFixed(2)).join('  ')}</span>
        <br />
        fresh {COMPOUNDS[k].name}s (after out-lap) <span className="mono">{fresh.slice(0, 6).map((x) => x.toFixed(2)).join('  ')}</span>
        <br />
        Fresh-tyre offset ≈ <b>{(stay[2] - fresh[0]).toFixed(2)} s/lap</b> — that's your undercut power per lap, before warm-up and traffic.
        {tr.laps - currentLap(st, c) > COMPOUNDS[k].life * 0.95 && <b className="warn"> {COMPOUNDS[k].name}s won't reach the flag from here — plan another stop.</b>}
      </div>
      <p className="hint">
        Assumes free air and no other stops; others' pace is projected from our estimate of their tyres (from lap times). Rejoin gaps are race gaps — check the "Box now?" tab for
        physical traffic (incl. lapped cars).
      </p>
    </div>
  );
}

function RejoinView({ st, me }: { st: SimState; me: number }) {
  const c = st.cars[me];
  const loss = expectedPitLoss(st, c);
  const rows = st.cars
    .filter((o) => o !== c && o.status === 'running')
    .map((o) => ({ o, d: physicalGapBehind(st, c, o) }))
    .filter((r): r is { o: typeof c; d: number } => r.d !== null)
    .map((r) => ({ ...r, rel: r.d - loss }))
    .filter((r) => Math.abs(r.rel) < 6)
    .sort((a, b) => a.rel - b.rel);
  return (
    <div>
      <p>
        If {c.driver} were in the pit lane right now he'd lose <b>{loss.toFixed(1)}s</b>. The cars currently {loss.toFixed(0)}s behind on the road are who he'd
        come out next to (the ghost on the map):
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Car</th>
            <th>On road vs. you after stop</th>
            <th>Race relation</th>
            <th>Tyres</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ o, rel }) => {
            const rg = raceGap(st, c, o);
            const rel2 = raceGap(st, o, c);
            const relation = rg.laps > 0 ? `${rg.laps} lap(s) down — blue flags` : rel2.laps > 0 ? 'lapping you' : 'same lap — racing';
            return (
              <tr key={o.idx} className={Math.abs(rel) < 1.5 ? 'hot' : ''}>
                <td>
                  <span className="teambar" style={{ background: teamColor(o) }} /> {o.driver}
                </td>
                <td>{rel < 0 ? `${(-rel).toFixed(1)}s ahead of you` : `${rel.toFixed(1)}s behind you`}</td>
                <td className="small">{relation}</td>
                <td>
                  <Tyre c={o.tyres.compound} age={o.tyres.age} />
                </td>
              </tr>
            );
          })}
          {!rows.length && (
            <tr>
              <td colSpan={4}>Clear air on rejoin.</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="hint">
        Coming out within ~1.5 s behind a same-lap car on older tyres usually means being held up (dirty air, no Overtake Mode on cold tyres). Coming out
        just ahead of a car on warm tyres means defending on your out-lap.
      </p>
    </div>
  );
}

function UndercutView({ st, me, rival }: { st: SimState; me: number; rival: number | null }) {
  const order = classify(st);
  const myPos = order.indexOf(me);
  const defRival = order[myPos - 1] ?? order[myPos + 1];
  const [sel, setSel] = useState<number | null>(null);
  const rv = sel ?? rival ?? defRival;
  const c = st.cars[me];
  const lapKey = Math.floor(c.progress / 4);
  const m = useMemo(() => (rv !== undefined && rv !== me ? undercutMatrix(st, me, rv, 7) : null), [lapKey, rv, st, me]);
  if (!m) return <p>Select a rival.</p>;
  const r = st.cars[rv];
  return (
    <div>
      <div className="row-between">
        <span>
          vs{' '}
          <select value={rv} onChange={(e) => setSel(Number(e.target.value))}>
            {order
              .filter((i) => i !== me && st.cars[i].status === 'running')
              .map((i) => (
                <option key={i} value={i}>
                  P{order.indexOf(i) + 1} {st.cars[i].driver}
                </option>
              ))}
          </select>{' '}
          now {isNaN(m.gap0) ? 'on a different lap' : m.gap0 > 0 ? `${m.gap0.toFixed(1)}s ahead of you` : `${(-m.gap0).toFixed(1)}s behind you`} on{' '}
          <Tyre c={r.tyres.compound} age={r.tyres.age} />
        </span>
      </div>
      <table className="matrix">
        <thead>
          <tr>
            <th>
              you ↓ / {r.driver} →
            </th>
            {m.laps.map((l) => (
              <th key={l}>L{l}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {m.grid.map((row, i) => (
            <tr key={i}>
              <th>L{m.laps[i]}</th>
              {row.map((g, j) => (
                <td key={j} style={{ background: g < 0 ? `rgba(46,204,113,${Math.min(0.75, 0.15 + -g / 6)})` : `rgba(229,72,77,${Math.min(0.75, 0.15 + g / 6)})` }}>
                  {g < 0 ? `+${(-g).toFixed(1)}` : `−${g.toFixed(1)}`}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Each cell: your position relative to {r.driver} once both have stopped (green = you're ahead by that much, red = behind). Rows = the lap you box,
        columns = the lap they box. Below the diagonal you stop first (undercut); above it you stay out longer (overcut). Free-air projection with
        mean stop times, your real tyre state and <b>our estimate</b> of {r.driver}'s tyres (see Rival tyres) — a wrong deg read, traffic and stop errors
        can all swing it.
      </p>
    </div>
  );
}

function WhatIfView({ st, me, setPaused }: { st: SimState; me: number; setPaused: (p: boolean) => void }) {
  const tr = getTrack(st.cfg.trackId);
  const c = st.cars[me];
  const lap = currentLap(st, c);
  const def = useDefaultCompound(st, me);
  const [comp, setComp] = useState<Compound | null>(null);
  const k = comp ?? def;
  const [from, setFrom] = useState(0);
  const [count, setCount] = useState(8);
  const [step, setStep] = useState(2);
  const [runs, setRuns] = useState(30);
  const [incidents, setIncidents] = useState(true);
  const [trueState, setTrueState] = useState(false);
  const [secondStop, setSecondStop] = useState<Compound | 'none'>('none');
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<{ lap: number; results: WhatIfResult[]; trueState: boolean } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const start = Math.max(lap + (c.seg >= tr.pitEntrySeg ? 1 : 0), lap + from);

  const run = () => {
    setPaused(true);
    const options: WhatIfOption[] = [{ label: 'AI strategist', stops: null }];
    const used = new Set(c.stints.map((s) => s.compound));
    if (used.size >= 2) options.push({ label: 'No more stops', stops: [] });
    for (let i = 0; i < count; i++) {
      const L = start + i * step;
      if (L >= tr.laps) break;
      const stops = [{ lap: L, compound: k }];
      let label = `Box L${L} → ${k}`;
      if (secondStop !== 'none') {
        const L2 = Math.round(L + (tr.laps - L) / 2);
        if (L2 < tr.laps - 1) {
          stops.push({ lap: L2, compound: secondStop });
          label += `, L${L2} → ${secondStop}`;
        }
      }
      options.push({ label, stops });
    }
    workerRef.current?.terminate();
    const w = new Worker(new URL('../sim/whatif.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    setBusy('starting…');
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setBusy(`${e.data.done}/${e.data.total} races`);
      else {
        setBusy(null);
        setRes({ lap, results: e.data.results, trueState });
        w.terminate();
      }
    };
    w.postMessage({ state: st, car: me, options, runs, incidents, trueState });
  };

  const nCars = st.cars.length;
  const best = res ? Math.min(...res.results.map((r) => r.meanPos).filter((x) => isFinite(x))) : 0;
  return (
    <div>
      <div className="whatif-form">
        <span>
          Box for <CompoundPicker value={k} onChange={setComp} st={st} me={me} />
        </span>
        <label>
          first option +<input type="number" min={0} max={20} value={from} onChange={(e) => setFrom(Number(e.target.value))} /> laps
        </label>
        <label>
          options <input type="number" min={1} max={12} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
        <label>
          every <input type="number" min={1} max={6} value={step} onChange={(e) => setStep(Number(e.target.value))} /> laps
        </label>
        <label>
          runs each <input type="number" min={5} max={200} value={runs} onChange={(e) => setRuns(Number(e.target.value))} />
        </label>
        <label>
          <input type="checkbox" checked={incidents} onChange={(e) => setIncidents(e.target.checked)} /> random SC/VSC & DNFs
        </label>
        <label title="Normally rivals' tyre wear is drawn from our estimate in each run. Tick to use their true (hidden) state instead.">
          <input type="checkbox" checked={trueState} onChange={(e) => setTrueState(e.target.checked)} /> true rival state (cheat)
        </label>
        <label>
          2nd stop{' '}
          <select value={secondStop} onChange={(e) => setSecondStop(e.target.value as Compound | 'none')}>
            <option value="none">none</option>
            <option value="S">Soft</option>
            <option value="M">Medium</option>
            <option value="H">Hard</option>
          </select>
        </label>
        <button className="primary" onClick={run} disabled={!!busy || c.status !== 'running'}>
          {busy ? `Simulating ${busy}` : 'Run Monte Carlo'}
        </button>
      </div>
      {res && (
        <div>
          <p className="small dim">
            From lap {res.lap}: each option replays the rest of the race {runs}× (same random seeds across options). Rivals use the AI strategist;
            their tyre wear is {res.trueState ? 'their TRUE state (cheat mode)' : 'drawn from our lap-time estimate, so the spread includes what we don\'t know'}.
          </p>
          <table className="data whatif">
            <thead>
              <tr>
                <th>Option</th>
                <th>Avg finish</th>
                <th>Finishing position distribution</th>
                <th>Gap to winner</th>
              </tr>
            </thead>
            <tbody>
              {res.results.map((r) => {
                const hist = new Array(nCars).fill(0);
                r.positions.forEach((p) => hist[p - 1]++);
                const lo = Math.max(0, Math.min(...r.positions, 22) - 1);
                const hi = Math.min(nCars, Math.max(...r.positions, 1));
                const mx = Math.max(...hist);
                return (
                  <tr key={r.label} className={r.meanPos === best ? 'best' : ''}>
                    <td>{r.label}</td>
                    <td>
                      <b>{isFinite(r.meanPos) ? `P${r.meanPos.toFixed(2)}` : '—'}</b>
                    </td>
                    <td>
                      <div className="hist">
                        {hist.slice(lo, hi).map((h, i) => (
                          <div key={i} title={`P${lo + i + 1}: ${h}`}>
                            <i style={{ height: `${(h / mx) * 100}%` }} />
                            <span>{lo + i + 1}</span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td>{isFinite(r.meanTime) ? `+${r.meanTime.toFixed(1)}s` : '—'}{r.dnf ? ` · ${r.dnf} DNF` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        This is the strategy software on a real pit wall: from the current race state, replay every option many times with random pace noise,
        mistakes, incidents and rival reactions, then compare outcomes. Turn incidents off to isolate pure pace/tyre effects.
      </p>
    </div>
  );
}

function RivalsView({ st, me }: { st: SimState; me: number }) {
  const tr = getTrack(st.cfg.trackId);
  const order = classify(st);
  const [reveal, setReveal] = useState(false);
  const lapKey = st.leaderLap;
  const ests = useMemo(() => new Map(st.cars.map((o) => [o.idx, o.status === 'running' ? estimateTyres(st, o) : null])), [lapKey, st]);
  return (
    <div>
      <div className="row-between">
        <span className="small">
          Rival wear, fuel and battery are hidden. Tyre life is <b>estimated from their lap times</b>: clean laps only, with fuel burn, track evolution
          and visible lift-and-coast removed. Ranges are ±1σ.
        </span>
        <label className="small nowrap">
          <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Reveal true values (debrief)
        </label>
      </div>
      <table className="data">
        <thead>
          <tr>
            <th>P</th>
            <th>Car</th>
            <th>Tyre</th>
            <th>Used</th>
            <th title="Fuel-corrected lap time lost per lap of tyre age, this stint">Deg s/lap</th>
            <th title="Clean laps in the fit / laps in the stint">Clean laps</th>
            <th>Est. life left</th>
            {reveal && <th className="truth">True life left</th>}
            <th>Needs to stop?</th>
            <th>Gap to you</th>
          </tr>
        </thead>
        <tbody>
          {order.map((i, k) => {
            const o = st.cars[i];
            if (o.status === 'dnf') return null;
            const own = isOwnTeam(st, o);
            const e = ests.get(i);
            const spec = COMPOUNDS[o.tyres.compound];
            const trueLeft = Math.max(0, Math.round((1 - maxWear(o.tyres)) * spec.life));
            const lapsToGo = tr.laps - currentLap(st, o);
            const used = new Set(o.stints.map((s) => s.compound));
            const lo = own || !e ? trueLeft : Math.round(e.lifeLo);
            const hi = own || !e ? trueLeft : Math.round(e.lifeHi);
            const needs = used.size < 2 ? 'yes (compound rule)' : hi < lapsToGo ? 'yes (tyre life)' : lo < lapsToGo ? 'probably' : 'no';
            const g = i === me ? null : raceGap(st, st.cars[me], o);
            const stintLaps = e ? e.stint.points.length : 0;
            return (
              <tr key={i} className={i === me ? 'mine' : ''}>
                <td>{k + 1}</td>
                <td>
                  <span className="teambar" style={{ background: teamColor(o) }} /> {o.driver}
                </td>
                <td>
                  <Tyre c={o.tyres.compound} age={o.tyres.age} />
                </td>
                <td>{[...used].join(' ')}</td>
                <td className="mono">
                  {e ? (
                    <span className={e.confidence === 'prior' ? 'dim' : ''} title={e.confidence === 'prior' ? 'Too few clean laps: showing the compound prior' : `raw fit ${isFinite(e.stint.rawSlope) ? e.stint.rawSlope.toFixed(3) : '—'}`}>
                      {e.stint.slope.toFixed(3)} ±{e.stint.slopeSD.toFixed(3)}
                    </span>
                  ) : '—'}
                </td>
                <td className="small">
                  {e ? `${e.stint.n}/${stintLaps}` : '—'} <span className={`conf conf-${e?.confidence}`}>{e?.confidence}</span>
                </td>
                <td>{own ? <span title="Our car: measured, not estimated">{trueLeft} laps (ours)</span> : lo === hi ? `~${lo} laps` : `${lo}–${hi} laps`}</td>
                {reveal && <td className="truth">{trueLeft} laps</td>}
                <td className={needs === 'no' ? 'dim' : ''}>{needs}</td>
                <td>{g ? (g.laps ? `${g.laps} lap` : fmtGap(g.gap)) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">
        Hard-tyre deg (~0.03 s/lap) is small next to ~0.3 s of lap-to-lap noise, so it takes 10+ clean laps to read it — and laps in dirty air don't count.
        Until then the estimate leans on the pre-race prior (what this compound usually does here). A car stuck in traffic is a car you can't read.
      </p>
    </div>
  );
}
