"""Build a distance-indexed trace (x, y, speed, throttle, brake) for one lap from OpenF1 location + car_data."""
import json, sys
from datetime import datetime

D = 'data/openf1/aus2026/'
def ts(s): return datetime.fromisoformat(s).timestamp()

def trace(t0, dur, loc_file='loc_rus_l40.json', car_file='car_rus_l40.json'):
    loc = [p for p in json.load(open(D + loc_file)) if t0 - 1 <= ts(p['date']) <= t0 + dur + 1]
    car = [p for p in json.load(open(D + car_file)) if t0 <= ts(p['date']) <= t0 + dur]
    # distance from speed integration
    out, dist = [], 0.0
    prev = None
    for p in car:
        t = ts(p['date']) - t0
        if prev: dist += (p['speed'] + prev[1]) / 2 / 3.6 * (t - prev[0])
        prev = (t, p['speed'])
        # nearest location sample in time
        lp = min(loc, key=lambda q: abs(ts(q['date']) - t0 - t))
        out.append(dict(t=t, d=dist, v=p['speed'], thr=p['throttle'], brk=p['brake'], x=lp['x'], y=lp['y'], gear=p['n_gear']))
    return out

if __name__ == '__main__':
    t0 = ts('2026-03-08T04:58:52.749000+00:00'); dur = 82.738
    tr = trace(t0, dur)
    print('samples', len(tr), 'distance', round(tr[-1]['d']))
    for i, p in enumerate(tr):
        if i % 3 == 0: print(f"{p['t']:6.1f}s {p['d']:6.0f}m {p['v']:4d}km/h thr{p['thr']:4d} brk{p['brk']:4d} g{p['gear']} ({p['x']},{p['y']})")
