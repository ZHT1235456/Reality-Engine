import {combine} from '../geometry/shapes.ts'
import {add,scale,cross,sub,transform,zero,norm,type V} from '../math/linear.ts'
import type {Body} from './body.ts'
/** Aggregate moving parts in a common inertial frame. Central angular momentum includes internal motion. */
export function systemState(bodies:Body[]){
 const dynamic=bodies.filter(b=>b.mass>0)
 const props=combine(dynamic.map(b=>({mass:b.mass,center:b.p,inertia:transform(b.inertia,b.q)})))
 let P=zero(),L=zero(),kinetic=0
 for(const b of dynamic){
  const q=scale(b.v,b.mass)
  P=add(P,q)
  L=add(L,add(b.L,cross(sub(b.p,props.center),q)))
  kinetic+=b.energy()
 }
 return {...props,P,L,velocity:scale(P,1/props.mass),kinetic}
}
export function releaseError(a:ReturnType<typeof systemState>,b:ReturnType<typeof systemState>){
 const world=(s:{center:V;P:V;L:V})=>add(s.L,cross(s.center,s.P))
 return {mass:Math.abs(a.mass-b.mass),linear:norm(sub(a.P,b.P)),angular:norm(sub(world(a),world(b))),kinetic:Math.abs(a.kinetic-b.kinetic)}
}
