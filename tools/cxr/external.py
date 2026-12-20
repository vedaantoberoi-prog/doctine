"""Locked comparison. Do not tune from these results. Run from repo root."""
from accuracy import predict,root,Image,np,hashlib,json
import io,struct,zlib
def positives():
 # Read complete CRC-checked ZIP members only, including a truncated transfer.
 with open(root/'ptx498.zip','rb') as f:
  pairs={}
  while True:
   header=f.read(30)
   if len(header)!=30:break
   h=struct.unpack('<4s5H3I2H',header)
   if h[0]!=b'PK\x03\x04':break
   name=f.read(h[-2]).decode();f.read(h[-1])
   raw=f.read(h[7])
   if len(raw)<h[7]:break
   if not name.endswith(('.img.png','.mask.png')):continue
   assert h[3] in (0,8) and h[8]<12000000
   if h[3]==8:raw=zlib.decompress(raw,-15)
   assert len(raw)==h[8] and zlib.crc32(raw)==h[6]
   key=name.rsplit('.',3)[0]
   a=np.array(Image.open(io.BytesIO(raw)).convert('L'))
   if name.endswith('.img.png'):pairs[key]=a
   else:
    assert key in pairs and a.max()>0 and a.min()==0
    yield key,pairs.pop(key),a>0

def cases():
 from itertools import islice
 yield from islice(positives(),12)
 for f in sorted(root.glob('MCUCXR_*_0.png'))[:12]:
  yield f.stem,np.array(Image.open(f)),None
if __name__=="__main__":
 results=[]
 for key,src,gt in cases():
  assert src.ndim==2 and src.max()>src.min()
  m,s,t=predict(src)
  h,w=src.shape
  if gt is not None:
   assert gt.shape==src.shape
   m=m[((np.arange(h)+.5)*512/h).astype(int)[:,None],((np.arange(w)+.5)*512/w).astype(int)]
  row={'cohort':'PTX' if gt is not None else 'NLM','case':key,'sha256':hashlib.sha256(src.tobytes()).hexdigest()}
  for label,gate,cut in [('baseline',s>=.68,.5),('candidate',(s+t)/2>=.55,.55)]:
   mark=(m>cut)&gate
   row[label]={'marked':bool(mark.any()),'dice':float(2*(mark & gt).sum()/(mark.sum()+gt.sum())) if gt is not None else None}
  results.append(row)
  print(len(results),row['cohort'],row['baseline'],row['candidate'],flush=True)
  (root/'external.json').write_text(json.dumps(results,indent=2))
 assert len(results)==24 and len(set(r['sha256'] for r in results))==24
 for group in ['PTX','NLM']:
  for version in ['baseline','candidate']:
   part=[r[version] for r in results if r['cohort']==group]
   print(group,version,len(part),sum(d['marked'] for d in part),sum(d['dice'] or 0 for d in part)/len(part))
