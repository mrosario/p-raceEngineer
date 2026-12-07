import { teamById } from '../sim/data/grid2026';
import { COMPOUNDS } from '../sim/tyres';
import type { CarState, Compound } from '../sim/types';

export const teamColor = (c: CarState) => teamById(c.team).color;

export function fmtLap(t: number | undefined | null): string {
  if (t === undefined || t === null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
}

export function fmtGap(g: number, plus = true): string {
  if (!isFinite(g)) return '—';
  return `${plus && g >= 0 ? '+' : ''}${g.toFixed(Math.abs(g) < 100 ? 3 : 1)}`;
}

export function fmtDelta(d: number): string {
  if (!isFinite(d)) return '—';
  return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(3)}`;
}

export function fmtClock(t: number): string {
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function Tyre({ c, size = 18, age }: { c: Compound; size?: number; age?: number }) {
  const spec = COMPOUNDS[c];
  return (
    <span className="tyre" style={{ width: size, height: size, borderColor: spec.color, color: spec.color, fontSize: size * 0.55 }}>
      {c}
      {age !== undefined && <sub>{age}</sub>}
    </span>
  );
}

/** blue (cold) → green (in window) → red (hot) */
export function tempColor(T: number, lo: number, hi: number): string {
  if (T < lo) {
    const k = Math.min(1, (lo - T) / 25);
    return `hsl(${200 + 20 * k}, 80%, ${55 - 10 * k}%)`;
  }
  if (T > hi) {
    const k = Math.min(1, (T - hi) / 15);
    return `hsl(${30 - 30 * k}, 90%, ${55 - 5 * k}%)`;
  }
  return 'hsl(130, 60%, 45%)';
}
