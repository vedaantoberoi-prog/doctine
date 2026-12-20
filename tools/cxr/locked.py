"""Final locked comparison. Patient/site overlap cannot be excluded."""
from accuracy import predict,root,Image,np,hashlib,json
from external import positives
from itertools import islice
def cases():
 yield from islice(positives(),28,52)
 for f in sorted(root.glob('MCUCXR_*_0.png'))[28:52]:
  yield f.stem,np.array(Image.open(f)),None
seen={r['sha256'] for f in ['external','holdout'] for r in json.loads((root/(f+'.json')).read_text())}
assert len(seen)==56
results=[]
for key,src,gt in cases():
 h,w=src.shape
 digest=hashlib.sha256(src.tobytes()).hexdigest()
 assert digest not in seen
 seen.add(digest)
 row={'cohort':'PTX' if gt is not None else 'NLM','case':key,'sha256':digest}
 m,s,t=predict(src)
 if gt is not None:
  assert gt.shape==src.shape
  m=m[((np.arange(h)+.5)*512/h).astype(int)[:,None],((np.arange(w)+.5)*512/w).astype(int)]
 for label,gate in [('baseline',s>=.68),('combined',s>=.68 or t>=.80 or (s+t)/2>=.55)]:
  mark=(m>.5)&gate
  row[label]={'marked':bool(mark.any()),'dice':float(2*(mark & gt).sum()/(mark.sum()+gt.sum())) if gt is not None else None}
 results.append(row)
 print(len(results),row['cohort'],row['baseline'],row['combined'],flush=True)
 (root/'locked.json').write_text(json.dumps(results,indent=2))
assert len(results)==48
for group in ['PTX','NLM']:
 for version in ['baseline','combined']:
  part=[r[version] for r in results if r['cohort']==group]
  print(group,version,len(part),sum(d['marked'] for d in part),sum(d['dice'] or 0 for d in part)/len(part))
