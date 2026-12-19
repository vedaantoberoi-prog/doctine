from head import *
import hashlib
net=Brain().eval()
net.load_state_dict(torch.load('../bh.pt',weights_only=True))
out='public/dicom/ai/ct.bin'
torch.onnx.export(net,torch.zeros(1,1,128,128),out,opset_version=17,input_names=['image'],output_names=['map'])
print(hashlib.sha256(open(out,'rb').read()).hexdigest(),flush=True)
scores=[]
for i,n in enumerate(test):
 x=read(n).astype('f')
 y=read(n.replace('images','ground truths'))>0
 with torch.no_grad():
  logits=net(F.avg_pool2d(torch.from_numpy(x)[:,None].clamp(0,110),4))
  pred=(F.interpolate(logits,scale_factor=4)[:,0]>0).numpy()
 score=2*(pred&y).sum()/max(1,pred.sum()+y.sum())
 scores.append([score,int(y.any()),int(pred.any()),int((pred&y).any())])
 if i==0:
  from fixtures import stack
  stack('ctt',x,'CT','HEAD')
  print('first',x.shape,pred.sum(),pred.sum((1,2)).max(),score,flush=True)
a=np.array(scores)
print(a.sum(0),a[a[:,1]>0,0].mean(),a[a[:,1]==0,2].sum(),flush=True)
