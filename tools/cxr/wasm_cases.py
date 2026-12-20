# Create local-only inputs for the shipped WASM worker. No data is committed.
from external import positives
from accuracy import root,json,np,hashlib,Image
from itertools import islice
cases=json.loads((root/'locked.json').read_text())
def write(i,a,g):
 assert hashlib.sha256(a.tobytes()).hexdigest()==cases[i]['sha256']
 if g is not None:
  assert a.shape==(1024,1024)
  (root/f'check{i}.raw').write_bytes(a.tobytes()+g.tobytes())
 else:
  # Match the worker's exact first 512-square sampling step for large controls.
  h,w=a.shape
  def axis(n):
   x=(np.arange(512)+.5)*n/512-.5
   l=np.floor(x).astype(int)
   return l,l+1,x-l
  l,r,u=axis(w);y,b,v=axis(h)
  top=(1-u)*a[y[:,None],l]+u*a[y[:,None],r]
  bottom=(1-u)*a[b[:,None],l]+u*a[b[:,None],r]
  plane=(1-v[:,None])*top+v[:,None]*bottom
  out=np.floor(255*(plane-a.min())/(float(a.max())-a.min())+.5).astype('uint8')
  (root/f'check{i}.raw').write_bytes(out.tobytes())
for i,(key,a,g) in enumerate(islice(positives(),28,52)):write(i,a,g)
for i,row in enumerate(cases[24:],24):
 write(i,np.array(Image.open(root/(row['case']+'.png'))),None)
print('48 inputs ready')
