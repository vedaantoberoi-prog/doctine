from accuracy import predict,root,Image,np,hashlib,json
from external import positives
from itertools import islice
def cases():
 yield from islice(positives(),28)
 for f in sorted(root.glob('MCUCXR_*_0.png'))[:28]:
  yield f.stem,np.array(Image.open(f)),None
for key,src,g in cases():
 m,s,t=predict(src)
 print(key,round(s,4),round(t,4),int((m>.5).sum()),flush=True)
