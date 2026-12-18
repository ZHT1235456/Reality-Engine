import {LiftSurface} from './skin-lift.ts'
import * as T from 'three'
import {type Q,type V,Z,Y,sub,add,mul,unrotate,rotate,unit,clamp} from '../math/linear.ts'
import type {TerrainSpec} from '../environment/terrain.ts'
import {SandMap} from '../environment/sand.ts'
import type {BodyFrame,Frame} from '../experiments/lab.ts'
import {imprint,rollingContact} from '../vehicle/lug-contact.ts'
import {ceiling} from '../vehicle/sand-floor.ts'
import {rollingRadius,treadRadius} from '../vehicle/tread.ts'
import type {CadEntry,CadView} from './cad.ts'

/** A material line goes from the fixed bead to the crown at the same
 * azimuth and axial station. Sample the continuous foundation on that
 * line. Interpolating d across tread blocks artificially smears the
 * discontinuity in radius at each edge of the groove. */
export function mould(p:V,smooth:boolean){
 const [x,y,z]=p,r=Math.hypot(x,y)
 const h=clamp((r-.085)/.032,0,1)
 const outer=smooth?treadRadius:Math.max(r,rollingRadius(Math.atan2(x,y),z))
 const column:V=[x*outer/r,y*outer/r,z]
 return {column,w:h*h*(3-2*h)}
}

class RubberSkin{
 private home:T.BufferGeometry
 private flex?:LiftSurface
 private node:CadEntry
 private ids:Uint32Array
 private weights:Float32Array
 private first:number
 private end:number
 constructor(entry:CadEntry,smooth:boolean,columns:V[]){
  this.node=entry
  this.home=entry.mesh.geometry
  const src=this.home.getAttribute('position'),N=src.count
  this.ids=new Uint32Array(N);this.weights=new Float32Array(N)
  this.first=columns.length
  const ids=new Map<string,number>()
  for(let i=0;i<N;i++){
   const v:V=[src.getX(i),src.getY(i),src.getZ(i)]
   const {part}=entry
   const {column,w}=mould(add(part.p,rotate(part.q,v)),smooth)
   const key=v.join()
   let id=ids.get(key)
   if(id===undefined){
    id=columns.length
    columns.push(column);ids.set(key,id)
   }
   this.ids[i]=id;this.weights[i]=w
  }
  this.end=columns.length
 }
 relax(){this.node.mesh.geometry=this.home}
 update(q:Q,D:Float64Array,normal:V){
  let i=this.first
  while(i<this.end&&!D[i])i++
  if(i===this.end){this.relax();return}
  const {ids,weights:w}=this
  const {mesh,part}=this.node
  const dir=unrotate(mul(q,part.q),normal)
  const view=this.flex??=new LiftSurface(this.home)
  view.update(D,ids,w,dir)
  mesh.geometry=view.flex
 }
 dispose(){this.relax();this.flex?.flex.dispose()}
}

/** Modal lift for the smooth, single-coordinate model. The prescribed
 * compression is measured by WheelContact. Circular sections flatten over
 * the chord predicted by it. No per-tooth stress is implied by this lift. */
function flatten(q:Q,normal:V,compression:number,p:V[],D:Float64Array){
 const n=unrotate(q,normal),dir=unit([n[0],n[1],0],Y)
 for(let i=0;i<p.length;i++){
  D[i]=Math.max(0,compression-treadRadius-p[i][0]*dir[0]-p[i][1]*dir[1])
 }
 return rotate(q,dir)
}

type TireFrame=Pick<Frame,'tracks'|'values'>&{bodies:Record<string,Pick<BodyFrame,'p'|'q'>>}
export class TireDisplay{
 private t:TerrainSpec
 private bed=new SandMap()
 private wheels:{id:string;index:number;center:V;skin:RubberSkin[];p:V[];D:Float64Array}[]=[]
 private level:number
 private last?:TireFrame
 constructor(t:TerrainSpec,level:number,cad:Map<string,CadView>){
  this.t=t;this.level=level
  for(let index=0;index<4;index++){
   const id='wheel'+index,g=cad.get(id)
   if(!g)continue
   const p:V[]=[]
   const skin=g.entries.filter(e=>e.part.group.endsWith('轮胎')).map(e=>new RubberSkin(e,!level,p))
   this.wheels.push({id,index,center:g.model.props.center,skin,p,D:new Float64Array(p.length)})
  }
 }
 update(f:TireFrame,exploded:boolean){
  if(this.last===f&&!exploded)return
  this.last=exploded?undefined:f
  const {t:spec}=this,ground={spec}
  if(f.tracks&&this.level)this.bed.load(f.tracks)
  const r=spec.road,base=unit([-r.grade,1,-r.bank])
  for(const {id,index,center,skin,p,D} of this.wheels){
   const b=f.bodies[id]
   if(!b||exploded||!f.tracks||!rollingContact(ground,rotate(b.q,Z))){
    for(const g of skin)g.relax()
    continue
   }
   let dir=Y
   if(this.level){
    const hub=sub(b.p,rotate(b.q,center))
    imprint(spec,this.bed,hub,b.q,{p},ceiling(ground,hub[0],hub[2],.142),D)
   }else dir=flatten(b.q,base,f.values['flat'+index],p,D)
   for(const g of skin)g.update(b.q,D,dir)
  }
 }
 dispose(){for(const w of this.wheels)for(const g of w.skin)g.dispose()}
}
