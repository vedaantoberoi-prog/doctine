import zipfile,gzip,struct,numpy as np
z=zipfile.ZipFile('../bhsd.zip')
def read(n):
 d=gzip.decompress(z.read(n))
 dims=struct.unpack_from('<3h',d,42)
 dtype={2:'u1',4:'<i2',8:'<i4',16:'<f4',64:'<f8',512:'<u2'}[struct.unpack_from('<h',d,70)[0]]
 off,s,b=struct.unpack_from('<3f',d,108)
 a=np.frombuffer(d,dtype,int(np.prod(dims)),int(off)).reshape(dims[::-1])
 return a if s in (0,1) and not b else a*s+b
import torch,torch.nn as nn,torch.nn.functional as F,os
torch.set_num_threads(4)
torch.manual_seed(151)
names=sorted(n for n in z.namelist() if '/images/' in n and n.endswith('.gz'))
ids=sorted(set(n.split('_')[-3] for n in names))
train=[n for n in names if n.split('_')[-3] not in ids[-24:]]
test=[n for n in names if n not in train]
def prepare(n):
 a=read(n)
 y=read(n.replace('images','ground truths'))
 assert y.shape==a.shape and a.shape[1:]==(512,512)
 x=torch.from_numpy(a.astype('f'))[:,None]
 x=F.avg_pool2d(x.clamp(0,110),4)
 y=F.avg_pool2d(torch.tensor(y>0,dtype=torch.float32)[:,None],4)
 return torch.cat([x,y*240],1).round().byte()
def block(i,o):
 return nn.Sequential(nn.Conv2d(i,o,3,padding=1,bias=False),nn.BatchNorm2d(o),nn.ReLU(),nn.Conv2d(o,o,3,padding=1,bias=False),nn.BatchNorm2d(o),nn.ReLU())
class Brain(nn.Module):
 def __init__(self):
  super().__init__()
  self.a=block(1,8);self.b=block(8,16);self.c=block(16,32);self.d=block(32,48)
  self.e=block(80,32);self.f=block(48,16);self.g=block(24,8);self.h=nn.Conv2d(8,1,1)
 def forward(self,x):
  a=self.a((x-35)/35)
  b=self.b(F.max_pool2d(a,2));c=self.c(F.max_pool2d(b,2));d=self.d(F.max_pool2d(c,2))
  def cat(x,y):return torch.cat([F.interpolate(x,scale_factor=2),y],1)
  e=self.e(cat(d,c));f=self.f(cat(e,b));g=self.g(cat(f,a))
  return self.h(g)
if __name__=='__main__':
 print(len(train),len(test),flush=True)
 if not os.path.exists('../bh.npy'):
  arr=[]
  for i,n in enumerate(train):
   arr.append(prepare(n))
   if i%20==0:print(i,flush=True)
  np.save('../bh.npy',torch.cat(arr).numpy())
 data=torch.from_numpy(np.load('../bh.npy'))
 pos=torch.where(data[:,1].sum((1,2))>2400)[0]
 print(len(data),len(pos),flush=True)
 model=Brain().to(memory_format=torch.channels_last)
 opt=torch.optim.AdamW(model.parameters(),lr=.003)
 for step in range(1200):
  batch=data[torch.cat([pos[torch.randint(len(pos),(6,))],torch.randint(len(data),(4,))])].float()
  if torch.rand(1)<.5:batch=batch.flip(3)
  x=batch[:,:1];y=(batch[:,1:]>60).float()
  out=model(x+torch.randn(10,1,1,1)*2)
  p=out.sigmoid()
  loss=1-(2*(p*y).sum()+1)/(p.sum()+y.sum()+1)+F.binary_cross_entropy_with_logits(out,y,pos_weight=torch.tensor(4.))
  opt.zero_grad();loss.backward();opt.step()
  if step==850:opt.param_groups[0]['lr']=.0007
  if step%100==99:
   print(step,loss.item(),flush=True)
   torch.save(model.state_dict(),'../bh.pt')
