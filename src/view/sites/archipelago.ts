import {ReefGrid} from '../../hydro/reef.ts'
import {reefVertices,waterIndices} from '../shore-grid.ts'
import {surfacing} from './fabric.ts'
import {spray} from './spray.ts'
import * as T from 'three'
import type {Frame} from '../../experiments/lab.ts'
import {islands,blend} from '../../missions/passage.ts'

export function archipelago(root:T.Object3D,chart:number,step:number,redraw:()=>void,showGuides=()=>true){
 const terrain=islands(chart)
 const stone=surfacing('stone',redraw,.84)
 stone.vertexColors=true
 stone.metalness=0
 stone.roughness=.78
 stone.envMapIntensity=1.18
 const rings=terrain.map(({x,z,r},i)=>{
  const colors:number[]=[],uv:number[]=[]
  const {vertices,width}=reefVertices(new ReefGrid(i,{x,z,r}),step)
  for(let p=0;p<vertices.length;p+=3){
   const u=vertices[p],h=vertices[p+1],v=vertices[p+2]
   uv.push(.54*u+.12*h,-.54*v+.22*h)
   const seam=Math.sin(7*u-9*v+Math.sin(12*v+i))*.5+Math.sin(4*u+5*v)*.5
   const c=new T.Color(h<-.11?0xafb7a1:h<.07?0x90918b:h<.19?0xbfbbb1:h<.38||seam>.3?0xfff7ef:h<.57?0xcfd6b9:0x9baf7a)
   colors.push(...c.multiplyScalar(.98+.1*seam).toArray())
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(vertices,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(waterIndices(width));geo.computeVertexNormals()
  const land=new T.Mesh(geo,stone)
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
 const drops=spray(root,terrain)
 const route=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0x7df6ee,dashSize:.56,gapSize:.36}))
 const points=new T.BufferAttribute(new Float32Array(121*3),3)
 route.geometry.setAttribute('position',points)
 route.frustumCulled=false
 root.add(route)
 let stamp=''
 return ({extra:a,surf}:Frame)=>{
  drops(surf)
  route.visible=showGuides()
  for(let i=0;i<rings.length;i++)rings[i].visible=route.visible&&!!(a.knownMask&(1<<i))
  const start=Math.floor(a.advance*4)/4,key=start+'-'+a.knownMask
  if(key===stamp)return
  stamp=key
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
