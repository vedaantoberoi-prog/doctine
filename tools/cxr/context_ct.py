"""Fine-tune from the existing 2D head checkpoint. Grouped split defined in head.py."""
from head import *
def context(x):
 return torch.cat([torch.cat((x[:1],x[:-1])),x,torch.cat((x[1:],x[-1:]))],1)
def build():
 net=Brain()
 net.load_state_dict(torch.load('../bh.pt',map_location='cpu',weights_only=True))
 old=net.a[0]
 net.a[0]=nn.Conv2d(3,8,3,padding=1,bias=False)
 with torch.no_grad():
  net.a[0].weight.zero_()
  net.a[0].weight[:,1:2]=old.weight
 return net
if __name__=='__main__':
 lengths=[struct.unpack_from('<h',gzip.GzipFile(fileobj=z.open(n)).read(48),46)[0] for n in train]
 data=torch.from_numpy(np.load('../bh.npy'))
 assert len(data)==sum(lengths)
 x=torch.cat([context(v[:,:1]) for v in torch.split(data,lengths)])
 y=data[:,1:]
 pos=torch.where(y.sum((1,2,3))>2400)[0]
 model=build().to(memory_format=torch.channels_last)
 opt=torch.optim.AdamW(model.parameters(),lr=.0008)
 for step in range(1100):
  idx=torch.cat([pos[torch.randint(len(pos),(5,))],torch.randint(len(data),(5,))])
  a=x[idx].float()
  b=(y[idx]>60).float()
  if torch.rand(1)<.5:a=a.flip(3);b=b.flip(3)
  if torch.rand(1)<.5:a=a.flip(1)
  if torch.rand(1)<.15:a=a[:,1:2].expand_as(a)
  logits=model(a+torch.randn(10,1,1,1)*1.8)
  p=logits.sigmoid()
  loss=1-(2*(p*b).sum()+1)/(p.sum()+b.sum()+1)+F.binary_cross_entropy_with_logits(logits,b,pos_weight=torch.tensor(3.))
  opt.zero_grad();loss.backward();opt.step()
  if step==800:opt.param_groups[0]['lr']=.0002
  if step%100==99:
   print(step,loss.item(),flush=True)
   torch.save(model.state_dict(),'../context.pt')
