import numpy as np
from pathlib import Path
z=[dict(np.load('../cxdev%d.npz'%i)) for i in range(48)]
def metrics(c,p,mode):
 result=[]
 for d in z:
  m,s,t,g=[d[k] for k in ['m','s','t','gt']]
  h=(m>p)&([s,(s+t)/2,max(s,t)][mode]>=c)
  result.append([g.any(),h.any(),2*(g&h).sum()/max(1,g.sum()+h.sum())])
 a=np.array(result); pos=a[:,0]>0
 return int(a[pos,1].sum()),int(a[~pos,1].sum()),round(a[pos,2].mean(),5)
base=metrics(.68,.5,0)
print('base',base)
grid=[]
for mode in [0,1,2]:
 for c in [.55,.6,.65,.68,.7,.75]:
  for p in [.35,.4,.45,.5,.55,.6]:
   tp,fp,dice=metrics(c,p,mode)
   if fp<=base[1] and tp>=base[0]:grid.append((dice,tp,-fp,c,p,mode))
print(sorted(grid,reverse=True)[:6])
