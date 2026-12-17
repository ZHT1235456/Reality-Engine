import {type TerrainSpec,terrainAxes,terrainHeight} from './terrain.ts'
import {type V,scale} from '../math/linear.ts'
import {type SystemPose,worldPoint} from '../multibody/floating.ts'
import type {Pad} from '../robotics/contact.ts'
import {RayScene} from '../geometry/rays.ts'
import {OpticalWorld} from '../sensors/optics.ts'

type Occluder={p:V;r:number}

/** Only hard returns from the terrain enter the ranging channel. The
 * projected self-mask uses the same spherical supports as the foot solver.
 * Other limbs are held for one output interval during a rolling scan. */
class WalkerScene extends RayScene{
 limbs:Occluder[]=[]
 selfId=0
 override query(p:V,d:V,limit=Infinity,simple=false){
  const h=super.query(p,d,limit,simple)
  for(const {p:v,r} of this.limbs){
   const x=p[0]-v[0],y=p[1]-v[1],z=p[2]-v[2]
   const a=x*d[0]+y*d[1]+z*d[2]
   if(a>=0||-a-r>=h.t)continue
   const s=a*a+r*r-(x*x+y*y+z*z)
   if(s>0){
    const t=-a-Math.sqrt(s)
    if(t>1e-7&&t<h.t){
     h.id=this.selfId;h.t=t
     h.n=scale([x+d[0]*t,y+d[1]*t,z+d[2]*t],1/r)
    }
   }
  }
  return h
 }
}
export class WalkingGround extends OpticalWorld{
 override scene=new WalkerScene()
 constructor(spec:TerrainSpec){
  super()
  if(spec.soil)throw Error('Optical ground does not support moving ruts')
  const {xs,zs}=terrainAxes(spec)
  const ids=['试验路面','踏步立面','踏步前缘'].map((name,i)=>this.finish({name,color:[0x394958,0x536475,0xd6ef89][i],infrared:[.26,.21,.51][i],mark:'concrete'}))
  const row=(x:number)=>zs.map(z=>[x,terrainHeight(spec,x,z),z] as V)
  let prev=row(xs[0])
  for(let i=1;i<xs.length;i++){
   const next=row(xs[i])
   let id=ids[0]
   if(spec.stairs){
    const s=spec.stairs
    const u=(xs[i]+xs[i-1])*.5-s.first,k=Math.round(u/s.pitch)
    const delta=(u-s.pitch*k)*Math.sign(s.rise)
    if(Math.abs(prev[0][1]-next[0][1])>1e-8)id=ids[1]
    else if(k>=0&&k<s.count&&delta>=0&&delta<.015)id=ids[2]
   }
   for(let j=1;j<zs.length;j++){
    const a=prev[j-1],c=next[j]
    this.scene.triangle(id,{a,b:prev[j],c})
    this.scene.triangle(id,{a,b:c,c:next[j-1]})
   }
   prev=next
  }
  this.scene.selfId=this.finish({name:'自身遮挡',color:0x667582,infrared:0})
  this.scene.finish()
 }
 occlude(k:SystemPose,pads:Pad[],mount:number){
  const a=this.scene.limbs
  let n=0
  for(const v of pads)if(v.link!==mount){
   if(!a[n])a[n]={p:[0,0,0],r:v.r}
   a[n].p=worldPoint(k[v.link],v.center);n++
  }
  a.length=n
 }
}
