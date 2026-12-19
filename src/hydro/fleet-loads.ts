import {type V,rotate,sub,clamp,dot,scale,X} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
import type {Incident} from './sea.ts'
import {diameter,diskFraction} from './propulsion.ts'
import {FleetField,clearWater,sourceStride,sourceDt,memoryTime} from './fleet-field.ts'
import {motorPosition} from '../models/vessel.ts'
import type {Coast} from './coast.ts'
import type {Reef} from '../missions/passage.ts'

const signs=[-1,1] as const
const g=9.81,chi=93,damping=12
export type WaterLoad={
 eta:number;flow:number;jet:number;df:number;roll:number;pitch:number;yaw:number
}
function blank():WaterLoad{return {eta:0,flow:0,jet:0,df:0,roll:0,pitch:0,yaw:0}}

/** Body loads use immutable, earlier releases throughout a substep.
 * Commands are referenced to ground speed; drag is water-relative.
 * Streams on opposite sides of a catamaran may have different velocities. */
export class FleetLoads{
 readonly field:FleetField
 readonly loads:WaterLoad[]
 readonly history:Float32Array[]=[]
 readonly motors:V[]
 private sea:Incident
 private coast?:Coast
 private mode:number
 private freeboard:number
 private sum:Float64Array
 private elapsed=0
 private water=clearWater()
 constructor(count:number,sea:Incident,freeboard:number,center:V,mode:number,terrain:Reef[]=[],coast?:Coast){
  this.coast=coast
  this.sea=sea;this.mode=mode;this.freeboard=freeboard
  this.field=new FleetField(terrain)
  this.motors=[sub(motorPosition(0),center),sub(motorPosition(1),center)]
  this.loads=Array.from({length:count},blank)
  this.sum=new Float64Array(1+count*sourceStride)
 }
 begin(t:number){
  // Freeze the water once per dynamics substep, never once per hull.
  this.field.rebuild(this.history,t)
 }
 apply(i:number,b:Body,t:number,h:number,drive:number,moment:number){
  const sea=this.sea,water=this.water,s=this.sum,k=i*sourceStride+1
  const nose=rotate(b.q,X),side=rotate(b.q,[0,0,1])
  const length=Math.max(1e-6,Math.hypot(nose[0],nose[2]))
  const m=b.mass*.25,draft=g/chi
  const q=this.loads[i]
  s[k]+=b.p[0]*h;s[k+1]+=b.p[2]*h
  s[k+2]+=nose[0]/length*h;s[k+3]+=nose[2]/length*h
  let eta2=0,flow2=0,jet2=0,fx=0,fy=0,fz=0,mx=0,my=0,mz=0
  for(const sign of signs){
   const disk=sign<0?0:1
   for(const end of signs){
    const x=.44*end,z=.24*sign
    const p=b.world([x,-this.freeboard,z]),vel=b.velocityAt(p)
    let eta=sea.level(p[0],p[2],t)
    const base=sea.velocity([p[0],-.075,p[2]],t)
    const w=this.field.sample(p[0],p[2],i,this.mode,.075,water)
    const shelf=this.coast?.sample(p[0],p[2])
    if(shelf){
     const r=shelf.weight,a=1-r
     eta=a*eta+r*shelf.eta
     base[0]=a*base[0]+r*shelf.ux;base[1]*=a;base[2]=a*base[2]+r*shelf.uz
     w.eta*=a;w.vertical*=a;w.gx*=a;w.gz*=a;w.ux*=a;w.uz*=a;w.jetX*=a;w.jetZ*=a
    }
    const ux=w.ux+w.jetX,uz=w.uz+w.jetZ
    const d=eta-p[1]
    const a=g+chi*d-damping*(vel[1]-base[1])
    // A shallow column cannot supply a full draft's hydrostatic support.
    // In particular the elevation of exposed rock is not a waterline.
    const column=shelf?1-shelf.weight*(1-clamp(shelf.depth/draft,0,1)):1
    const wet=column*clamp(1+(d+w.eta)/draft,0,1)
    const lift=wet>0?m*column*clamp(a+chi*w.eta+damping*w.vertical,0,3*g):0
    // The pressure gradient and the velocity on a patch are evaluated
    // at the same effective submergence. Retain the vertical spring law.
    const vx=dot(vel,nose)-dot(base,nose),vz=dot(vel,side)-dot(base,side)
    const surge=vx-ux*nose[0]-uz*nose[2],sway=vz-ux*side[0]-uz*side[2]
    s[k+4]+=.25*surge*h
    const drag=-1.25*wet*surge*Math.abs(surge),lateral=-18*wet*sway
    s[k+11]-=drag*surge*h
    const px=-m*g*wet*w.gx,pz=-m*g*wet*w.gz
    b.applyForce([drag*nose[0]+lateral*side[0]+px,lift,drag*nose[2]+lateral*side[2]+pz],p)
    // Difference from undisturbed-water loads at the SAME instantaneous
    // body state. This does not include the controller's subsequent action.
    const stillWet=column*clamp(1+d/draft,0,1)
    const ds=drag+1.25*stillWet*vx*Math.abs(vx),dl=lateral+18*stillWet*vz
    const dx=ds*nose[0]+dl*side[0]+px,dy=lift-(stillWet>0?m*column*clamp(a,0,3*g):0)
    const dz=ds*nose[2]+dl*side[2]+pz
    fx+=dx;fy+=dy;fz+=dz
    const rx=p[0]-b.p[0],ry=p[1]-b.p[1],rz=p[2]-b.p[2]
    mx+=ry*dz-rz*dy;my+=rz*dx-rx*dz;mz+=rx*dy-ry*dx
    eta2+=w.eta*w.eta;flow2+=ux*ux+uz*uz;jet2+=w.jetX*w.jetX+w.jetZ*w.jetZ
   }
   const motor=b.world(this.motors[disk])
   const level=sea.level(motor[0],motor[2],t)
   const diskDepth=Math.max(0,level-motor[1])
   const w=this.field.sample(motor[0],motor[2],i,this.mode,diskDepth,water)
   const shelf=this.coast?.sample(motor[0],motor[2])
   const f=shelf?.weight??0
   const stillDepth=level+f*((shelf?.eta??level)-level)-motor[1]
   const depth=stillDepth+(1-f)*w.eta
   const current=sea.velocity([motor[0],-diskDepth,motor[2]],t)
   const sternFlow=(1-f)*(dot(current,nose)+(w.ux+w.jetX)*nose[0]+w.vertical*nose[1]+(w.uz+w.jetZ)*nose[2])
     +f*((shelf?.ux??0)*nose[0]+(shelf?.uz??0)*nose[2])
   s[k+12+2*disk]+=motor[0]*h;s[k+13+2*disk]+=motor[2]*h
   const requested=clamp(drive/2+sign*moment/(this.motors[1][2]-this.motors[0][2]),-32,55)
   const radius=.5*diameter
   // Intersect the disk with the water slab, excluding buried blades.
   const immersed=shelf?diskFraction(shelf.eta-motor[1],radius)-diskFraction(shelf.eta-motor[1]-shelf.depth,radius):0
   const area=(eta:number)=>(1-f)*diskFraction(eta-motor[1],radius)+f*immersed
   const force=requested*area(level+w.eta)
   const change=force-requested*area(level)
   if(change){
    const dx=change*nose[0],dy=change*nose[1],dz=change*nose[2]
    const rx=motor[0]-b.p[0],ry=motor[1]-b.p[1],rz=motor[2]-b.p[2]
    fx+=dx;fy+=dy;fz+=dz
    mx+=ry*dz-rz*dy;my+=rz*dx-rx*dz;mz+=rx*dy-ry*dx
   }
   b.applyForce(scale(nose,force),motor)
   s[k+5+disk]+=force*h
   s[k+7+disk]+=Math.max(0,depth)*h
   s[k+9+disk]+=(dot(b.velocityAt(motor),nose)-sternFlow)*h
  }
  q.eta=.5*Math.sqrt(eta2);q.flow=.5*Math.sqrt(flow2);q.jet=.5*Math.sqrt(jet2)
  q.df=Math.sqrt(fx*fx+fy*fy+fz*fz)
  q.roll=mx*nose[0]+my*nose[1]+mz*nose[2];q.pitch=mx*side[0]+my*side[1]+mz*side[2]
  q.yaw=my
 }
 end(t:number,h:number){
  this.elapsed+=h
  if(this.elapsed<sourceDt-1e-9)return
  const a=new Float32Array(this.sum.length)
  a[0]=t-.5*this.elapsed
  for(let i=1;i<a.length;i++)a[i]=this.sum[i]/this.elapsed
  for(let i=3;i<a.length;i+=sourceStride){
   const l=Math.hypot(a[i],a[i+1])
   if(l>1e-6){a[i]/=l;a[i+1]/=l}
   else{a[i]=1;a[i+1]=0}
  }
  this.history.unshift(a)
  while(this.history.length&&t-this.history.at(-1)![0]>memoryTime)this.history.pop()
  this.sum.fill(0);this.elapsed=0
 }
}
