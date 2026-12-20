from check_controls import *
import shutil
def filtered(p):
 hits=p>.5
 pairs=(hits[:-1]&hits[1:]).sum((1,2))
 if pairs.max()<10:return hits&False
 return hits
def validation():
 with open('../held.tar','wb') as out:
  for f in ('controls','reserve'):
   with open('../'+f+'.tar','rb') as inp:shutil.copyfileobj(inp,out)
 old=Brain().eval();old.load_state_dict(torch.load('../bh.pt',weights_only=True))
 net=build().eval();net.load_state_dict(torch.load('../context.pt',weights_only=True))
 scores=[]
 for i,n in enumerate(test):
  x=read(n).astype('f');y=read(n.replace('images','ground truths'))>0
  pred=filtered(maps(net,x)).repeat(4,1).repeat(4,2)
  scores.append(2*(pred&y).sum()/max(1,pred.sum()+y.sum()))
 print('Dice',np.mean(scores),sum(x>0 for x in scores),flush=True)
 rows=[]
 for x,gt in controls('../held.tar',268435456):
  new=filtered(maps(net,x))
  with torch.no_grad():prev=old(F.avg_pool2d(torch.from_numpy(x)[:,None].clamp(0,110),4))>0
  i=sum(r[0]==gt for r in rows)
  row=[gt,int(prev.any()),int(new.any())]
  if i<3:stack('held%d_%d'%(gt,i),x,'CT','HEAD')
  print('Study',i,row,new.sum((1,2)).max()*16,flush=True)
  rows.append(row)
 a=np.asarray(rows)
 for g in (0,1):print('held',g,len(a[a[:,0]==g]),a[a[:,0]==g].sum(0))
if __name__=='__main__':validation()
