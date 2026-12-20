"""Research wrist region maps, derived from GRAZPEDWRI-DX boxes, never anatomical outlines."""
import numpy as np,io,zipfile,duckdb,torch,os
from PIL import Image
import torch.nn as nn,torch.nn.functional as F
torch.manual_seed(184)
torch.set_num_threads(3)
def records(split):
 if split=='train':
  z=zipfile.ZipFile('../graz.zip')
  db=duckdb.connect()
  q=db.execute("select image.path,image.bytes from '../wrist*.parquet' order by 1")
  while row:=q.fetchone():
   n,b=row
   yield n[:-4],b,z.read('yolov5/labels/'+n[:-4]+'.txt').decode()
 q=duckdb.connect().execute("select image_id,image.bytes,yolo_txt from '../rad-"+split+"*.parquet' where source='graz' and cast(patient_id as int)>365 order by 1")
 while row:=q.fetchone():yield row
def decode(b):
 a=np.asarray(Image.open(io.BytesIO(b))).astype('f')
 lo,hi=a.min(),a.max()
 a=F.interpolate(torch.tensor(a)[None,None],(160,160),mode='bilinear',align_corners=False)[0,0].numpy()
 return ((a-lo)*(255/max(1,hi-lo))).round().astype('uint8')
def target(t):
 m=np.zeros((2,40,40),dtype='uint8')
 for l in t.splitlines():
  if not l.strip():continue
  c,x,y,w,h=map(float,l.split())
  if c in (3,4):
   m[int(c)-3,max(0,int(40*(y-h/2))):int(40*(y+h/2))+1,max(0,int(40*(x-w/2))):int(40*(x+w/2))+1]=1
 return m
def conv(i,o,stride=1):
 return nn.Sequential(nn.Conv2d(i,o,3,stride,1,bias=False),nn.BatchNorm2d(o),nn.SiLU())
class Wrist(nn.Module):
 def __init__(self):
  super().__init__()
  self.first=nn.Sequential(conv(1,12,2),conv(12,16,2),conv(16,24))
  self.mid=nn.Sequential(conv(24,32,2),conv(32,40),conv(40,40))
  self.deep=nn.Sequential(conv(40,56,2),conv(56,64),conv(64,64),conv(64,64))
  self.out=nn.Sequential(conv(128,32),conv(32,16),nn.Conv2d(16,2,1))
 def forward(self,x):
  x=self.first((x-110)/60)
  m=self.mid(x);d=self.deep(m)
  return self.out(torch.cat([x,F.interpolate(m,scale_factor=2),F.interpolate(d,scale_factor=4)],1))
if __name__=='__main__':
 if not os.path.exists('../wr16.npz'):
  a=[];b=[]
  for n,buf,t in records('train'):
   a.append(decode(buf));b.append(target(t))
  np.savez('../wr16',a=a,b=b)
 ar=np.load('../wr16.npz')
 a=torch.tensor(ar['a'])[:,None];b=torch.tensor(ar['b'])
 metal=torch.where(b[:,1].sum((1,2))>0)[0]
 print(len(a),len(metal),flush=True)
 model=Wrist().to(memory_format=torch.channels_last)
 opt=torch.optim.AdamW(model.parameters(),lr=.002)
 for step in range(1400):
  idx=torch.cat([torch.randint(len(a),(12,)),metal[torch.randint(len(metal),(2,))]])
  x=a[idx].float();y=b[idx].float()
  if torch.rand(1)<.5:x=x.flip(3);y=y.flip(3)
  ang=torch.randn(len(x))*.12
  cs=ang.cos();sn=ang.sin()
  theta=torch.stack([cs,-sn,sn,cs],1).view(-1,2,2)*(torch.rand(len(x),1,1)*.22+.89)
  theta=torch.cat([theta,torch.randn(len(x),2,1)*.055],2)
  def warp(img):return F.grid_sample(img,F.affine_grid(theta,img.size(),align_corners=False),align_corners=False)
  x=warp(x);y=warp(y)
  out=model(x*(.85+.3*torch.rand(len(x),1,1,1))+torch.randn(len(x),1,1,1)*7)
  p=out.sigmoid()
  loss=1-((2*(p*y).sum((0,2,3))+1)/((p+y).sum((0,2,3))+1)).mean()+F.binary_cross_entropy_with_logits(out,y,pos_weight=torch.tensor(4.))
  opt.zero_grad();loss.backward();opt.step()
  if step==1050:opt.param_groups[0]['lr']=.0006
  if step%100==99:
   print(step,loss.item(),flush=True)
   torch.save(model.state_dict(),'../wr16.pt')
