"""Score a completed browser run, rejecting partial or unmatched case lists."""
from pathlib import Path
import csv
import json
import math

root = Path('../v4inputs')
manifest = json.loads((root/'manifest.json').read_text())
rows = json.loads((root/'results.json').read_text())
if len(rows) != 80 or len(manifest) != 80 or len({r['digest'] for r in rows}) != 80:
    raise ValueError('Expected 80 distinct images')
for r, m in zip(rows, manifest):
    if any(r[k] != v for k, v in m.items()):
        raise ValueError('Manifest mismatch')
    if any(type(r[k]) is not bool for k in ('positive', 'marked', 'extra')) or (r['extra'] and not r['marked']):
        raise ValueError('Invalid output flags')
    d = r['dice']
    if r['positive']:
        if not 0 <= d <= 1 or (d and not r['marked']):
            raise ValueError('Invalid overlap')
    elif d is not None:
        raise ValueError('Unexpected control mask')

cases = [r for r in rows if r['positive']]
controls = [r for r in rows if not r['positive']]
if len(cases) != 40:
    raise ValueError('Expected 40 cases and 40 controls')

def wilson(k, n):
    z = 1.959964
    mid = k + z*z/2
    delta = z*math.sqrt(k*(1-k/n)+z*z/4)
    return [round(max(0, mid-delta)/(n+z*z), 4), round((mid+delta)/(n+z*z), 4)]

for v in ('v3', 'v4'):
    def hit(r):
        return r['marked'] and (v == 'v4' or not r['extra'])
    tp = sum(map(hit, cases))
    fp = sum(map(hit, controls))
    overlaps = [r['dice'] if hit(r) else 0 for r in cases]
    print(v, 'marked', tp, wilson(tp, 40), 'missed', 40-tp, 'control marks', fp,
          wilson(fp, 40), 'mean Dice', round(sum(overlaps)/40, 4),
          'Dice >= 0.5', sum(d >= .5 for d in overlaps))
    for r in rows:
        r[v] = hit(r)
with (root/'paired.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=['digest', 'positive', 'v3', 'v4', 'dice'], extrasaction='ignore')
    writer.writeheader()
    writer.writerows(rows)
