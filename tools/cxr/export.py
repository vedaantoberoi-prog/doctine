from cxnet import Net,torch
import numpy as np,onnx,hashlib,json,pathlib
from onnx import numpy_helper as nh,helper as h
net=Net().eval()
torch.onnx.export(net,torch.zeros(1,3,512,512),'../orig.onnx',input_names=['image'],output_names=['map','cls'],opset_version=17,dynamo=False)
model=onnx.load('../orig.onnx')
# Store parameters in float16. WASM computes in float32.
def compact(t):
 a=nh.to_array(t)
 if a.dtype==np.float32 and a.size>=64 and np.max(np.abs(a))<65504:
  t.CopyFrom(nh.from_array(a.astype(np.float16),t.name));return True
 return False
casts=[]
for t in model.graph.initializer:
 if compact(t):
  original=t.name
  t.name+='_16'
  casts.append(h.make_node('Cast',[t.name],[original],to=1))
nodes=[]
for node in model.graph.node:
 nodes.append(node)
 if node.op_type=='Constant' and node.attribute[0].HasField('t') and compact(node.attribute[0].t):
  original=node.output[0];node.output[0]+='_16'
  nodes.append(h.make_node('Cast',[node.output[0]],[original],to=1))
del model.graph.node[:]
model.graph.node.extend(casts+nodes)
onnx.checker.check_model(model)
data=model.SerializeToString()
dest=pathlib.Path('../cxmodel');dest.mkdir(exist_ok=True)
for i,start in enumerate(range(0,len(data),20000000)):
 (dest/f'cx{i}.bin').write_bytes(data[start:start+20000000])
print(len(data),hashlib.sha256(data).hexdigest())
