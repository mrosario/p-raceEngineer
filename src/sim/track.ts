import { australia } from './data/australia';
import type { Pt, Segment, Track, TrackDef } from './types';

const KIND_W = {
  //            grip  power aero  wear
  straight: [0.12, 1.0, 0.05, 0.15],
  fast: [0.9, 0.45, 1.0, 1.2],
  medium: [1.0, 0.2, 0.6, 1.0],
  slow: [1.0, 0.1, 0.3, 0.9],
} as const;

function build(def: TrackDef): Track {
  const raw = def.segments.map((s) => s.time ?? s.length / (s.speed / 3.6));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const sums = [0, 0, 0, 0];
  def.segments.forEach((s, i) => KIND_W[s.kind].forEach((w, k) => (sums[k] += w * raw[i])));
  const wearPerS = def.segments.map((s) => KIND_W[s.kind][3]);
  const meanWear = sums[3] / rawSum;
  let dist = 0;
  const segs: Segment[] = def.segments.map((s, i) => {
    const w = KIND_W[s.kind];
    const seg: Segment = {
      ...s,
      index: i,
      refTime: (raw[i] / rawSum) * def.refLap,
      timeShare: raw[i] / rawSum,
      gripW: (w[0] * raw[i]) / sums[0],
      powerW: (w[1] * raw[i]) / sums[1],
      aeroW: (w[2] * raw[i]) / sums[2],
      wearW: (w[3] * raw[i]) / sums[3],
      heat: Math.max(-1, Math.min(1, (wearPerS[i] - meanWear) / 0.6)),
      startDist: dist,
    };
    dist += s.length;
    return seg;
  });
  return { ...def, segs, nSeg: segs.length };
}

const TRACKS: Record<string, Track> = { aus: build(australia) };
export const TRACK_LIST = Object.values(TRACKS);
export const getTrack = (id: string): Track => TRACKS[id];

// ---------------------------------------------------------------------------------------------
// Map geometry: a smooth closed curve through the waypoints, split by mini-sector.

export interface TrackGeometry {
  /** dense points per segment, each including its start point and the next segment's start */
  segPts: Pt[][];
  segCum: number[][];
  pitPts: Pt[];
  pitCum: number[];
  outline: Pt[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

function catmull(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

function cumulative(pts: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
}

function spline(pts: Pt[], closed: boolean, steps = 8): Pt[] {
  const n = pts.length;
  const get = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: Pt[] = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    for (let k = 0; k < steps; k++) out.push(catmull(get(i - 1), get(i), get(i + 1), get(i + 2), k / steps));
  }
  out.push(closed ? pts[0] : pts[n - 1]);
  return out;
}

const geoCache: Record<string, TrackGeometry> = {};

export function getGeometry(track: Track): TrackGeometry {
  if (geoCache[track.id]) return geoCache[track.id];
  const way: Pt[] = [];
  const startIdx: number[] = [];
  for (const s of track.segs) {
    startIdx.push(way.length);
    way.push(...s.path);
  }
  const steps = 8;
  const dense = spline(way, true, steps);
  const segPts: Pt[][] = track.segs.map((_, i) => {
    const a = startIdx[i] * steps;
    const b = (i + 1 < track.nSeg ? startIdx[i + 1] : way.length) * steps;
    return dense.slice(a, b + 1);
  });
  const pitPts = spline(track.pitPath, false, 8);
  const xs = dense.map((p) => p[0]);
  const ys = dense.map((p) => p[1]);
  const geo: TrackGeometry = {
    segPts,
    segCum: segPts.map(cumulative),
    pitPts,
    pitCum: cumulative(pitPts),
    outline: dense,
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
  };
  geoCache[track.id] = geo;
  return geo;
}

function along(pts: Pt[], cum: number[], frac: number): Pt {
  const L = cum[cum.length - 1];
  const d = Math.max(0, Math.min(1, frac)) * L;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const seg = cum[i] - cum[i - 1] || 1;
  const k = (d - cum[i - 1]) / seg;
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
}

export function pointOnTrack(geo: TrackGeometry, seg: number, frac: number): Pt {
  return along(geo.segPts[seg], geo.segCum[seg], frac);
}

export function pointOnPit(geo: TrackGeometry, frac: number): Pt {
  return along(geo.pitPts, geo.pitCum, frac);
}
