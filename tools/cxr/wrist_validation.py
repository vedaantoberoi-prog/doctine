from wrist import *
from fixtures import stack
net=Wrist().eval()
net.load_state_dict(torch.load('../wr16.pt',weights_only=True))
q=duckdb.connect().execute("""select patient_id,image.bytes,bboxes from '../clear.parquet'
 where patient_id>365 and patient_id not in
 (select cast(patient_id as int) from '../rad-*.parquet' where source='graz')
 order by patient_id,study_number,exam_timehash""")
xs=[];ys=[];ids=set();counts={}
while row:=q.fetchone():
 pid,buf,boxes=row
 ids.add(pid)
 t='\n'.join(' '.join(str(k[key]) for key in ['category_id','x_center','y_center','width','height']) for k in boxes)
 a=np.array(Image.open(io.BytesIO(buf))).astype('f')
 assert a.ndim==2
 x=F.interpolate(torch.tensor(a)[None,None],(160,160),mode='bilinear',align_corners=False)[0,0].numpy()
 xs.append((x-a.min())*(255/max(1,a.max()-a.min())))
 y=target(t);ys.append(y)
 key='metal' if y[1].any() else 'fracture' if y[0].any() else 'control' if all(k['category_id']==8 for k in boxes) else 'other'
 i=counts.get(key,0);counts[key]=i+1
 if i<2 and key!='other':stack('ext'+key+str(i),[a/2 if a.max()>32767 else a],'DX','WRIST')
x=torch.tensor(np.stack(xs))[:,None];g=np.stack(ys).astype(bool)
with torch.no_grad():
 p=torch.cat([(net(a).sigmoid()+net(a.flip(3)).sigmoid().flip(3))*.5 for a in x.split(16)]).numpy()
print(len(ids),counts)

def report(y,z):
 yes=y.any((1,2));m=z.any((1,2))
 i=(y&z).sum((1,2))
 print('total, positives, marked positive, overlap, marked negative, mean overlap',len(m),int(yes.sum()),int((yes&m).sum()),int((i>0).sum()),int((~yes&m).sum()),np.mean((2*i/(1e-6+y.sum((1,2))+z.sum((1,2))))[yes]))

report(g[:,0],(p[:,0]>.5)&(p[:,0].max((1,2))[:,None,None]>.99))
report(g[:,1],p[:,1]>.5)
