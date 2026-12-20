from wrist import *
import sys
mirror='--mirror' in sys.argv
from fixtures import stack
import onnxruntime as ort
o=ort.SessionOptions();o.intra_op_num_threads=2
model=ort.InferenceSession('../fx.onnx',o,providers=['CPUExecutionProvider'])
rows=[];counts={}
for i,(n,buf,t) in enumerate(records('test')):
 img=Image.open(io.BytesIO(buf))
 a=(np.array(img).astype(np.uint16)>>1)
 gt=target(t)
 key='metal' if gt[1].any() else 'fracture' if gt[0].any() else 'control'
 if key=='control' and any(l.split()[0]!='8' for l in t.splitlines() if l.strip()):key='other'
 k=counts.get(key,0);counts[key]=k+1
 if k<4 and key!='other':stack('w'+key+str(k),[a],'DX','WRIST')
 w,h=img.size
 W,H=round(w*640/max(w,h)),round(h*640/max(w,h))
 left,top=(640-W)//2,(640-H)//2
 f=np.full((640,640),114/255,dtype='f')
 from torch.nn.functional import interpolate
 x=interpolate(torch.tensor(a.astype('f'))[None,None],(H,W),mode='bilinear',align_corners=False)[0,0].numpy()
 f[top:top+H,left:left+W]=(x-float(a.min()))/max(1,float(a.max())-float(a.min()))
 pred=model.run(None,{'images':np.tile(f[:,::-1] if mirror else f,(1,3,1,1))})[0][0]
 mask=np.zeros((40,40),bool)
 for x,y,bw,bh,score in pred[:,pred[4]>=.5].T:
  if mirror:x=640-x
  mask[max(0,int((y-top-bh/2)*40/H)):max(0,int((y-top+bh/2)*40/H)+1),max(0,int((x-left-bw/2)*40/W)):max(0,int((x-left+bw/2)*40/W)+1)]=True
 u=interpolate(torch.tensor(a.astype('f'))[None,None],(160,160),mode='bilinear',align_corners=False)[0,0].numpy()
 u=(u-float(a.min()))*(255/max(1,float(a.max())-float(a.min())))
 rows.append((u,gt,mask,key+str(k),int(n[:4])))
 if i%50==0:print(i,counts,flush=True)
u,g,m,k,ids=zip(*rows)
np.savez('../wflip.npz' if mirror else '../wtest.npz',x=u,y=g,old=m,keys=k,ids=ids)
print(counts)
