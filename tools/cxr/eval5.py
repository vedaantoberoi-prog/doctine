"""Locked external evaluation. Run after fit5.py, with the local ranges in README."""
from features5 import extract,root,np,json,Image,hashlib
import zipfile,io,csv
head=json.loads((root/'head5.json').read_text())
assert head['trainingSHA256']==hashlib.sha256((root/'train5.json').read_bytes()).hexdigest()
prior={r['digest'] for f in ('train5.json','v4inputs/manifest.json') for r in json.loads((root/f).read_text())}
assert len(prior)==184
def cohort():
 for site,start,end in [('B',493000000,564000000),('C',824000000,900000000)]:
  part=root/f'site{site}.bin'
  assert part.stat().st_size==end-start+1
  assert f'content-range: bytes {start}-{end}/957376556' in (root/f'site{site}.hdr').read_text().lower()
  with zipfile.ZipFile(root/'tail5.zip') as z,part.open('rb') as f:
   # Rebase central-directory offsets into this byte range. ZipFile checks CRC.
   original=z.fp
   z.fp=f
   try:
    selected=[i for i in z.infolist() if i.filename.startswith('Site'+site+'/') and i.filename.endswith('img.png')][:32]
    def plane(name):
     item=z.getinfo(name)
     item.header_offset+=956976556-start
     item._end_offset+=956976556-start
     assert item.header_offset>=0
     return np.array(Image.open(io.BytesIO(z.read(item))).convert('L'))
    for i in selected:
     k=i.filename.split('.1.img')[0]
     a,g=plane(i.filename),plane(k+'.2.mask.png')>0
     assert g.shape==a.shape==(1024,1024) and g.any()
     yield k,a,g
   finally:z.fp=original
 controls=sorted(p for p in root.glob('CHNCXR_*_0.png') if int(p.stem.split('_')[1])>=65)[:64]
 for p in controls:
  a=np.array(Image.open(p))
  assert a.ndim==2 and a.dtype==np.uint8 and a.min()<a.max()
  yield p.stem,a,None

if __name__=='__main__' and '--browser-subset' in __import__('sys').argv:
 target=root/'v5inputs'
 target.mkdir(exist_ok=True)
 items=[]
 for j,(k,a,g) in enumerate(cohort()):
  if j not in (0,1,2,3,32,33,34,35,64,65,66,67):continue
  items.append(dict(key=k,digest=hashlib.sha256(a.tobytes()).hexdigest(),positive=g is not None,width=a.shape[1],height=a.shape[0]))
  (target/f'{len(items)-1}.raw').write_bytes(a.tobytes()+(g.tobytes() if g is not None else b''))
 (target/'manifest.json').write_text(json.dumps(items))
 raise SystemExit
seen=set(prior)
manifest=[]
for key,a,g in cohort():
 digest=hashlib.sha256(a.tobytes()).hexdigest()
 assert digest not in seen
 seen.add(digest)
 manifest.append((key,digest))
assert len(manifest)==128
(root/'locked5.json').write_text(json.dumps(manifest))
rows=[]
for (key,a,g),entry in zip(cohort(),manifest):
 row=extract(key,a,g)
 assert entry==(key,row['digest'])
 x=row['x']
 row['v5']=bool(row['v4'] or (x[1]>=np.log1p(128) and np.dot(x,head['coef'])+head['bias']>=head['cutoff']))
 row['site']=key.split('/')[0] if g is not None else 'Shenzhen'
 rows.append(row)
 (root/'results5.json').write_text(json.dumps(rows))
 print(len(rows),flush=True)
assert len(rows)==128
with (root/'paired5.csv').open('w',newline='') as f:
 writer=csv.writer(f)
 writer.writerow(['site','digest','positive','v4','v5','v4_dice','v5_dice'])
 for r in rows:
  writer.writerow([r[k] for k in ('site','digest','positive','v4','v5')]+[None if not r['positive'] else r['dice'] if r[v] else 0 for v in ('v4','v5')])
for site in ['SiteB','SiteC','Shenzhen','affected']:
 group=[r for r in rows if (r['positive'] if site=='affected' else r['site']==site)]
 for v in ('v4','v5'):
  d=[r['dice'] if r[v] and r['positive'] else 0 for r in group]
  print(site,v,len(group),sum(r[v] for r in group),round(np.mean(d),4),sum(x>=.5 for x in d))
