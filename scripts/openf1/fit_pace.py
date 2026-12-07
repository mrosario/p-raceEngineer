"""Least-squares fit of race lap times: lap = driver + fuel/evolution*lap + compound offset + deg[compound]*tyre_age."""
import json, statistics as S
from datetime import datetime
D = 'data/openf1/aus2026/'
L = lambda n: json.load(open(D + n + '.json'))
ts = lambda s: datetime.fromisoformat(s).timestamp()
drv = {d['driver_number']: d['name_acronym'] for d in L('drivers')}
laps = sorted(L('laps'), key=lambda x: (x['driver_number'], x['lap_number']))
stints = L('stints')
# neutralised windows from race control
vsc, start = [], None
for r in sorted(L('race_control'), key=lambda r: r['date']):
    m = r['message'] or ''
    if 'DEPLOYED' in m and 'SAFETY' in m: start = ts(r['date'])
    if ('ENDING' in m or 'IN THIS LAP' in m) and start: vsc.append((start, ts(r['date']) + 25)); start = None

rows = []
for n in drv:
    mine = [x for x in laps if x['driver_number'] == n]
    comps = [s for s in sorted(stints, key=lambda s: s['stint_number']) if s['driver_number'] == n]
    stint_i, age = 0, comps[0]['tyre_age_at_start'] if comps else 0
    for i, x in enumerate(mine):
        if x['is_pit_out_lap'] and x['lap_number'] > 1:
            stint_i += 1; age = comps[stint_i]['tyre_age_at_start'] if stint_i < len(comps) else 0
        age += 1
        if stint_i >= len(comps) or not x['lap_duration'] or not x['date_start']: continue
        nxt = mine[i + 1] if i + 1 < len(mine) else None
        t0 = ts(x['date_start']); t1 = t0 + x['lap_duration']
        bad = x['lap_number'] <= 1 or x['is_pit_out_lap'] or (nxt and nxt['is_pit_out_lap']) or any(a < t1 and b > t0 for a, b in vsc)
        if bad: continue
        rows.append(dict(n=n, lap=x['lap_number'], t=x['lap_duration'], c=comps[stint_i]['compound'][0], age=age))
# drop traffic / mistakes: > driver median + 1.2s
med = {n: S.median([r['t'] for r in rows if r['n'] == n]) for n in drv if any(r['n'] == n for r in rows)}
rows = [r for r in rows if r['t'] < med[r['n']] + 1.2]
ds = sorted({r['n'] for r in rows}); cs = ['S', 'M', 'H']
names = [f'd{drv[d]}' for d in ds] + ['lap', 'offS', 'offH', 'degS', 'degM', 'degH']  # M offset = 0 reference
def feat(r):
    v = [1.0 if r['n'] == d else 0.0 for d in ds] + [r['lap'], r['c'] == 'S', r['c'] == 'H']
    v += [r['age'] if r['c'] == k else 0 for k in cs]
    return [float(a) for a in v]
X = [feat(r) for r in rows]; y = [r['t'] for r in rows]
k = len(names)
A = [[sum(X[i][a] * X[i][b] for i in range(len(X))) for b in range(k)] for a in range(k)]
bvec = [sum(X[i][a] * y[i] for i in range(len(X))) for a in range(k)]
for a in range(k): A[a][a] += 1e-6
# gaussian elimination
M = [A[i] + [bvec[i]] for i in range(k)]
for c in range(k):
    p = max(range(c, k), key=lambda r: abs(M[r][c])); M[c], M[p] = M[p], M[c]
    for r in range(k):
        if r != c:
            f = M[r][c] / M[c][c]; M[r] = [a - f * b for a, b in zip(M[r], M[c])]
coef = {names[i]: M[i][k] / M[i][i] for i in range(k)}
res = [y[i] - sum(X[i][j] * coef[names[j]] for j in range(k)) for i in range(len(X))]
print(f'laps used {len(rows)}  residual sd {S.pstdev(res):.3f}')
for key in ['lap', 'offS', 'offH', 'degS', 'degM', 'degH']: print(f'{key:5s} {coef[key]:+.4f}')
base = min(coef[f'd{drv[d]}'] for d in ds)
print('driver pace (s/lap vs best, medium-equivalent, lap 0):')
for d in sorted(ds, key=lambda d: coef[f'd{drv[d]}']): print(f'  {drv[d]} {coef[f"d{drv[d]}"] - base:+.3f}  (n={sum(1 for r in rows if r["n"] == d)})')
print('ref medium lap at lap 0 for best driver', round(base, 3))
json.dump({k2: v for k2, v in coef.items()}, open(D + 'pace_fit.json', 'w'), indent=1)
