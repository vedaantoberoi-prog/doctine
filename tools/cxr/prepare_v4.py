from pathlib import Path
import numpy as np, io,struct,zlib,json,hashlib
from PIL import Image
root=Path('..')
target=root/'v4inputs'
target.mkdir(exist_ok=True)
prior={r['sha256'] for f in ['external','holdout','locked'] for r in json.loads((root/(f+'.json')).read_text())}
assert len(prior)==104
history=set(prior)
manifest=[]
def put(key,a,g=None):
 digest=hashlib.sha256(a.tobytes()).hexdigest()
 if digest in history:return
 history.add(digest)
 h,w=a.shape
 assert min(w,h)>=512 and .65<w/h<1.6 and a.max()>a.min()
 if g is not None:
  assert g.shape==a.shape==(1024,1024) and g.any()
  raw=a.tobytes()+g.tobytes()
 else:
  def axis(n):
   x=(np.arange(512)+.5)*n/512-.5
   l=np.floor(x).astype(int)
   return l,l+1,x-l
  l,r,u=axis(w);y,b,v=axis(h)
  top=(1-u)*a[y[:,None],l]+u*a[y[:,None],r]
  bottom=(1-u)*a[b[:,None],l]+u*a[b[:,None],r]
  plane=(1-v[:,None])*top+v[:,None]*bottom
  raw=np.floor(255*(plane-a.min())/(float(a.max())-a.min())+.5).astype('uint8').tobytes()
 (target/f'{len(manifest)}.raw').write_bytes(raw)
 manifest.append(dict(key=key,digest=digest,positive=g is not None))
def read():
 parts=[root/'ptx498.zip',root/'extra4.bin']
 data=parts[0].read_bytes()
 if parts[1].exists():
  assert len(data)==190992968 and 'content-range: bytes 190992968-' in (root/'range4.txt').read_text().lower()
  data+=parts[1].read_bytes()
 f=io.BytesIO(data)
 pairs={}
 while len(manifest)<40:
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
  else:put(key,pairs.pop(key),a>0)
read()
print('PTX',len(manifest))
for f in sorted(root.glob('CHNCXR_*_0.png'))[:40]:
 a=np.array(Image.open(f))
 put(f.stem,a)
print('total',len(manifest))
assert len(manifest)==80
(target/'manifest.json').write_text(json.dumps(manifest,indent=2))
