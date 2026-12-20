from compare_head import *
def maps(net,x):
 a=F.avg_pool2d(torch.from_numpy(x)[:,None].clamp(0,110),4)
 with torch.no_grad():return net(context(a)).sigmoid()[:,0].numpy()
def gates(p):
 for thr in [.5,.75,.9]:
  mask=p>=thr
  size=mask.sum((1,2))
  pair=(mask[:-1]&mask[1:]).sum((1,2))
  yield [round(float(p.max()),3),int(size.max()),int(pair.max()),int(size.sum())]
if __name__=='__main__':
 net=build().eval()
 net.load_state_dict(torch.load('../context.pt',weights_only=True))
 rows=[]
 for i,(x,gt) in enumerate(controls()):
  p=maps(net,x)
  s=list(gates(p))
  rows.append((gt,s))
  print(gt,s[0],s[-1],flush=True)
 json.dump(rows,open('../gates.json','w'))
