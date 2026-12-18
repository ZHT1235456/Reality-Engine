/** Damped differential IK. The controller consumes encoder readings and
 * proposes bounded motor rates, never writes the pose of a simulated body. */
import {type V,type M,diag,madd,outer,mv,inverse,dot,sub,rotate,scale,expQ,cross,clamp,norm,zero} from '../math/linear.ts'
import {type Pose} from '../geometry/shapes.ts'
import {type Project,pose,offset,compose,basis} from '../exchange/model.ts'

export function chain(d:Project,link:number){
 const ids:number[]=[]
 for(let i=link;i>=0;i=d.links[i].parent){
  const type=d.links[i].joint?.type
  if(type==='ball')throw Error('位置伺服暂不支持球铰')
  if(type==='hinge'||type==='slider')ids.push(i)
 }
 return ids.reverse()
}
export function forward(d:Project,q:number[]){
 const frames:Pose[]=[]
 const base=pose(zero(),basis(d.basis))
 for(let i=0;i<d.links.length;i++){
  const b=d.links[i],j=b.joint
  let p=compose(b.parent<0?base:frames[b.parent],b)
  const u=q[i]??0
  if(j?.type==='hinge'){
   const r=expQ(j.axis,u)
   p=compose(p,pose(sub(j.anchor,rotate(r,j.anchor)),r))
  }else if(j?.type==='slider')p=compose(p,pose(scale(j.axis,u)))
  frames.push(p)
 }
 return frames
}
export function jacobian(d:Project,q:number[],tool:NonNullable<Project['tool']>){
 const frames=forward(d,q),tip=offset(frames[tool.link],tool.point)
 const ids=chain(d,tool.link)
 const columns=ids.map(i=>{
  const j=d.links[i].joint!,p=frames[i]
  const axis=rotate(p.q,j.axis)
  return j.type==='hinge'?cross(axis,sub(tip,offset(p,j.anchor))):axis
 })
 return {tip,ids,columns}
}
export type Direction={rates:number[];tip:V;error:number;condition:number}
/** Scaling by the nominal actuator velocities converts mixed revolute and
 * prismatic columns to m/s. Resolve again after binding each active limit. */
export function targetRates(d:Project,q:number[],speeds:number[],tool:NonNullable<Project['tool']>,target:V,gain:number,vmax:number):Direction{
 const {tip,ids,columns}=jacobian(d,q,tool)
 const e=sub(target,tip),error=norm(e)
 let y=scale(e,Math.min(gain,vmax/Math.max(error,1e-16)))
 const weights=ids.map((i,k)=>scale(columns[k],speeds[i]))
 const lambda=Math.max(1e-6,weights.reduce((m,v)=>Math.max(m,.025*norm(v)),0))
 const rates=d.links.map(()=>0),active=ids.map(()=>true)
 let condition=0
 for(let iter=0;iter<ids.length;iter++){
  let h:M=diag(lambda*lambda)
  for(let k=0;k<ids.length;k++)if(active[k])h=madd(h,outer(weights[k],weights[k]))
  const inv=inverse(h),u=mv(inv,y)
  if(iter===0)condition=Math.sqrt((h[0]+h[4]+h[8])*(inv[0]+inv[4]+inv[8]))/3
  let worst=-1,limit=0,change=1e-10
  for(let k=0;k<ids.length;k++){
   if(!active[k])continue
   const i=ids[k],l=d.links[i].joint!.limits,max=speeds[i]
   const proposed=dot(weights[k],u)*max
   const clipped=l?clamp(gain*(l[0]-q[i]),-max,max):0
   const v=l?clamp(proposed,clipped,clamp(gain*(l[1]-q[i]),-max,max)):clamp(proposed,-max,max)
   rates[i]=v
   const gap=Math.abs(v-proposed)/Math.max(1e-9,max)
   if(gap>change){worst=k;limit=v;change=gap}
  }
  if(worst===-1)break
  active[worst]=false;y=sub(y,scale(columns[worst],limit))
 }
 return {tip,error,rates,condition}
}
