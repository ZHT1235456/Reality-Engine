import {add,sub,rotate,mul,identity,diag,transform,zero,fromTo,norm,scale,Y,expQ,type Q,type V} from '../math/linear.ts'
import type {Skin} from './loft.ts'
import {polyMass,combine,collider,box,sphere,part,type MassPart,type Collider,type Convex} from './shapes.ts'
import {property} from '../materials/database.ts'
import type {BodySpec} from '../dynamics/body.ts'

export type Point2=[number,number]
export type Hole={x:number;z:number;r:number}
export type Stock=
 |{kind:'skin';skin:Skin}
 |{kind:'block';size:V;round?:number}
 |{kind:'tube';r:number;inner:number;length:number;sides?:number}
 |{kind:'ball';r:number}
 |{kind:'lathe';profile:Point2[];sides:number}
 |{kind:'plate';outline:Point2[];thickness:number;holes:Hole[];bevel:number}
 |{kind:'wire';path:V[];r:number}
 |{kind:'blade';sections:[number,number,number][];hand:number;thickness:number}
export type Finish='matte'|'metal'|'brushed'|'carbon'|'rubber'|'glass'|'led'|'paint'
export type Marking={
 design:'identity'|'plate'|'hazard'|'scale'|'grid'|'solar'|'brand'|'warning'|'traction'|'checker'|'sidewall'
 width:number;height:number
 title?:string;subtitle?:string;signal?:number;ink?:number;base?:number
}
export type PartDef={
 marking?:Marking
 name:string;group:string;stock:Stock;material:string;p:V;q:Q;color:number;finish:Finish;grain?:'linear'|'turned'
 pbr?:{roughness:number;metal:number;twoSided?:boolean};mass?:number;collision?:boolean|Convex;role?:'cover'|'inner'|'fastener'|'actuator'|'sensor'|'load'
}
export type Component=PartDef & {props:MassPart;volume:number;basis:'density'|'design'|'visual'|'aggregate'|'unknown'|'envelope'}
export type AssemblyModel={parts:Component[];props:MassPart;groups:string[];colliders:Collider[]}
type Position={p:V;q:Q}
export const skin=(poly:Skin):Stock=>({kind:'skin',skin:poly})
export const block=(x:number,y:number,z:number,round=0):Stock=>({kind:'block',size:[x,y,z],round})
export const tube=(r:number,length:number,inner=0,sides?:number):Stock=>({kind:'tube',r,length,inner,sides})
export const lathe=(profile:Point2[],sides=64):Stock=>({kind:'lathe',profile,sides})
export const ball=(r:number):Stock=>({kind:'ball',r})
export const wire=(path:V[],r:number):Stock=>({kind:'wire',path,r})
export const plate=(outline:Point2[],thickness:number,holes:Hole[]=[],bevel=0):Stock=>({kind:'plate',outline,thickness,holes,bevel})
export function circlePattern(n:number,radius:number,r:number,phase=0):Hole[]{
 return Array.from({length:n},(_,i)=>({x:Math.cos(phase+i*2*Math.PI/n)*radius,z:Math.sin(phase+i*2*Math.PI/n)*radius,r}))
}
export function filletRect(x:number,z:number,r:number,n=6):Point2[]{
 const points:Point2[]=[]
 if(r<=0)return [[x/2,z/2],[-x/2,z/2],[-x/2,-z/2],[x/2,-z/2]]
 if(2*r>Math.min(x,z))throw Error('Fillet radius too large')
 for(let i=0;i<4;i++)for(let j=0;j<=n;j++){
  const a=(i+j/n)*Math.PI/2,dx=(i===0||i===3?1:-1)*(x/2-r),dz=(i<2?1:-1)*(z/2-r)
  points.push([dx+Math.cos(a)*r,dz+Math.sin(a)*r])
 }
 return points
}
export function plateMoments(poly:Point2[],holes:Hole[]){
 let area=0,x=0,z=0,xx=0,zz=0,xz=0
 for(let i=0;i<poly.length;i++){
  const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],u=a*d-c*b
  area+=.5*u;x+=(a+c)*u/6;z+=(b+d)*u/6
  xx+=(a*a+a*c+c*c)*u/12;zz+=(b*b+b*d+d*d)*u/12
  xz+=(2*a*b+a*d+c*b+2*c*d)*u/24
 }
 if(area<0){area=-area;x=-x;z=-z;xx=-xx;zz=-zz;xz=-xz}
 for(const h of holes){
  const a=Math.PI*h.r*h.r
  area-=a;x-=h.x*a;z-=h.z*a;xx-=a*(h.x*h.x+h.r*h.r/4)
  zz-=a*(h.z*h.z+h.r*h.r/4);xz-=a*h.x*h.z
 }
 if(!(area>0))throw Error('Nonpositive net plate area')
 return {area,cx:x/area,cz:z/area,xx:xx-x*x/area,zz:zz-z*z/area,xz:xz-x*z/area}
}
/** Unit-density integrals in the part frame. Circular stock and plates are aligned with Y. */
export function stockProperties(s:Stock):MassPart{
 if(s.kind==='skin')return polyMass({...s.skin,kind:'hull'},1)
 if(s.kind==='lathe'){
  // Integrate signed solid-of-revolution strips exactly with three Gauss points.
  const profile=s.profile
  if(profile.length<3||profile.some(([r,y])=>!(r>=0&&Number.isFinite(r+y))))throw Error('Invalid turned profile')
  let V=0,first=0,axial=0,transverse=0
  const g=Math.sqrt(3/5)
  for(let i=0;i<profile.length;i++){
   const [r0,y0]=profile[i],[r1,y1]=profile[(i+1)%profile.length]
   for(const [u,w] of [[-g,5/9],[0,8/9],[g,5/9]]){
    const t=(u+1)/2,r=r0+(r1-r0)*t,y=y0+(y1-y0)*t,dv=Math.PI*r*r*w*(y1-y0)/2
    V+=dv;first+=y*dv;axial+=.5*r*r*dv;transverse+=dv*(.25*r*r+y*y)
   }
  }
  if(!(V>0))throw Error('Lathe outer boundary must run toward +Y')
  const cy=first/V,other=transverse-V*cy*cy
  return {mass:V,center:[0,cy,0],inertia:diag(other,axial,other)}
 }
 if(s.kind==='blade'){
  const pieces:MassPart[]=[]
  for(let i=1;i<s.sections.length;i++){
   const a=s.sections[i-1],b=s.sections[i],c=.5*(a[1]+b[1]),dx=b[0]-a[0]
   const t=c*s.thickness
   pieces.push(part(box(dx,t,c),.685*dx*t*c,[(a[0]+b[0])/2,0,0],expQ([1,0,0],s.hand*(a[2]+b[2])*.5)))
  }
  return combine(pieces)
 }
 if(s.kind==='block')return part(box(...s.size),s.size[0]*s.size[1]*s.size[2])
 if(s.kind==='ball')return part(sphere(s.r),4/3*Math.PI*s.r**3)
 if(s.kind==='tube'){
  if(!(s.r>s.inner&&s.inner>=0&&s.length>0))throw Error('Invalid tube wall')
  const r2=s.r*s.r+s.inner*s.inner,m=Math.PI*(s.r*s.r-s.inner*s.inner)*s.length,t=m*(3*r2+s.length*s.length)/12
  return {mass:m,center:zero(),inertia:diag(t,.5*m*r2,t)}
 }
 if(s.kind==='wire'){
  const parts:MassPart[]=[]
  for(let i=1;i<s.path.length;i++){
   const a=s.path[i-1],b=s.path[i],d=sub(b,a)
   if(norm(d)<1e-10)continue
   const p=stockProperties(tube(s.r,norm(d)))
   parts.push({mass:p.mass,center:scale(add(a,b),.5),inertia:transform(p.inertia,fromTo(Y,d))})
  }
  return combine(parts)
 }
 const d=s.thickness,{area,cx,cz,xx,xz,zz}=plateMoments(s.outline,s.holes)
 const yy=area*d*d/12
 return {mass:area*d,center:[cx,0,cz],inertia:[d*(zz+yy),0,-d*xz,0,d*(xx+zz),0,-d*xz,0,d*(xx+yy)]}
}
function proxy(s:Stock):Convex{
 switch(s.kind){
 case 'block':return box(...s.size)
 case 'ball':return sphere(s.r)
 case 'tube':return box(2*s.r,s.length,2*s.r)
 case 'skin':throw Error('Shell needs a convex proxy')
 case 'lathe':
 case 'blade':
 case 'wire':throw Error('Flexible part needs an explicit collision proxy')
 case 'plate':return box(2*Math.max(...s.outline.map(p=>Math.abs(p[0]))),s.thickness,2*Math.max(...s.outline.map(p=>Math.abs(p[1]))))
 }
}
export class Assembly{
 parts:Component[]=[];frames=new Map<string,Position>([['root',{p:zero(),q:identity()}]])
 group(name:string,p:V=zero(),q:Q=identity(),parent='root'){
  const frame=this.frames.get(parent)
  if(!frame||this.frames.has(name))throw Error('Invalid assembly parent or group name')
  this.frames.set(name,{p:add(frame.p,rotate(frame.q,p)),q:mul(frame.q,q)})
  return this
 }
 add(part:Omit<PartDef,'group'|'p'|'q'|'color'|'finish'> & Partial<Pick<PartDef,'group'|'p'|'q'|'color'|'finish'>>){
  const group=part.group??'root',f=this.frames.get(group)
  if(!f||this.parts.some(c=>c.name===part.name))throw Error('Unknown group or duplicate component '+part.name)
  const p=add(f.p,rotate(f.q,part.p??zero())),q=mul(f.q,part.q??identity())
  const u=stockProperties(part.stock),volume=u.mass,mass=part.mass??volume*property(part.material,'rho')
  if(!(mass>=0&&volume>0&&Number.isFinite(mass)))throw Error('Invalid component '+part.name)
  const props={mass,center:add(p,rotate(q,u.center)),inertia:transform(u.inertia.map(x=>x*mass/volume) as MassPart['inertia'],q)}
  const comp:Component={color:0xa2acb4,finish:'metal',...part,p,q,group,props,volume,basis:mass===0?'visual':part.mass===undefined?'density':'design'}
  this.parts.push(comp);return comp
 }
 build(select:(c:Component)=>boolean=()=>true):AssemblyModel{
  const parts=this.parts.filter(select),props=combine(parts.map(c=>c.props)),colliders:Collider[]=[]
  for(const p of parts)if(p.collision){
   const s=p.collision===true?proxy(p.stock):p.collision
   colliders.push(collider(s,sub(p.p,props.center),p.name,p.q))
  }
  return {parts,props,colliders,groups:[...new Set(parts.map(c=>c.group))]}
 }
}
export function bodyFromAssembly(model:AssemblyModel,id:string,pos:V,q:Q=identity()):BodySpec{
 return {id,mass:model.props.mass,inertia:model.props.inertia,p:add(pos,rotate(q,model.props.center)),q,colliders:model.colliders}
}
export function spurProfile(teeth:number,module:number,pressure=20*Math.PI/180,phase=0):Point2[]{
 if(!(teeth>=18&&Number.isInteger(teeth)&&module>0))throw Error('Unsupported gear')
 const pitch=module*teeth/2,base=pitch*Math.cos(pressure),tip=pitch+module,root=pitch-1.25*module
 const inv=(angle:number)=>Math.tan(angle)-angle
 const half=(r:number)=>Math.PI/(2*teeth)+inv(pressure)-inv(Math.acos(Math.min(1,base/r)))
 const out:Point2[]=[]
 function polar(r:number,a:number){out.push([r*Math.cos(a),r*Math.sin(a)])}
 for(let i=0;i<teeth;i++){
  const a=phase+2*Math.PI*i/teeth
  polar(root,a-Math.PI/teeth);polar(root,a-half(root))
  for(let j=0;j<=7;j++){const r=Math.max(root,base)+(tip-Math.max(root,base))*j/7;polar(r,a-half(r))}
  polar(tip,a)
  for(let j=7;j>=0;j--){const r=Math.max(root,base)+(tip-Math.max(root,base))*j/7;polar(r,a+half(r))}
  polar(root,a+half(root))
 }
 return out
}
export const axisZ=expQ([1,0,0],Math.PI/2)
