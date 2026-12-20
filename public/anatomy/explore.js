import * as T from './three169.js'

// All layer transitions use atlas meshes in the same coordinate frame.
const levels = [
  ['Outer muscles', [.06,1,.12,0]],
  ['Deep muscles', [.13,0,1,.08]],
  ['Organs', [.11,0,0,1]],
  ['Skeleton', [1,0,0,0]]
]
export function layerAt(value) {
  const depth=Math.max(0,Math.min(3,value/100))
  const from=Math.floor(depth), to=Math.min(3,from+1), t=depth-from
  const mix=t*t*(3-2*t)
  return {
    title: t===0?levels[from][0]:levels[from][0]+' → '+levels[to][0],
    opacity: levels[from][1].map((a,i)=>a+(levels[to][1][i]-a)*mix)
  }
}

// One draw call for the point study. Sample actual model vertices, not an image.
export function pointStudy(scene,meshes) {
  let cloud,colors
  function build(){
    const p=[],c=[],tint=new T.Color()
    for(const m of meshes){
      const a=m.geometry.attributes.position,layer=m.userData.layer
      const stride=Math.max(layer===0?4:5,Math.ceil(a.count/900))
      tint.setHex(layer===3?0xff9577:layer===0?0xffdab5:0xff6058)
      for(let j=0;j<a.count;j+=stride){
        p.push(a.getX(j)+m.position.x,a.getY(j)+m.position.y,a.getZ(j)+m.position.z)
        c.push(tint.r,tint.g,tint.b)
      }
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
    colors=new T.PointsMaterial({size:2.1,sizeAttenuation:false,vertexColors:true,transparent:true,
      opacity:.42,blending:T.AdditiveBlending,depthWrite:false})
    geo.setAttribute('color',new T.Float32BufferAttribute(c,3))
    cloud=new T.Points(geo,colors)
    scene.add(cloud)
  }
  return {
    show(on){if(on&&!cloud)build();if(cloud)cloud.visible=on},
    tick(t,size){if(cloud?.visible){
      colors.opacity=.105+.025*Math.sin(t*.002)
      colors.size=Math.min(5,Math.max(1.4,2450/size))
    }}
  }
}
