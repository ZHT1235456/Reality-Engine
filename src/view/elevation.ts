import * as T from 'three'
import {type Frame} from '../experiments/lab.ts'
import {type ElevationFrame} from '../sensors/elevation.ts'
import {lastElevation} from '../sensors/export.ts'
import {type Legend,colorAt} from './fields.ts'
import {theme} from '../ui/themes.ts'

const ink=['#494d9f','#3678de','#29bada','#51dfb3','#caff55']
const fade=['#90f1c0','#31a5ff','#9761d6','#fc6e99','#ffb672']
export class ElevationView{
 group=new T.Group()
 tiles:T.InstancedMesh
 aims:T.Mesh[]=[]
 legend?:Legend
 packet?:ElevationFrame
 mode=''
 constructor(root:T.Group,d:number,human:boolean){
  root.add(this.group)
  const plane=new T.PlaneGeometry(d*.91,d*.91).rotateX(-Math.PI/2)
  const m=new T.MeshBasicMaterial({transparent:true,opacity:.83,toneMapped:false,side:T.DoubleSide,depthWrite:false,fog:false})
  m.onBeforeCompile=s=>{
   // Depth offset only. Do not displace the samples physically.
   s.vertexShader=s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ngl_Position.z-=0.000009*gl_Position.w;')
  }
  this.tiles=new T.InstancedMesh(plane,m,Math.ceil(1.88/d)*Math.ceil(1.12/d))
  this.tiles.instanceMatrix.setUsage(T.DynamicDrawUsage)
  this.tiles.frustumCulled=false;this.tiles.raycast=()=>{};this.tiles.renderOrder=18;this.tiles.count=0
  this.group.add(this.tiles)
  for(let i=0;i<(human?2:4);i++){
   const g=new T.RingGeometry(.89,1,48).rotateX(-Math.PI/2).scale(human?.106:.037,1,human?.048:.037)
   const ring=new T.Mesh(g,new T.MeshBasicMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,toneMapped:false}))
   ring.material.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ngl_Position.z-=0.000018*gl_Position.w;')
   }
   ring.raycast=()=>{};ring.renderOrder=19;this.group.add(ring);this.aims.push(ring)
  }
  this.group.visible=false
 }
 update(frame:Frame,history:Frame[],index:number,mode:string){
  const packet=mode.startsWith('map:')?lastElevation(history,index):undefined
  this.group.visible=!!packet
  if(!packet){this.mode='';this.legend=undefined;return}
  const f=frame.values
  for(const [j,aim] of this.aims.entries()){
   aim.position.set(f['aimX'+j],f['aimY'+j],f['aimZ'+j])
   const material=aim.material as T.MeshBasicMaterial
   material.color.set(f['swing'+j]?theme().accent:0xffffff)
   aim.visible=!!f.active&&!!f.mapEnabled&&!!f.placement
  }
  if(this.packet===packet&&this.mode===mode)return
  this.packet=packet;this.mode=mode
  const {nx,nz,spacing:d,mean,sigma,age,x0,z0}=packet
  const c=mode==='map:height'?mean:mode==='map:sigma'?sigma:age
  const colors=c===mean?ink:fade
  let lo=Infinity,hi=-Infinity
  for(let j=0;j<c.length;j++)if(sigma[j]){lo=Math.min(lo,c[j]);hi=Math.max(hi,c[j])}
  if(!Number.isFinite(lo+hi)){this.tiles.count=0;this.legend=undefined;return}
  if(c===mean){
   const mid=(lo+hi)*.5,h=Math.max(.0125,.5*(hi-lo));lo=mid-h;hi=mid+h
  }else{lo=0;hi=Math.max(c===sigma?.005:1,hi)}
  const m=new T.Matrix4(),color=new T.Color(),basis=colors.map(s=>new T.Color(s))
  let n=0
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
   const k=i*nz+j
   if(!sigma[k])continue
   this.tiles.setMatrixAt(n,m.makeTranslation(x0+i*d,mean[k],z0+j*d))
   this.tiles.setColorAt(n++,colorAt(basis,(c[k]-lo)/(hi-lo),color))
  }
  this.tiles.count=n
  this.tiles.instanceMatrix.needsUpdate=true
  if(this.tiles.instanceColor)this.tiles.instanceColor.needsUpdate=true
  const v=c===age?1:1000
  this.legend={lo:lo*v,hi:hi*v,colors,unit:c===age?'s':'mm',
   label:c===mean?'高程估计':c===sigma?'高程标准差':'建图时的观测年龄'}
 }
}
