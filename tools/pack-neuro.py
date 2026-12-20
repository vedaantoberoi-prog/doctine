"""Append selected BodyParts3D regions to the existing Doctine atlas.
Run from the app root with the source STL directory as argument (see credits).
Uses the same atlas-space transform as existing organs. Educational only.
"""
import json, struct, sys
from pathlib import Path
import numpy as np
import fast_simplification as fs
source=Path(sys.argv[1])
ids=["67943","67944","62004","61822","72975","72976","72653","72654","72655","72656","72661","72662","72665","72666","72667","72668","72669","72670","72685","72686","72687","72688","72689","72690","72717","72718","72800","72801"]
labels=dict(line.split('\t',1) for line in (source/'parts.txt').read_text().splitlines() if '\t' in line)
folder=Path('public/anatomy')
b=(folder/'atlas.bin').read_bytes()
n=struct.unpack_from('<I',b)[0]
entries=json.loads(b[4:4+n])
data=bytearray(b[4+n:])
if any(item[0]=='Cerebellum' for item in entries):
    raise ValueError('Already includes brain regions')
for key in ids:
    file=source/('FMA'+key+'.stl')
    vertices=np.fromfile(file,dtype='3f4,(3,3)f4,u2',offset=84)['f1'].reshape(-1,3)
    v,f=np.unique(vertices,axis=0,return_inverse=True)
    v=(v[:,[0,2,1]]*[1,1,-1]+[0,62,-78])*10
    v,f=fs.simplify(v.copy(),f.reshape(-1,3).astype('int32'),target_count=min(12000,max(1200,len(vertices)//18)))
    assert np.isfinite(v).all() and len(v)<65536 and f.max()<len(v) and f.min()>=0
    name=labels['FMA'+key].capitalize()
    print(name,np.round(v.min(0)/10),np.round(v.max(0)/10))
    entries.append([name,3,len(v),f.size])
    data.extend(np.rint(v).astype('<i2').tobytes())
    data.extend(f.astype('<u2').tobytes())
header=json.dumps(entries).encode()
header+=b' '*(len(header)%2)
(folder/'atlas.bin').write_bytes(struct.pack('<I',len(header))+header+data)
(folder/'names.json').write_text(json.dumps([row[0] for row in entries]+['Right eye','Left eye'],separators=(',',':')))
print(len(entries),len(data))
