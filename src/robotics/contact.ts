import {zero,unit,dot,cross,scale,sub,plus,add,norm2,type V,X,Y,Z} from '../math/linear.ts'
import {inner,axpy,type Vec} from '../math/sparse.ts'
import type {Factor} from '../math/dense.ts'
import {worldPoint,FloatingTree,pointVelocity,type SystemPose} from '../multibody/floating.ts'
import type {Terrain} from '../environment/terrain.ts'

export type Pad={link:number;center:V;r:number;k:number;d:number;area:number;foot?:number;chain:number}
export type FootReading={p:V;force:V;pressure:number;gap:number;slip:number}
export type CollisionSite={a:Pad;b?:Pad;p:V;n:V;gap:number;mu:number;k:number;d:number;id:number}
export function sites(links:FloatingTree,k:SystemPose,pads:Pad[],ground:Terrain,h:number,self:boolean){
 const rows:CollisionSite[]=[],pos=pads.map(p=>worldPoint(k[p.link],p.center))
 const gaps:number[]=[]
 for(let i=0;i<pads.length;i++){
  const a=pads[i],q=pos[i],y=ground.height(q[0],q[2])
  const nearest=ground.spec.deck||ground.spec.stairs||ground.spec.stones&&q[1]-y<a.r+.02?ground.near(q,a.r):undefined
  const n=nearest?.n??ground.normal(q[0],q[2]),gap=(nearest?.dist??(q[1]-y)*n[1])-a.r
  gaps.push(gap)
  if(gap<.001||gap+h*dot(pointVelocity(k[a.link],q),n)<.0005){
   rows.push({a,p:plus(q,n,-a.r),n,gap,mu:ground.spec.road.grip,k:a.k,d:a.d,id:i})
  }
  if(!self)continue
  for(let j=0;j<i;j++){
   const b=pads[j]
   if(a.chain===b.chain||links.links[a.link].parent===b.link||links.links[b.link].parent===a.link)continue
   const r=a.r+b.r,d=sub(q,pos[j]),d2=norm2(d)
   if(d2>=(r+.003)**2)continue
   const len=Math.sqrt(d2),normal=unit(d,Y)
   rows.push({a,b,p:plus(q,normal,-a.r+.5*(r-len)),n:normal,gap:len-r,mu:.48,
    k:a.k*b.k/(a.k+b.k),d:.5*(a.d+b.d),id:i*pads.length+j+pads.length})
  }
 }
 return {rows,gaps,pos}
}
export function contactBlock(tree:FloatingTree,k:SystemPose,site:CollisionSite,factor:Factor,h:number){
 const {a,b,n,p,gap,mu}=site
 const x=unit(plus(X,n,-n[0]),Z),z=unit(cross(x,n))
 const row=(dir:V)=>{
  const j=tree.row(k,a.link,p,dir)
  if(b)tree.row(k,b.link,p,dir,j,-1)
  const r=factor.solve(j)
  return {j,r,w:inner(j,r)}
 }
 const N=row(n),U=row(x),V=row(z)
 const K=site.k,D=site.d
 const tangent=inner(U.j,V.r),det=U.w*V.w-tangent*tangent
 if(!(det>0))throw Error('Singular pad response')
 // When a point closes an initially open gap, the dissipative velocity
 // is measured only over the part of the step spent compressing the pad.
 const compliance=1/(h*(D+K*h)),erp=gap>0?gap/h:K*gap/(D+K*h)
 let jn=0,jx=0,jz=0
 return {
  site,
  solve(u:Vec){
   const normal=Math.max(0,jn-(inner(N.j,u)+erp+compliance*jn)/(N.w+compliance))
   axpy(u,normal-jn,N.r);jn=normal
   const vx=inner(U.j,u),vz=inner(V.j,u)
   let du=jx-(V.w*vx-tangent*vz)/det,dv=jz-(U.w*vz-tangent*vx)/det
   const limit=mu*jn
   if(du*du+dv*dv>limit*limit){
    // Solve the trust region in the Delassus metric. With anisotropic
    // effective masses, Euclidean clipping of free impulses can add energy.
    const sx=U.w*jx+tangent*jz-vx,sz=tangent*jx+V.w*jz-vz
    if(!limit){du=0;dv=0}
    else{
     let lo=0,hi=Math.hypot(sx,sz)/limit
     for(let i=0;i<15;i++){
      const a=.5*(lo+hi),p=U.w+a,q=V.w+a,d=p*q-tangent*tangent
      const fx=q*sx-tangent*sz,fz=p*sz-tangent*sx
      if(fx*fx+fz*fz>limit*limit*d*d)lo=a;else hi=a
     }
     const p=U.w+hi,q=V.w+hi,d=p*q-tangent*tangent
     du=(q*sx-tangent*sz)/d;dv=(p*sz-tangent*sx)/d
    }
   }
   axpy(u,du-jx,U.r);axpy(u,dv-jz,V.r);jx=du;jz=dv
  },
  read(u:Vec){
   const v=inner(N.j,u),vx=inner(U.j,u),vz=inner(V.j,u)
   const f=scale(add(scale(n,jn),plus(scale(x,jx),z,jz)),1/h)
   const loss=-jx*vx-jz*vz
   const d0=Math.max(0,-gap),d1=Math.max(0,-gap-h*v)
   const damping=jn?D*(d1-d0)**2/h:0
   // Compression-only elements discard the unreturned elastic energy when
   // the dashpot would otherwise require tensile contact.
   const unload=!jn?.5*K*Math.max(0,d0*d0-d1*d1):0
   const discrete=jn?.5*K*(d1-d0)**2+jn*Math.max(0,gap)/h:0
   return {p,force:f,pressure:jn/h/a.area,gap,slip:Math.hypot(vx,vz),compression:d1,loss,damping,discrete,unload,normal:jn/h,
    residual:Math.abs(jn-Math.max(0,jn-(v+erp+compliance*jn)/(N.w+compliance)))/h}
  }
 }
}
export function measureSupport(rows:FootReading[],plane=0){
 let force=zero(),torque=zero()
 for(const p of rows){
  force=add(force,p.force)
  torque=add(torque,cross(sub(p.p,[0,plane,0]),p.force))
 }
 const r=force[1],valid=r>1e-5
 return {force,torque,zmp:valid?[torque[2]/r,plane,-torque[0]/r] as V:zero(),valid}
}
