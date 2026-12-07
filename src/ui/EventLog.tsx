import { useState } from 'react';
import type { SimState } from '../sim/types';

type Filter = 'all' | 'mine' | 'rc';

export function EventLog({ st }: { st: SimState }) {
  const [f, setF] = useState<Filter>('mine');
  const evs = st.events
    .filter((e) => {
      if (f === 'all') return true;
      if (f === 'rc') return e.kind === 'flag' || e.kind === 'dnf' || e.kind === 'fastest' || e.kind === 'steward';
      return e.kind === 'radio' || e.kind === 'engineer' || e.kind === 'flag' || (e.car !== undefined && st.humans.includes(e.car));
    })
    .slice(-120)
    .reverse();
  return (
    <div className="panel log">
      <div className="panel-head">
        <span className="panel-title">Radio &amp; race control</span>
        <div className="seg-toggle">
          <button className={f === 'mine' ? 'on' : ''} onClick={() => setF('mine')}>My car</button>
          <button className={f === 'rc' ? 'on' : ''} onClick={() => setF('rc')}>Race control</button>
          <button className={f === 'all' ? 'on' : ''} onClick={() => setF('all')}>All</button>
        </div>
      </div>
      <div className="log-body">
        {evs.map((e, i) => (
          <div key={i} className={`ev ev-${e.kind} ${e.important ? 'imp' : ''}`}>
            <span className="lap">L{e.lap}</span>
            {e.text}
          </div>
        ))}
      </div>
    </div>
  );
}
