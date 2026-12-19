import hashlib,io,zipfile,h5py,torch,sys
import torch.nn.functional as F
torch.set_num_threads(3)
class Model(torch.nn.Module):
 def __init__(self,src):
  super().__init__()
  with h5py.File(io.BytesIO(zipfile.ZipFile(src).read('model.weights.h5'))) as f:
   self.layers=torch.nn.ModuleList()
   for i in range(15):
    g=f['layers/conv2d'+('_'+str(i) if i else '')+'/vars']
    w=torch.tensor(g['0'][()]).permute(3,2,0,1)
    layer=torch.nn.Conv2d(w.shape[1],w.shape[0],w.shape[2],padding=w.shape[2]//2)
    layer.weight.data.copy_(w)
    layer.bias.data.copy_(torch.tensor(g['1'][()]))
    self.layers.append(layer)
 def forward(self,x):
  skip=[]
  for i,layer in enumerate(self.layers):
   if i in (2,4,6):
    skip.append(x)
    x=F.max_pool2d(x,2)
   if i in (8,10,12):x=torch.cat([F.interpolate(x,scale_factor=2),skip.pop()],1)
   x=layer(x)
   if i<14:x=F.relu(x)
  return torch.sigmoid(x)
if __name__=='__main__':
 src='../mr.keras'
 print(hashlib.sha256(open(src,'rb').read()).hexdigest())
 model=Model(src).eval()
 dst='public/dicom/ai/mr.bin'
 torch.onnx.export(model,torch.zeros(1,1,224,224),dst,opset_version=17,input_names=['image'],output_names=['map'])
 print(hashlib.sha256(open(dst,'rb').read()).hexdigest())
