from pathlib import Path
import numpy as np,hashlib,json,sys
from PIL import Image
root=Path('..')
model=b''.join(Path(f'public/dicom/ai/cx{i}.bin').read_bytes() for i in (0,1))
assert hashlib.sha256(model).hexdigest()=='ddbc6e5afc3216b41c872d994d04eb08540de42cb51e261d4fbe2fa97bb6c996'
from cxnet import Net,torch
net=Net().eval()
for k,t in net.w.items():
 if t.dtype==torch.float32 and t.numel()>=64 and t.abs().max()<65504:net.w[k]=t.half().float()
@torch.inference_mode()
def predict(src):
 h,w=src.shape
 def axis(n):
  x=(np.arange(512)+.5)*n/512-.5
  l=np.floor(x).astype(int)
  return l.clip(0,n-1),(l+1).clip(0,n-1),x-l
 x,r,u=axis(w);y,b,v=axis(h)
 rows=src[y,:]*(1-v[:,None])+src[b,:]*v[:,None]
 a=rows[:,x]*(1-u)+rows[:,r]*u
 a=np.floor(255*(a-src.min())/float(src.max()-src.min())+.5)/255
 inp=((a[None,:,:]-np.array([.485,.456,.406])[:,None,None])/np.array([.229,.224,.225])[:,None,None]).astype('f')[None]
 def run(z):
  m,s=net(torch.from_numpy(z.copy()))
  return m.squeeze().numpy(),float(s.item())
 m,s=run(inp);n,t=run(inp[:,:,:,::-1].copy())
 return (m+n[:,::-1])/2,s,t
def dev():
 data=np.fromfile(root/'testarrays.bin',dtype='uint8').reshape(48,2,256,256)
 for i,(src,mask) in enumerate(data):
  f=root/f'cxdev{i}.npz'
  if f.exists():continue
  m,s,t=predict(src)
  np.savez(f,m=m[1::2,1::2],s=s,t=t,gt=mask>0)
  print(i,flush=True)
if __name__=='__main__':dev()
