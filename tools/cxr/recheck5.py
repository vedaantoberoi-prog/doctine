"""Descriptive retest on the earlier 40 v4 positives. Never pool with new sites."""
from features5 import extract,root,np,json,hashlib
head=json.loads((root/'head5.json').read_text())
assert head['trainingSHA256']==hashlib.sha256((root/'train5.json').read_bytes()).hexdigest()
prior=json.loads((root/'v4inputs/results.json').read_text())
assert len(prior)==80
results=[]
for i,item in enumerate(prior):
 if not item['positive']:continue
 src,gt=np.fromfile(root/f'v4inputs/{i}.raw',dtype=np.uint8).reshape(2,1024,1024)
 row=extract(item['key'],src,gt>0)
 assert row['digest']==item['digest']
 x=row['x']
 row['v5']=bool(row['v4'] or (x[1]>=np.log1p(128) and np.dot(x,head['coef'])+head['bias']>=head['cutoff']))
 row['original']=item['marked']
 results.append(row)
 print(len(results),flush=True)
assert len(results)==40
(root/'recheck5.json').write_text(json.dumps(results))
for v in ('original','v4','v5'):
 print(v,sum(r[v] for r in results),sum(r[v] and r['dice']>=.5 for r in results),np.mean([r['dice'] if r[v] else 0 for r in results]))
