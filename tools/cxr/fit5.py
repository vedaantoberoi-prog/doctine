"""Train a regularized binary fusion head. No access to test predictions."""
import numpy as np, json, hashlib
from pathlib import Path
data=Path('../train5.json').read_bytes()
rows=json.loads(data)
assert len(rows)==len(set(r['digest'] for r in rows))==104
assert sum(r['positive'] for r in rows)==52
X=np.array([r['x'] for r in rows])
y=np.array([r['positive'] for r in rows],float)
scale=X.std(0).clip(.01)
A=np.column_stack([(X-X.mean(0))/scale,np.ones(len(X))])
w=np.zeros(A.shape[1])
reg=np.diag([2.]*6+[0.])
for i in range(40):
 p=1/(1+np.exp(-A@w))
 grad=A.T@(p-y)+reg@w
 H=A.T@((p*(1-p))[:,None]*A)+reg
 w-=np.linalg.solve(H,grad)
 if np.linalg.norm(grad)<1e-8:break
assert np.linalg.norm(grad)<1e-7
coef=w[:-1]/scale
bias=float(w[-1]-coef@X.mean(0))
assert np.allclose(A@w,X@coef+bias)
print('steps',i+1,'weights',coef,bias)
# Training-only operating point, no extra marks on the development controls.
cutoff=float((A@w)[y==0].max()+.01)
out=dict(cutoff=cutoff,coef=coef.tolist(),bias=bias,trainingSHA256=hashlib.sha256(data).hexdigest())
Path('../head5.json').write_text(json.dumps(out))
# Freeze the learned coefficients for the worker before testing.
Path('public/dicom/ai/fusion5.js').write_text("""'use strict'
// Learned logit for an additional mark, never displayed as probability.
function fusion5(features) {
 const head="""+json.dumps(out)+"""
 if(features.length!==6||!features.every(Number.isFinite))throw Error('Invalid CXR features')
 return features.reduce((z,x,i)=>z+x*head.coef[i],head.bias)>=head.cutoff
}
""",encoding='utf8')
