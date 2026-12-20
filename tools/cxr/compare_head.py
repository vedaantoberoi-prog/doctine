from context_ct import *
import csv,tarfile,io,hashlib,duckdb,json
from PIL import Image
from fixtures import stack
def controls(path='../controls.tar',offset=0):
 groups={}
 with tarfile.open(path) as tf:
  try:
   for t in tf:
    if t.isfile():
     _,pid,study,series,f=t.name.split('/')
     groups.setdefault(series,{})[f]=t
  except tarfile.ReadError:pass
  labels=duckdb.sql("select series_ID,list(filename order by filename),sum(any_hemorrhage),first(patient_ID) from '../slice_labels.csv' where series_ID in "+str(tuple(groups))+" group by 1 order by 1").fetchall()
  hu={r['series_id']:r for r in csv.DictReader(open('../rescale_values.csv'))}
  for series,fs,total,pid in labels:
   if min(t.offset for t in groups[series].values())<offset or pid in ids or series not in hu or hu[series]['plane'].lower()!='axial' or set(fs)!=set(groups[series]) or series==list(groups)[-1]:continue
   imgs=np.stack([np.asarray(Image.open(io.BytesIO(tf.extractfile(groups[series][f]).read()))) for f in fs]).astype('f')
   if imgs.shape[1:]!=(512,512):continue
   x=imgs*float(hu[series]['rescale_slope'])+float(hu[series]['rescale_intercept'])
   yield x,int(total>0)
if __name__=='__main__':
 old=Brain().eval()
 old.load_state_dict(torch.load('../bh.pt',weights_only=True))
 net=build().eval()
 net.load_state_dict(torch.load('../context.pt',weights_only=True))
 dst='../context.bin'
 torch.onnx.export(net,torch.zeros(1,3,128,128),dst,opset_version=17,input_names=['image'],output_names=['map'])
 print(hashlib.sha256(open(dst,'rb').read()).hexdigest(),flush=True)
 @torch.no_grad()
 def predict(x):
  a=F.avg_pool2d(torch.from_numpy(x)[:,None].clamp(0,110),4)
  h=context(a)
  return [F.interpolate(t,scale_factor=4)[:,0].numpy()>0 for t in (old(a),net(h))]
 scores=[]
 for i,n in enumerate(test):
  x=read(n).astype('f')
  y=read(n.replace('images','ground truths'))>0
  preds=predict(x)
  scores.append([2*(p&y).sum()/max(1,p.sum()+y.sum()) for p in preds])
  if i==0: print('first max',preds[1].sum((1,2)).max(),flush=True)
 a=np.array(scores)
 print('BHSD',len(a),a.mean(0),(a>0).sum(0),flush=True)
 rows=[]
 for i,(x,gt) in enumerate(controls()):
  preds=predict(x)
  row=[gt]+[int(p.any()) for p in preds]
  if i<4:print('RSNA',i,x.shape,np.percentile(x,[0,75,100]),row,flush=True)
  if sum(r[0]==gt for r in rows)<3:stack('rsna%d_%d'%(gt,sum(r[0]==gt for r in rows)),x,'CT','HEAD')
  rows.append(row)
 a=np.array(rows)
 for g in (0,1):print('RSNA',g,len(a[a[:,0]==g]),a[a[:,0]==g].sum(0))
 print(rows)
