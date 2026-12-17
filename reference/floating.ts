/** Independent check of the reduced floating system using the existing spatial
 * ABA/RNEA implementation. The temporary XYZ chart is centered at the measured
 * quaternion each time to avoid gimbal singularities, even at a 90° tilt. */
import {type ArticulatedState,FloatingTree,read3} from '../src/multibody/floating.ts'
import {Tree,type Link} from '../src/multibody/spatial.ts'
import {zero,axes,diag,unrotate,Z,type V} from '../src/math/linear.ts'
export function virtualJoints(tree:FloatingTree,s:ArticulatedState,g:V){
 const r=tree.links[0]
 const virtual:Link[]=Array.from({length:5},(_,i)=>({parent:i-1,name:'world'+i,kind:i<3?'P':'R',axis:axes[i%3],offset:zero(),com:zero(),mass:0,inertia:diag(0)}))
 virtual.push({parent:4,name:r.name,kind:'R',axis:unrotate(s.q,Z),offset:zero(),rest:s.q,mass:r.mass,com:r.center,inertia:r.inertia})
 for(const l of tree.links.slice(1))virtual.push({parent:l.parent+5,name:l.name,kind:'R',axis:l.axis,offset:l.offset,rest:l.rest,mass:l.mass,com:l.center,inertia:l.inertia})
 const model=new Tree(virtual,g),q=[...s.p,...zero(),...s.j],u=[...s.u]
 const [x,y,z]=read3(u,3)
 const chart=(du:number[],sign:number)=>{
  du[3]+=sign*y*z;du[4]-=sign*x*z;du[5]+=sign*x*y
  return du
 }
 return {forward:(tau:ArrayLike<number>)=>chart(model.forward(q,u,Array.from(tau)),1),
  inverse:(du:ArrayLike<number>)=>model.inverse(q,u,chart(Array.from(du),-1))}
}
