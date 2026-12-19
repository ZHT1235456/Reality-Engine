import {shoreRadius} from '../../hydro/fleet-wake.ts'
import * as T from 'three'
import type {Frame} from '../../experiments/lab.ts'
import {islands,blend} from '../../missions/passage.ts'

export function archipelago(root:T.Object3D,chart:number){
 const terrain=islands(chart)
 const rings=terrain.map(({x,z,r},i)=>{
  const vertices:number[]=[],colors:number[]=[],index:number[]=[]
  const n=72
  for(let j=0;j<=20;j++)for(let k=0;k<n;k++){
   const a=k*Math.PI*2/n,t=j/20
   const radius=t*shoreRadius(r,a,i)
   const u=radius*Math.cos(a),v=radius*Math.sin(a)
   const ridges=.13*Math.sin(5*u+i)*Math.cos(4*v)+.055*Math.sin(11*u+7*v)
   const h=(1-t*t)*(.72+.24*Math.sin(2*u+v+i)+ridges)-.09
   vertices.push(x+u,h,z+v)
   const c=new T.Color(h<.015?0x827867:h<.14?0xe3cf9f:h<.32||ridges>.06?0x827e71:h<.57?0x78804b:0x415d3d)
   colors.push(...c.multiplyScalar(.93+ridges).toArray())
   const p=j*n+k,q=j*n+(k+1)%n
   if(j)index.push(p-n,q-n,p,p,q-n,q)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setIndex(index);geo.computeVertexNormals()
  const land=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,roughness:1,flatShading:true}))
  land.receiveShadow=land.castShadow=true
  root.add(land)
  const outline=new T.BufferGeometry().setFromPoints(Array.from({length:97},(_,k)=>{
   const a=k*Math.PI/48
   return new T.Vector3(x+(r+.22)*Math.cos(a),.14,z+(r+.22)*Math.sin(a))
  }))
  const line=new T.Line(outline,new T.LineDashedMaterial({color:0xffcf82,dashSize:.28,gapSize:.18,transparent:true,opacity:.78}))
  line.computeLineDistances();root.add(line)
  return line
 })
 const route=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0x7df6ee,dashSize:.56,gapSize:.36}))
 const points=new T.BufferAttribute(new Float32Array(121*3),3)
 route.geometry.setAttribute('position',points)
 route.frustumCulled=false
 root.add(route)
 let stamp=''
 return ({extra:a}:Frame)=>{
  const start=Math.floor(a.advance*4)/4,key=start+'-'+a.knownMask
  if(key===stamp)return
  stamp=key
  rings.forEach((ring,i)=>ring.visible=!!(a.knownMask&(1<<i)))
  for(let i=0;i<points.count;i++){
   const x=start+i*.25
   let z=0
   for(let j=0;j<terrain.length&&a['cross'+j]!==undefined;j++)z+=blend(x,a['cross'+j])*a['shift'+j]
   points.setXYZ(i,x,.14,z)
  }
  points.needsUpdate=true
  route.computeLineDistances()
 }
}
