"""Fixed second test. Never reuse the first 12 cases of either cohort."""
from accuracy import predict,root,Image,np,hashlib,json
from external import positives
from itertools import islice
def pool(a):
 # Fixed 256 x 256 area bins using all pixels, no point decimation
 h,w=a.shape
 edges=lambda n:np.arange(257)*n//256
 x,y=edges(w),edges(h)
 sums=np.add.reduceat(np.add.reduceat(a,y[:-1],axis=0,dtype=np.float64),x[:-1],axis=1)
 return sums/(np.diff(y)[:,None]*np.diff(x)[None,:])
def cases():
 yield from islice(positives(),12,28)
 for f in sorted(root.glob('MCUCXR_*_0.png'))[12:28]:
  yield f.stem,np.array(Image.open(f)),None
seen={r['sha256'] for r in json.loads((root/'external.json').read_text())}
results=[]
for key,src,gt in cases():
 h,w=src.shape
 digest=hashlib.sha256(src.tobytes()).hexdigest()
 assert digest not in seen
 seen.add(digest)
 row={'cohort':'PTX' if gt is not None else 'NLM','case':key,'sha256':digest}
 for label in ['baseline','pooled']:
  m,s,t=predict(src if label=='baseline' else pool(src))
  gate=s>=.68 if label=='baseline' else (s+t)/2>=.55
  if gt is not None:
   m=m[((np.arange(h)+.5)*512/h).astype(int)[:,None],((np.arange(w)+.5)*512/w).astype(int)]
  mark=(m>.5)&gate
  row[label]={'marked':bool(mark.any()),'dice':float(2*(mark & gt).sum()/(mark.sum()+gt.sum())) if gt is not None else None}
 results.append(row)
 print(len(results),row['cohort'],row['baseline'],row['pooled'],flush=True)
 (root/'holdout.json').write_text(json.dumps(results,indent=2))
assert len(results)==32
for group in ['PTX','NLM']:
 for version in ['baseline','pooled']:
  part=[r[version] for r in results if r['cohort']==group]
  print(group,version,len(part),sum(d['marked'] for d in part),sum(d['dice'] or 0 for d in part)/len(part))
