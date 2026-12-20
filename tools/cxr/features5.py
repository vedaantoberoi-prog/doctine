"""Extract dual-orientation frozen features from the existing reviewed conversion."""
from accuracy import *
from external import positives

# Use the same resize and normalization code, keeping each orientation separate.
def orientations(src):
 h,w=src.shape
 def axis(n):
  x=(np.arange(512)+.5)*n/512-.5
  l=np.floor(x).astype(int)
  return l.clip(0,n-1),(l+1).clip(0,n-1),x-l
 x,r,u=axis(w);y,b,v=axis(h)
 a=(1-v[:,None])*((1-u)*src[y[:,None],x]+u*src[y[:,None],r])+v[:,None]*((1-u)*src[b[:,None],x]+u*src[b[:,None],r])
 a=np.floor(255*(a-src.min())/float(src.max()-src.min())+.5)/255
 inp=((a[None,:,:]-np.array([.485,.456,.406])[:,None,None])/np.array([.229,.224,.225])[:,None,None]).astype('f')
 with torch.inference_mode():
  maps,scores=net(torch.from_numpy(np.stack([inp,inp[:,:,::-1]])))
 return maps[0,0].numpy(),maps[1,0].numpy()[:,::-1],*scores.flatten().tolist()

def extract(key,src,gt):
 a,b,s,t=orientations(src)
 m=(a+b)/2
 both=int(((a>.5)&(b>.5)).sum())
 total=int((a>.5).sum()+(b>.5).sum())
 prior=s>=.68 or t>=.8 or (s+t)/2>=.55 or (max(s,t)>=.5 and min(s,t)>=.08 and total>0 and 2*both>=.45*total)
 area=int((m>.5).sum())
 features=[np.log1p(area),np.log1p(both),np.log1p(int((m>.8).sum())),max(s,t),min(s,t),float(m.max())]
 dice=None
 if gt is not None:
  mask=np.repeat(np.repeat(m>.5,2,0),2,1)
  dice=float(2*(mask & gt).sum()/(gt.sum()+mask.sum()))
 return dict(key=key,digest=hashlib.sha256(src.tobytes()).hexdigest(),x=features,positive=gt is not None,v4=bool(prior and area),dice=dice)

if __name__=='__main__':
 train={r['case']:r['sha256'] for f in ['external','holdout','locked'] for r in json.loads((root/(f+'.json')).read_text())}
 assert len(train)==104
 out=[]
 def add(k,src,gt):
  row=extract(k,src,gt)
  assert row['digest']==train[k]
  out.append(row)
  (root/'train5.json').write_text(json.dumps(out))
  print(len(out),k,flush=True)
 for k,a,g in positives():
  if k in train:add(k,a,g)
 for k in train:
  if k.startswith('MCUCXR'):add(k,np.array(Image.open(root/(k+'.png'))),None)
 assert len(out)==104
