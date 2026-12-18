import {type V,dot,cross,unit,sub,clamp,X,Y,add,plus,scale,norm,axes} from '../math/linear.ts'
import {patchLength,type SandSpec} from '../environment/sand.ts'
import {terrainHeight,type Terrain} from '../environment/terrain.ts'
import {referenceFlat} from './tread.ts'

export type SandPatch={width:number;length:number;spec:SandSpec}

/** Nominal footprint under a specified static load. The rear half chord
 * sees the flat tire deflection. The front spans the rise to virgin sand.
 * Equilibrate this geometric length against p = K z^n by bisection. Hold
 * length fixed during rolling, including unloading and previous tracks. */
export function referenceLength(R:number,width:number,k:number,s:SandSpec,load=k*referenceFlat){
 const d=clamp(load/k,0,.28*R)
 const chord=(y:number)=>Math.sqrt(y*(2*R-y))
 const rear=chord(d)
 if(!s.modulus||!load)return Math.max(s.dx,2*rear)
 let a=0,b=Math.min(s.limit,R-d)
 for(let i=0;i<44;i++){
  const z=(a+b)/2,L=rear+chord(d+z)
  if(width*L*s.modulus*z**s.exponent<load)a=z
  else b=z
 }
 return Math.max(s.dx,rear+chord(d+(a+b)/2))
}

/** Mean mobilized fraction for the Janosi-Hanamoto shear law integrated
 * from the leading edge to the trailing edge. u = rear displacement/K. */
export function mobilized(u:number){
 if(u<=0)return 0
 return u<.001?u*(.5+u*(-1/6+u*(1/24-u/120))):1+Math.expm1(-u)/u
}

/** Planar shear envelope, SI. The rubber limit is imposed separately.
 * Residence time uses the higher of the travel and transport speeds.
 * The lower speed bound regularizes the transition through standstill. */
export function soilShear(p:SandPatch,load:number,mu:number,vx:number,x:number,y:number,minSpeed:number){
 if(!(load>0&&mu>0&&p.length>0))return {cx:0,limit:0,ratio:0}
 const slip=Math.hypot(x,y)
 const travel=Math.max(Math.hypot(vx,y),Math.abs(vx-x),minSpeed)
 const factor=p.length/(p.spec.K*travel)
 const ratio=mobilized(slip*factor)
 const limit=mu*(load*p.spec.friction+p.spec.cohesion*p.length*p.width)
 const cx=limit*(slip>1e-12?ratio/slip:.5*factor)
 return {cx,limit,ratio}
}

/** Fixed nominal footprint for the fast model. Work in a frame tied
 * to the mean road plane. The scalar compression is the projected gap
 * between the torus support and the footprint-averaged bed. Translation,
 * camber and yaw derivatives all come from this same gap. In particular,
 * changing steering on an existing rut can require a normal moment.
 * Suitable for rolling on modest grades, not a sidewall or a vertical curb. */
export function distributedContact(road:Terrain,p:V,axle:V,com:V,R:number,width:number,k:number,nominal?:number){
 const sand=road.sand!,spec=sand.spec,t=road.spec,r=t.road
 const base=unit([-r.grade,1,-r.bank]),b=dot(base,axle),rad=width*.475
 const extent=plus(base,axle,-b),a=norm(extent),u=scale(extent,1/a)
 const arm=plus(scale(base,-rad),u,-(R-rad))
 const centre=add(p,arm),x=centre[0],z=centre[2]
 const dir=cross(base,axle),yawScale=1/(dir[0]**2+dir[2]**2)
 const length=nominal??referenceLength(R,width,k,spec)
 const {dz,gx,gz,yaw,nodes}=sand.footprint(x,z,dir,width,length)
 const d=.000025,dx=(terrainHeight(t,x+d,z)-terrainHeight(t,x-d,z))/(2*d)
 const dzBase=(terrainHeight(t,x,z+d)-terrainHeight(t,x,z-d))/(2*d)
 const n=unit([gx-dx,1,gz-dzBase])
 const height=terrainHeight(t,x,z)-dz,offset=centre[1]-height
 const gap=n[1]*offset,stiffness=k*(base[1]/n[1])**2
 const point=plus(centre,Y,-offset)
 const rotation=axes.map(axis=>{
  const da=cross(axis,axle),dc=dot(da,base)
  const ds=plus(scale(da,-b),axle,-dc)
  const du=scale(plus(ds,u,-dot(ds,u)),1/a)
  const df=cross(base,da),dYaw=(dir[0]*df[2]-dir[2]*df[0])*yawScale
  return -(R-rad)*dot(du,n)+n[1]*yaw*dYaw
 }) as V
 const moment=add(cross(sub(p,com),n),rotation)
 const couple=sub(moment,cross(sub(point,com),n)),flat=Math.max(0,-gap)
 return {n,point,dist:gap+R,nodes,dz,spec,length,width,gap,moment,couple,stiffness,
  elasticForce:stiffness*flat,energy:.5*stiffness*flat**2}
}

/** Fallback for sidewall loading and the transition to airborne states.
 * Average rut depth and
 * normal are conjugate to the distributed vertical force. Base elevation
 * and slope come from the road at the centroid. The leading half of a
 * tire in fresh sand spans the rise from the rut to the undisturbed bed.
 * Do not add that increase again on an already tracked trailing axle. */
export function sandContact(road:Terrain,p:V,axle:V,v:V,R:number,width:number,flat:number,normal:V){
 const sand=road.sand!,spec=sand.spec
 const dir=unit(cross(normal,axle),X)
 const step=dot(v,dir)<0?-R:R
 const below=sand.depth(p[0],p[2]),ahead=sand.depth(p[0]+step*dir[0],p[2]+step*dir[2])
 const reach=flat+Math.max(0,below-ahead)
 const length=Math.max(spec.dx,.5*(patchLength(R,flat)+patchLength(R,reach)))
 const x=p[0]-normal[0]*R,z=p[2]-normal[2]*R,d=.00025
 function sample(x:number,z:number){
  const {dz,gx,gz,nodes}=sand.footprint(x,z,dir,width,length)
  const t=road.spec
  const dx=(terrainHeight(t,x+d,z)-terrainHeight(t,x-d,z))/(2*d)
  const dzBase=(terrainHeight(t,x,z+d)-terrainHeight(t,x,z-d))/(2*d)
  const n=unit([gx-dx,1,gz-dzBase])
  const point:V=[x,terrainHeight(t,x,z)-dz,z]
  return {n,point,dist:dot(sub(p,point),n),nodes,dz,spec,length,width}
 }
 let contact=sample(x,z)
 // Damped correction to the surface normal. Avoid unbounded extrapolation
 // on the edge of a rut or across a narrow bump.
 for(let i=0;i<2;i++){
  const {n,point,dist}=contact,r=clamp(dist,0,R)
  const dx=p[0]-r*n[0]-point[0],dz=p[2]-r*n[2]-point[2]
  if(dx*dx+dz*dz<1e-9)break
  contact=sample(point[0]+.35*dx,point[2]+.35*dz)
 }
 return contact
}
