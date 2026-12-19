import torch, torch.nn.functional as F
torch.set_num_threads(4)
class Net(torch.nn.Module):
 def __init__(self):
  super().__init__()
  import hashlib
  from pathlib import Path
  if hashlib.sha256(Path('../cxr.bin').read_bytes()).hexdigest()!='1e80fe847503f5b6d3c4a5321c72c8dd5014ce7520749fb77fa57ba634a64bda':
   raise ValueError('Review weights before converting')
  self.w=torch.load('../cxr.bin',map_location='cpu',weights_only=True)
  self.pad=True
 def forward(self,x):
  w=self.w
  def conv(x,k,s=1,g=1,odd=False):
   a=w[k+'.weight']
   n=int(a.shape[2])//2
   if s==2 and not odd:
    x=F.pad(x,[n-1,n,n-1,n])
    n=0
   return F.conv2d(x,a,w.get(k+'.bias'),stride=s,padding=n,groups=int(g))
  def bn(x,k,eps=.001):
   return F.batch_norm(x,w[k+'.running_mean'],w[k+'.running_var'],w[k+'.weight'],w[k+'.bias'],eps=eps)
  p='unet.encoder.'
  x=F.silu(bn(conv(x,p+'_conv_stem',2),p+'_bn0'))
  skip=[x]
  i=0
  for stage,count in enumerate([2,4,4,6,6,8,2]):
   for j in range(count):
    k=p+'_blocks.'+str(i)+'._'
    i+=1
    old=x
    s=2 if j==0 and stage in [1,2,3,5] else 1
    if k+'expand_conv.weight' in w:x=F.silu(bn(conv(x,k+'expand_conv'),k+'bn0'))
    x=F.silu(bn(conv(x,k+'depthwise_conv',s,w[k+'depthwise_conv.weight'].shape[0],self.pad and stage==2),k+'bn1'))
    m=F.silu(conv(x.mean((2,3),keepdim=True),k+'se_reduce'))
    x=x*torch.sigmoid(conv(m,k+'se_expand'))
    x=bn(conv(x,k+'project_conv'),k+'bn2')
    if j>0:x=x+old
   if stage in (1,2,4):skip.append(x)
  for i in range(5):
   x=F.interpolate(x,scale_factor=2,mode='nearest')
   if i<4:x=torch.cat((x,skip.pop()),1)
   for n in (1,2):
    k=f'unet.decoder.blocks.{i}.conv{n}.'
    x=F.relu(bn(conv(x,k+'0'),k+'1',1e-5))
  return torch.sigmoid(conv(x,'unet.segmentation_head.0')),torch.sigmoid(F.linear(x.mean((2,3)),w['cls_head.2.weight'],w['cls_head.2.bias']))
