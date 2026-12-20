from wrist import *
import hashlib
net=Wrist().eval()
net.load_state_dict(torch.load('../wr16.pt',weights_only=True))
dst='../wrist.bin'
torch.onnx.export(net,torch.zeros(1,1,160,160),dst,opset_version=17,input_names=['image'],output_names=['map'])
print(hashlib.sha256(open(dst,'rb').read()).hexdigest())
d=np.load('../wtest.npz')
x=torch.tensor(d['x'])[:,None];g=d['y'].astype(bool)
with torch.no_grad():
 p=torch.cat([(net(a).sigmoid()+net(a.flip(3)).sigmoid().flip(3))*.5 for a in x.split(16)]).numpy()
print(len(set(d['ids'])))
def report(y,z):
 yes=y.any((1,2));m=z.any((1,2))
 i=(y&z).sum((1,2))
 print('total, positives, marked positive, overlap, marked negative, mean overlap',len(m),int(yes.sum()),int((yes&m).sum()),int((i>0).sum()),int((~yes&m).sum()),np.mean((2*i/(1e-6+y.sum((1,2))+z.sum((1,2))))[yes]))
report(g[:,0],d['old'])
for j in range(2):
 z=p[:,j]>.5
 report(g[:,j],z)
for key,y,z in zip(d['keys'],g,p):
 if key[-1] in '0123' and len(key.split('e')[-1])<7 and not key[-2].isdigit():print(key,y.any((1,2)),z.max((1,2)).round(3),(z>.5).sum((1,2)))

flip=np.load('../wflip.npz')
assert np.array_equal(flip['keys'],d['keys']) and np.array_equal(flip['ids'],d['ids'])
report(g[:,0],d['old']|flip['old'])
