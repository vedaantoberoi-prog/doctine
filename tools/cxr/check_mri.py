import numpy as np,sys
sys.path.insert(0,'tools/cxr')
from mri import *
from PIL import Image
model=Model('../mr.keras').eval()
z=zipfile.ZipFile('../brain.zip')
scores=[]
for i,n in enumerate([n for n in z.namelist() if n.endswith('.mat')][:48]):
 with h5py.File(io.BytesIO(z.read(n))) as f:
  a=f['cjdata/image'][()].T.copy()
  y=f['cjdata/tumorMask'][()].T.copy()>0
  if i<5:np.savez('../mr%d'%i,a=a,y=y)
  x=F.interpolate(torch.tensor(a.astype('f'))[None,None],(224,224),mode='bilinear',align_corners=False)
  with torch.no_grad():p=model(x/float(a.max()))[0,0].numpy()
  pred=np.array(Image.fromarray(p).resize(a.shape[::-1],0))>.5
  scores.append([pred.sum(),y.sum(),2*(pred&y).sum()/max(1,pred.sum()+y.sum())])
print(scores[:5],np.mean(scores,axis=0),sum(k[0]>0 for k in scores))
