import {type V,type Q,rotation,unit,norm,scale,sub,cross,dot} from '../math/linear.ts'
import {cellKey,cellLimit,hat,hatD,sinkageAt,type SandBed,type SandNode} from '../environment/sand.ts'
import {type Terrain,type TerrainSpec,terrainHeight} from '../environment/terrain.ts'
import {ceiling} from './sand-floor.ts'
import {type Tread,treadRadius as R} from './tread.ts'

type Sample={x:number;y:number;z:number;d:number;s:number}

/** Sampled instantaneous elastic foundation, in the vertical loading
 * direction. The same operator can reconstruct the deflection from a
 * stored soil state. The optional output is indexed by material id. */
export function imprint(t:TerrainSpec,sand:Pick<SandBed,'get'>,hub:V,q:Q,mesh:Pick<Tread,'p'>,upper:number,field?:Float64Array){
 if(field&&field.length!==mesh.p.length)throw RangeError('胎齿形变量数目错误')
 field?.fill(0)
 if(hub[1]-.142>upper)return
 const m=rotation(q),dx=t.sand!.dx,points:Sample[]=[]
 let sum=0,ss=0,best=.007,near:Sample|undefined,largest=0
 for(let j=0;j<mesh.p.length;j++){
  const v=mesh.p[j]
  const y=hub[1]+m[3]*v[0]+m[4]*v[1]+m[5]*v[2]
  if(y>upper+Math.max(0,best))continue
  const x=hub[0]+m[0]*v[0]+m[1]*v[1]+m[2]*v[2]
  const z=hub[2]+m[6]*v[0]+m[7]*v[1]+m[8]*v[2]
  const base=terrainHeight(t,x,z)
  if(y-base>Math.max(0,best))continue
  const sink=sinkageAt(sand,dx,x,z),d=base-y-sink
  if(d>1e-12){
   sum+=d;ss+=d*d;largest=Math.max(largest,d)
   if(field)field[j]=d
   points.push({x,y,z,d,s:sink})
   best=0
  }else if(-d<best){
   near={x,y,z,d,s:sink};best=-d
  }
 }
 if(!points.length){
  if(!near||best>.007)return
  points.push(near)
 }
 return {sum,ss,best,largest,points}
}

/** Unilateral vertical foundation at actual rotating material points.
 * Eliminate the current deformation mode by its work-conjugate weights.
 * With D=sum d_i, S=sum d_i² and k the stiffness of one element:
 *   P_i = d_i / D,       U = k S/2,
 *   F = k D sum P_i g_i, M = k D sum P_i r_i x g_i.
 * g_i = grad(y-H). A nonzero free moment is retained even when no single
 * contact point reproduces this wrench. The weights are frozen for one
 * backward Euler solve and the normal mode is rebuilt at every substep. */
export function lugContact(road:Terrain,hub:V,q:Q,com:V,mesh:Tread,stiffness:number){
 const sand=road.sand!,s=sand.spec,t=road.spec
 const upper=ceiling(road,hub[0],hub[2],.142)
 const frame=imprint(t,sand,hub,q,mesh,upper)
 if(!frame)return
 const {points,sum,ss,best,largest}=frame
 const table=new Map<number,SandNode>(),dx=s.dx,eps=.000025
 let px=0,py=0,pz=0,mx=0,my=0,mz=0,nx=0,nz=0,dz=0
 for(const {x,y,z,d,s:sink} of points){
  const f=sum?d/sum:1
  const u=x/dx,v=z/dx,ii=Math.round(u),jj=Math.round(v)
  if(Math.abs(ii)>cellLimit||Math.abs(jj)>cellLimit)throw RangeError('超过本次沙床计算域')
  let a=(terrainHeight(t,x-eps,z)-terrainHeight(t,x+eps,z))/(2*eps)
  let c=(terrainHeight(t,x,z-eps)-terrainHeight(t,x,z+eps))/(2*eps)
  for(let i=ii-1;i<=ii+1;i++){
   const hx=hat(u-i),gx=hatD(u-i)
   for(let j=jj-1;j<=jj+1;j++){
    const hz=hat(v-j),w=f*hx*hz
    if(w===0)continue
    const id=cellKey(i,j)
    let node=table.get(id)
    if(!node){
     node={i,j,id,old:sand.get(i,j),w:0,k:0}
     table.set(id,node)
    }
    node.w+=w
    a+=node.old*gx*hz/dx;c+=node.old*hx*hatD(v-j)/dx
   }
  }
  px+=f*x;py+=f*y;pz+=f*z;dz+=f*sink
  nx+=f*a;nz+=f*c
  const rx=x-com[0],ry=y-com[1],rz=z-com[2]
  mx+=f*(ry*c-rz);my+=f*(rz*a-rx*c);mz+=f*(rx-ry*a)
 }
 const nodes=[...table.values()]
 if(s.modulus)for(const node of nodes)node.k=(node.w/(s.modulus*dx*dx))**(1/s.exponent)
 const point:V=[px,py,pz],n=unit([nx,1,nz]),moment=scale([mx,my,mz],n[1])
 const k=mesh.coefficient*stiffness
 const stiffnessMode=sum?k*sum*sum/(ss*n[1]*n[1]):stiffness
 const gap=n[1]*(sum?-ss/sum:best)
 const area=mesh.area*points.length
 const width=.0828,length=Math.max(.001,area/width)
 const couple=sub(moment,cross(sub(point,com),n))
 const energy=.5*k*ss
 return {n,point,gap,dist:gap+R,nodes,dz,spec:s,length,width,stiffness:stiffnessMode,
  moment,couple,energy,largest,loaded:sum?points.length:0,elasticForce:k*sum/n[1],
  topPressure:k*largest/mesh.area}
}
export type LugContact=NonNullable<ReturnType<typeof lugContact>>

/** Restrict the tread law to rolling, including banked terrain. At high
 * camber the sidewall, absent from this quadrature, can carry the load. */
export function rollingContact(ground:Pick<Terrain,'spec'>,axle:V){
 const r=ground.spec.road
 return Math.abs(dot(axle,[-r.grade,1,-r.bank]))<.55*norm([r.grade,1,r.bank])
}
