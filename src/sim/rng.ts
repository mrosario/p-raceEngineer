// Small seedable PRNG (mulberry32). State is a plain object so the whole sim can be cloned.
export interface Rng {
  s: number;
}

export function rand(r: Rng): number {
  r.s = (r.s + 0x6d2b79f5) | 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function normal(r: Rng, mean = 0, sd = 1): number {
  const u = Math.max(1e-9, rand(r));
  const v = rand(r);
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function uniform(r: Rng, a: number, b: number): number {
  return a + (b - a) * rand(r);
}

export function chance(r: Rng, p: number): boolean {
  return rand(r) < p;
}

export function pick<T>(r: Rng, arr: T[]): T {
  return arr[Math.floor(rand(r) * arr.length)];
}

/** Order-independent random number in [0,1) from integer keys (used so incidents are identical across what-if options). */
export function hash01(...keys: number[]): number {
  let h = 0x811c9dc5;
  for (const k of keys) {
    h = Math.imul(h ^ (k | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}
