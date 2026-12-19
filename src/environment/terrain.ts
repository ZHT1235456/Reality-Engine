import {type Deck,deckEdge,inset} from './catwalk.ts'
import {SandBed,sandRelief,type SandSpec} from './sand.ts'
import {dot,sub,unit,clamp,norm,scale,type V} from '../math/linear.ts'

export type RoadSpec={
 grade:number;bank:number;height:number;halfWidth:number;location:number;single:boolean;grip:number
}
export type SoilSpec={x0:number;z0:number;nx:number;nz:number;dx:number;modulus:number;exponent:number;tau:number;limit:number}
export type Stairs={first:number;pitch:number;rise:number;count:number}
export type TerrainSpec={road:RoadSpec;deck?:Deck;sand?:SandSpec;stairs?:Stairs;stones?:number;rockTrack?:boolean;trail?:boolean;thermal?:boolean;courseDog?:boolean;soil?:SoilSpec;extent:number;style?:'road'|'lab'|'gravel'|'range'}
export const flatRoad=():RoadSpec=>({grade:0,bank:0,height:0,halfWidth:.28,location:1.7,single:false,grip:1})
export const looseLayer=():SoilSpec=>({x0:-.9,z0:-.93,nx:151,nz:32,dx:.06,modulus:850000,exponent:1.05,tau:.035,limit:.045})
export type Footprint={id:number;w:number}[]
// Compact C¹ basis. Displacement interpolation and the transpose load transfer
// share the very same weights, even if part of the support is on the rigid border.
const shape=(t:number)=>Math.abs(t)<.5?.75-t*t:Math.abs(t)<1.5?.5*(1.5-Math.abs(t))**2:0
function footprint(s:SoilSpec,x:number,z:number,depth?:ArrayLike<number>,nodes?:Footprint){
 const a=(x-s.x0)/s.dx,b=(z-s.z0)/s.dx,i=Math.round(a),j=Math.round(b)
 let result=0
 for(let k=Math.max(1,i-1);k<=Math.min(s.nx-2,i+1);k++){
  const u=shape(k-a)
  for(let l=Math.max(1,j-1);l<=Math.min(s.nz-2,j+1);l++){
   const w=u*shape(l-b),id=k*s.nz+l
   if(depth)result+=w*depth[id]
   if(nodes&&w)nodes.push({id,w})
  }
 }
 return result
}
export function soilSample(s:SoilSpec,x:number,z:number,depth:ArrayLike<number>){
 return footprint(s,x,z,depth)
}
export function stepHeight(s:Stairs,x:number){
 return s.rise*clamp(Math.floor((x-s.first)/s.pitch)+1,0,s.count)
}
/** Closest boundary of an extruded staircase with vertical risers.
 * The inside test orients the normal even when the pad center crosses an edge. */
export function stairSurface(s:Stairs,p:V){
 const [x,y,z]=p,inside=y<stepHeight(s,x)
 let q:V=[x,0,z],best=Infinity,face:V=[0,1,0]
 const candidate=(a:number,b:number,n:V)=>{
  const d=(a-x)**2+(b-y)**2
  if(d<best){best=d;q=[a,b,z];face=n}
 }
 for(let i=0;i<=s.count;i++){
  const x1=s.first+i*s.pitch,x0=x1-s.pitch,e=s.rise*i
  candidate(clamp(x,i?x0:-Infinity,i===s.count?Infinity:x1),e,[0,1,0])
  if(i<s.count)candidate(x1,clamp(y,Math.min(e,e+s.rise),Math.max(e,e+s.rise)),[-Math.sign(s.rise),0,0])
 }
 const d=sub(p,q),dist=norm(d)*(inside?-1:1),n=Math.abs(dist)>1e-13?scale(d,1/dist):face
 return {point:q,n,dist}
}
function gravel(x:number,z:number){
 if(x<.36||x>5.4||Math.abs(z)>.76)return 0
 const u=x/.12,v=z/.11
 const f=.48+.23*Math.sin(u*2.87+v*.64)+.143*Math.cos(v*4.12-u*.77)+.13*Math.sin(3.2*u+2.85*v)
 const gate=clamp(Math.min(x-.36,5.4-x,.76-Math.abs(z))/.14,0,1)
 return gate*gate*(3-2*gate)*f
}
/** Static base plus a smooth, isolated cosine bump or depression and a plastic rut. */
// Broad ridges, shallow hollows and rising valley walls. Keep a level
// approach to each thermal survey post.
export function valley(x:number,z:number){
 const u=Math.max(0,x-.5)
 const bank=Math.max(0,Math.abs(z)-.85)
 const ridge=Math.max(0,(Math.abs(Math.sin(Math.PI*u/4.5))-.56)/.44)**2
 return ridge*(.072*Math.sin(1.39*u)+.023*Math.sin(3.7*u+.7*z))+
  bank*bank/(bank+3)*(.41+.14*Math.cos(x*.77+z)+.09*Math.sin(2.3*z+x))
}
export function terrainHeight(t:TerrainSpec,x:number,z:number,depth?:ArrayLike<number>){
 const r=t.road,c=(x-r.location)/r.halfWidth
 if(t.stairs)return stepHeight(t.stairs,x)
 let h=r.grade*x+r.bank*z+(t.trail?valley(x,z):0)
 if(t.courseDog){
  // Compact rock shoulders, transverse roots and a narrow erosion channel.
  const mound=(u:number,v:number,w:number,b:number)=>Math.max(0,1-((x-u)/w)**2-((z-v)/b)**2)**2
  h+=.156*mound(1.85,-.19,.39,.29)+.023*mound(3.22,0,.16,1.6)
    +.19*mound(6.34,.18,.44,.31)+.026*mound(8.12,0,.18,1.8)
  if(Math.abs(x-4.55)<.018&&Math.abs(z)<.82)h-=.045*(1-((x-4.55)/.018)**2)**2
 }
 if(t.sand)h+=sandRelief(x,z,t.sand.relief)
 if(t.stones){
  if(!t.rockTrack)h+=t.stones*gravel(x,z)
  else if(x>.24&&x<32&&Math.abs(z)<.77){
   const i=Math.round(x/.165),lateral=z-.062*Math.sin(i*.55),j=Math.round(lateral/.145)
   const seed=Math.sin(73*i+37*j)
   const a=(x-.165*i+.011*seed)/.067,b=(lateral-.145*j+.009*Math.cos(i+6*j))/.061
   const r=Math.max(0,1-a*a-b*b)
   // Stagger the low-rubble bands along the inspection corridor.
   const center=.14*Math.sin(i*.25)
   const scale=.15+.85*clamp((Math.abs(j*.145-center)-.155)/.065,0,1)
   h+=(t.courseDog?clamp((Math.abs(x-4.55)-.45)/.2,0,1):1)*t.stones*(.22*gravel(x>5?x-4.6:x,z)+scale*(.64+.36*seed)*r*r)
  }
 }
 if(r.height&&Math.abs(c)<1){
  const a=clamp((.08-z)/.16,0,1),q=r.single?a*a*(3-2*a):1
  h+=.5*r.height*(1+Math.cos(Math.PI*c))*q
 }
 return h-(t.soil&&depth?soilSample(t.soil,x,z,depth):0)
}
export class Terrain{
 spec:TerrainSpec;sand?:SandBed;depth?:Float64Array;maxDepth=0;maxSurface=0;work=0
 constructor(spec:TerrainSpec){
  this.spec=spec
  if(!(spec.road.halfWidth>0&&spec.extent>0&&spec.road.grip>=0))throw Error('Invalid road')
  const steps=spec.stairs
  if(steps&&(!(steps.pitch>0&&steps.count>0&&steps.rise&&Number.isInteger(steps.count))||spec.road.grade||spec.road.bank||spec.soil||spec.stones||spec.road.height))throw Error('独立阶梯段不能叠加坡度、起伏或其他路面。')
  if(spec.sand){
   if(spec.soil||spec.stairs)throw Error('沙床不能与试验室土槽或阶梯共用')
   this.sand=new SandBed(spec.sand)
  }
  const s=spec.soil
  if(s){
   if(!(s.modulus>0&&s.exponent>0&&s.limit>0&&s.tau>0&&s.dx>0))throw Error('Invalid bed')
   this.depth=new Float64Array(s.nx*s.nz)
  }
 }
 height(x:number,z:number){
  const d=this.spec.deck
  if(d&&inset(d,x,z)<0)return d.pit
  return terrainHeight(this.spec,x,z,this.depth)-(this.sand?.depth(x,z)??0)}
 normal(x:number,z:number):V{
  const r=this.spec.road,dck=this.spec.deck
  if(dck&&inset(dck,x,z)<0)return [0,1,0]
  if(!this.sand&&!this.spec.soil&&!this.spec.stones&&!this.spec.trail&&(!r.height||Math.abs(x-r.location)>=r.halfWidth))return unit([-r.grade,1,-r.bank])
  const d=.0002
  return unit([this.height(x-d,z)-this.height(x+d,z),2*d,this.height(x,z-d)-this.height(x,z+d)])
 }
 /** Iteration of the closest point of the local tangent plane with bounded updates.
  * For sharper features, also compare samples on either side of the initial projection. */
 near(p:V,radius:number){
  const spec=this.spec.road,d=this.spec.deck
  if(d){
   const edge=inset(d,p[0],p[2]),top=terrainHeight(this.spec,p[0],p[2])
   if(edge<0||p[1]<top-d.thickness*.5||edge<=radius+.002&&p[1]<=top)
    return deckEdge(d,p,(x,z)=>terrainHeight(this.spec,x,z))
   if(!this.spec.stairs&&p[1]>top+radius+.02){
    const point:V=[p[0],top,p[2]],n=this.normal(p[0],p[2])
    return {point,n,dist:dot(n,sub(p,point))}
   }
  }
  if(this.spec.stairs)return stairSurface(this.spec.stairs,p)
  let x=p[0],z=p[2]
  if(!this.sand&&!this.spec.soil&&!this.spec.stones&&!this.spec.trail&&(!spec.height||Math.abs(x-spec.location)>spec.halfWidth+2*radius)){
   const n=this.normal(x,z),q:V=[x,this.height(x,z),z]
   return {n,point:q,dist:dot(n,sub(p,q))}
  }
  let best=Infinity
  for(let i=-3;i<=3;i++){
   const u=p[0]+radius*i/3
   const q=(this.height(u,z)-p[1])**2+(u-p[0])**2
   if(q<best){best=q;x=u}
  }
  for(let j=0;j<5;j++){
   const n=this.normal(x,z),h=this.height(x,z)
   const d=dot(n,sub(p,[x,h,z]))
   const dx=clamp(p[0]-n[0]*d-x,-radius*.3,radius*.3)
   const dz=clamp(p[2]-n[2]*d-z,-radius*.3,radius*.3)
   if(dx*dx+dz*dz<1e-15)break
   x+=.48*dx;z+=.48*dz
  }
  const point:V=[x,this.height(x,z),z],n=this.normal(x,z)
  return {n,point,dist:dot(n,sub(p,point))}
 }
 stencil(x:number,z:number){
  const nodes:Footprint=[]
  if(this.spec.soil)footprint(this.spec.soil,x,z,undefined,nodes)
  return nodes
 }
 /** Vertical force acts on a fixed cell area. Accumulated compression is plastic.
  * The trial map is monotone in pressure, with an analytic scalar derivative.
  * Only the converged load is committed, once per physical substep. */
 response(nodes:Footprint,load:number,h:number,commit=false){
  const s=this.spec.soil,depth=this.depth
  let dz=0,derivative=0
  if(s&&depth&&load>0&&nodes.length){
   const alpha=-Math.expm1(-h/s.tau),scale=load/(s.modulus*s.dx*s.dx)
   for(const {id,w} of nodes){
    const goal=Math.min(s.limit,(w*scale)**(1/s.exponent))
    if(goal<=depth[id])continue
    const increment=(goal-depth[id])*alpha
    dz+=w*increment
    if(goal<s.limit)derivative+=w*alpha*goal/(s.exponent*load)
    if(commit){
     depth[id]+=increment;this.maxDepth=Math.max(this.maxDepth,depth[id])
    }
   }
   if(commit&&dz>0){
    this.work+=load*dz
    // Track the monotone surface maximum at half-cell spacing, just over
    // the supports of the changed control nodes. This is distinct from maxDepth.
    const first=nodes[0].id,last=nodes[nodes.length-1].id
    for(let i=Math.floor(first/s.nz)-1;i<=Math.floor(last/s.nz)+1;i+=.5)
     for(let j=first%s.nz-1;j<=last%s.nz+1;j+=.5)
      this.maxSurface=Math.max(this.maxSurface,footprint(s,s.x0+i*s.dx,s.z0+j*s.dx,depth))
   }
  }
  return {dz,derivative}
 }
}

/** Sample lattice shared by ray tracing and rendering. The terrain
 * mechanics still use the analytic steps and differentiable bed. */
function points(values:number[]){
 const result=Array.from(new Set(values.map(v=>Math.round(v*1e8)*1e-8)))
 return result.sort((a,b)=>a-b)
}
export function terrainAxes(spec:TerrainSpec){
 const {extent:r,road,soil:s}=spec
 const ax=[-r,-2,0,2,r],az=[-r,-2,-1,0,1,2,r]
 if(spec.stairs){
  const s=spec.stairs
  for(let j=0;j<s.count;j++){
   const x=s.first+j*s.pitch
   ax.push(x-.006,x-.000001,x+.000001,x+.006)
  }
 }
 if(spec.stones){
  for(let i=0;i<=300;i++)ax.push(.34+i*.017)
  for(let j=-45;j<=45;j++)az.push(.017*j)
 }
 if(road.height){
  for(let i=-40;i<=40;i++)ax.push(road.location+road.halfWidth*i/40)
  if(road.single)for(let i=-9;i<=9;i++)az.push(.01*i)
 }
 if(s){
  for(let i=-1;i<=2*s.nx-1;i++)ax.push(s.x0+i*.5*s.dx)
  for(let j=-1;j<=2*s.nz-1;j++)az.push(s.z0+j*.5*s.dx)
 }
 return {xs:points(ax),zs:points(az)}
}
