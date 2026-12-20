import * as T from "./three169.js";
export function studio(scene,meshes){
 const V=(...xyz)=>new T.Vector3(...xyz)
 const group=()=>{const g=new T.Group();scene.add(g);return g}
 const arteries=group(),veins=group(),pacemaker=group(),braces=group(),gums=group(),eyes=group(),particles=[]
 function part(parent,geo,pos,color,metal=0){
  const m=new T.Mesh(geo,new T.MeshStandardMaterial({color,metalness:metal,roughness:.35}))
  parent.add(m);m.position.set(...pos);return m
 }
 function oval(parent,p,size,c,metal){
  const m=part(parent,new T.SphereGeometry(1,36,24),p,c,metal);m.scale.set(...size);return m
 }
 function tube(parent,points,r,c){
  const path=new T.CatmullRomCurve3(points.map(p=>V(...p)))
  const m=part(parent,new T.TubeGeometry(path,Math.max(18,points.length*6),r,10,false),[0,0,0],c)
  return {m,path}
 }
 function vessel(parent,points,r){
  const red=parent===arteries
  const {m,path}=tube(parent,points,r,red?0xc62939:0x1669b2)
  Object.assign(m.material,{transparent:true,opacity:.61,depthWrite:false})
  const count=Math.max(2,Math.ceil(path.getLength()/38))
  const beads=new T.InstancedMesh(new T.SphereGeometry(Math.max(3.6,r*1.04),10,8),new T.MeshBasicMaterial({color:red?0xffc1a0:0x8aebff}),count)
  parent.add(beads);particles.push({path,beads,count,red,length:path.getLength()})
 }
 // Illustrative systemic pathways in atlas coordinates. No simulated measurements.
 vessel(arteries,[[8,1320,51],[8,1360,44],[18,1385,18],[25,1350,-12],[13,1230,-22],[10,1100,-26],[6,989,-22]],8)
 vessel(veins,[[-12,973,-18],[-16,1130,-12],[-13,1260,9],[-10,1309,38]],8)
 vessel(veins,[[-16,1398,38],[-16,1350,38],[-10,1319,36]],6)
 for(const s of [-1,1]){
  for(const ven of [false,true]){
   const p=ven?veins:arteries,x=ven?-16:12,z=ven?13:0
   function branch(points,r){vessel(p,ven?points.reverse():points,r)}
   branch([[x,ven?1398:1380,36],[s*48,ven?1385:1400,32+z],[s*123,ven?1376:1390,18+z],[s*(ven?153:166),1320,20+z],[s*(ven?192:205),1135,27+z],[s*(ven?233:246),931,55+z],[s*259,860,67+z]],5)
   branch([[x,ven?1398:1380,36],[s*(ven?44:31),1420,34+z],[s*(ven?47:34),1500,34+z],[s*(ven?55:42),1550,23+z]],4)
   branch([[ven?-12:6,ven?973:989,-19],[s*57,915,15+z],[s*(ven?69:82),827,44+z],[s*(ven?57:70),654,19+z],[s*(ven?65:78),475,-15+z],[s*(ven?69:82),260,4+z],[s*77,90,12+z]],5)
  }
 }
 oval(pacemaker,[99,1367,97],[25,24,6],0xb3cee0,.6)
 part(pacemaker,new T.BoxGeometry(28,9,9),[95,1390,97],0xc3e0e1,.35)
 for(const side of [1,-1])tube(pacemaker,[[94+side*5,1392,97],[73,1396+side*4,88],[45,1391,55+side*3],[-14+side*2,1382,39],[-18+side*2,1330,36],side>0?[15,1274,68]:[-9,1320,54]],1.35,0xe7e2c9)
 for(const level of ['upper','lower']){
  const points=[],arch=[]
  for(const m of meshes.filter(x=>x.name.includes(level)&&/incisor tooth|canine tooth/.test(x.name))){
   const p=[m.position.x,level==='upper'?1536:1525,m.position.z+m.geometry.boundingBox.max.z+1]
   if(/canine/.test(m.name))p[0]+=Math.sign(p[0])*3
   points.push(p)
   part(braces,new T.BoxGeometry(3.4,3,2.3),p,0xb7cbd5,.42)
  }
  for(const tooth of meshes.filter(m=>m.name.includes(level)&&m.name.endsWith(' tooth'))){
   const p=tooth.position
   arch.push([p.x,level==='upper'?1551:1512,p.z])
  }
  arch.sort((a,b)=>Math.atan2(a[0],a[2]-50)-Math.atan2(b[0],b[2]-50))
  if(arch.length){
   const gum=tube(gums,arch,7,0xa65159).m
   gum.scale.y=1.6;gum.position.y=-.6*arch[0][1]
  }
  tube(braces,points.sort((a,b)=>a[0]-b[0]),.42,0xd5efff)
 }
 for(const side of [-1,1]){
  const x=side*31
  const eye=oval(eyes,[x,1594,84],[12,12,12],0xece8de)
  eye.name=side>0?'Left eye':'Right eye'
  eye.userData={layer:3,i:meshes.length}
  eye.geometry.scale(12,12,12);eye.scale.setScalar(1);eye.geometry.computeBoundingBox()
  meshes.push(eye)
  oval(eyes,[x,1594,95],[6,6,1.7],0x306357)
  oval(eyes,[x,1594,96.4],[2.6,2.6,.6],0x111a1e)
  tube(eyes,[[x,1594,74],[x*.82,1593,60],[x*.45,1593,52]],2,0xe2b27d)
 }

 // Approximate epicardial branches follow the reference surface. They deform
 // with the same local-space shader as the heart and are not scan-derived.
 const wall=meshes.find(m=>m.name==='Heart wall')
 const branches=group(),ray=new T.Raycaster()
 wall.updateMatrixWorld()
 function surface(points,r,color){
  const path=new T.CatmullRomCurve3(points.map(([x,y])=>V(x,y,180)))
  const hits=[]
  for(const p of path.getPoints(24)){
   ray.set(p,V(0,0,-1))
   const hit=ray.intersectObject(wall,false)[0]
   if(hit)hits.push(hit.point.sub(wall.position).toArray())
  }
  if(hits.length<3)return
  const {m}=tube(branches,hits,r,color)
  m.position.copy(wall.position);m.name='Heart wall'
 }
 const crimson=0x9f1322,blue=0x45698b
 surface([[18,1343],[21,1324],[25,1310],[38,1295],[54,1276],[62,1261]],2.1,crimson)
 surface([[25,1312],[36,1308],[58,1304],[70,1294]],1.25,crimson)
 surface([[36,1297],[51,1293],[60,1286]],1,crimson)
 surface([[34,1301],[32,1284],[40,1270]],1.1,crimson)
 surface([[23,1327],[36,1321],[54,1323],[68,1314]],1.8,blue)
 surface([[62,1267],[49,1288],[36,1303],[32,1314],[41,1321]],1.55,blue)
 surface([[4,1343],[-1,1327],[-15,1317],[-23,1299],[-20,1277],[-8,1262]],2.1,crimson)
 surface([[-22,1298],[-5,1282],[18,1263]],1.2,crimson)
 surface([[-16,1308],[-5,1295],[9,1290]],1,blue)

 const clock={value:0},breath={value:0}
 for(const m of [...meshes,...branches.children]){
  if(!/Heart wall| lung$/.test(m.name)&&![1,2].includes(m.userData.layer))continue
  const organ=m.name==='Heart wall'?1:m.name.endsWith(' lung')?2:3
  m.material.customProgramCacheKey=()=>String(organ)
  m.material.onBeforeCompile=s=>{
   s.uniforms.beat=clock;s.uniforms.air=breath
   s.vertexShader='uniform float beat,air; varying vec3 localP;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   localP=position;
   ${organ===1?`float contraction=beat*clamp((55.-position.y)/100.,0.,1.);
   float a=contraction*.13;
   transformed.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xz*(1.-.15*contraction);
   transformed.y+=contraction*7.;`:organ===2?`transformed.x+=air*(position.x+modelMatrix[3].x)*.037;
   transformed.y-=air*clamp((1430.-modelMatrix[3].y-position.y)*.062,0.,17.);
   transformed.z+=air*(position.z+modelMatrix[3].z+50.)*.045;`:''}`)
   s.fragmentShader='varying vec3 localP;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    float grain=fract(sin(dot(floor(localP*1.6),vec3(12.9,78.2,33.6)))*4375.545);
    diffuseColor.rgb*=.94+.12*grain;
    ${organ===3?`diffuseColor.rgb*=.92+.08*sin(localP.x*2.2+localP.z*1.5+sin(localP.y*.075)*2.);`:''}`)
  }
 }


 // Batch atlas triangle edges in patient-space reference coordinates.
 const lines=[]
 for(const m of meshes.filter(m=>m.userData.layer===0&&m.position.y>850)){
  const g=m.geometry,idx=g.index.array,pos=g.attributes.position
  const stride=3*Math.max(1,Math.ceil(idx.length/3600))
  for(let i=0;i<idx.length;i+=stride){
   for(const j of [idx[i],idx[i+1],idx[i+1],idx[i+2]]){
    lines.push(m.position.x+pos.getX(j),m.position.y+pos.getY(j),m.position.z+pos.getZ(j))
   }
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(lines,3))
 const wire=new T.LineSegments(g,new T.LineBasicMaterial({color:0xf7fffa,blending:T.AdditiveBlending,opacity:.062,transparent:true,depthWrite:false}))
 scene.add(wire)

 function show(next){
  wire.visible=next==='mesh'
  branches.visible=['heart','pacemaker','flow','organ','mesh','peel'].includes(next)

  arteries.visible=next==='flow'||next==='arteries'
  veins.visible=next==='flow'||next==='veins'
  pacemaker.visible=next==='pacemaker'
  gums.visible=next==='teeth'||next==='braces'
  braces.visible=next==='braces'
  eyes.visible=next==='eyes'
 }
 show('')
 const matrix=new T.Matrix4()
 function tick(t,heart,lung,flowTime=t){
  const phase=flowTime
  const cycle=(t%930)/930
  clock.value=heart?(cycle<.45?Math.pow(Math.sin(Math.PI*cycle/.45),1.35):0):0
  breath.value=lung?.5-.5*Math.cos(t*.00138):0
  for(const {path,beads,count,red,length} of particles){
   if(!beads.parent.visible)continue
   for(let i=0;i<count;i++){
    const p=path.getPointAt(((phase*(red?.135:.09)+(red?5*Math.sin(phase*.00675):0))/length+i/count)%1)
    beads.setMatrixAt(i,matrix.makeTranslation(p.x,p.y,p.z))
   }
   beads.instanceMatrix.needsUpdate=true
   beads.frustumCulled=false
  }
 }
 return {show,tick,eyes}
}
