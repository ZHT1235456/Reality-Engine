import {cross,dot,had,norm,plus,scale,sub,unit,type V} from '../math/linear.ts'
import {transmittance} from '../materials/water.ts'
import {crossMedia,interfaceRays,medium,surface,type Surface,type Medium,type Optics} from './interface.ts'
import type {Layout} from './scene.ts'

export type Ray={origin:V;dir:V}
export type Hit={
 t:number
 instance:number
 face:number
 material:number
 tag:Surface
 point:V
 normal:V
 bary:V
}

function transform(a:Float32Array,k:number,p:V,w:number):V{
 const [x,y,z]=p
 return [a[k]*x+a[k+1]*y+a[k+2]*z+a[k+3]*w,
  a[k+4]*x+a[k+5]*y+a[k+6]*z+a[k+7]*w,
  a[k+8]*x+a[k+9]*y+a[k+10]*z+a[k+11]*w]
}
function inverseNormal(a:Float32Array,k:number,p:V):V{
 const [x,y,z]=p
 return unit([a[k]*x+a[k+4]*y+a[k+8]*z,a[k+1]*x+a[k+5]*y+a[k+9]*z,a[k+2]*x+a[k+6]*y+a[k+10]*z])
}
function slabs(b:Float32Array,k:number,p:V,r:V,min:number,max:number){
 for(let d=0;d<3;d++){
  const a=(b[k+d]-p[d])*r[d],z=(b[k+4+d]-p[d])*r[d]
  min=Math.max(min,Math.min(a,z))
  max=Math.min(max,Math.max(a,z))
 }
 return max>=min
}
function reciprocal(r:V):V{
 const inv=(x:number)=>x===0?1e30:1/x
 return [inv(r[0]),inv(r[1]),inv(r[2])]
}
function vertex(a:Float32Array,i:number):V{return [a[i],a[i+1],a[i+2]]}

/** Double-precision arithmetic over exactly the scene sent to the GPU.
 * Intersection uses a dominant-axis shear. Adjacent triangles evaluate a
 * shared edge using the same pair of products in opposite order. */
export class RayIndex{
 scene:Layout
 private ni:Uint32Array
 private ii:Uint32Array
 constructor(scene:Layout){
  this.scene=scene
  this.ni=new Uint32Array(scene.nodes.buffer)
  this.ii=new Uint32Array(scene.instances.buffer)
 }
 private end(root:number){return this.ni[8*root+7]?root+1:this.ni[8*root+3]}
 hit(ray:Ray,tmin=this.scene.span*2e-9,tmax=Infinity):Hit|undefined{
  const {scene:{nodes,instances,vertices:p,faces,root,origin,span},ni,ii}=this
  const pos=sub(ray.origin,origin),dir=ray.dir
  const inv=reciprocal(dir),eps=span*4e-7
  let t=tmax,face=-1,instance=-1,kind:Surface=0,u=0,v=0
  for(let j=root,end=this.end(root);j<end;){
   const n=8*j,first=ni[n+3],count=ni[n+7]
   if(!slabs(nodes,n,pos,inv,tmin,t+eps)){j=count?j+1:first;continue}
   j++
   for(let l=first;l<first+count;l++){
    const q=16*l
    const o=transform(instances,q,pos,1),d=transform(instances,q,dir,0)
    const r=reciprocal(d)
    let z=Math.abs(d[0])>Math.abs(d[1])?0:1
    if(Math.abs(d[2])>Math.abs(d[z]))z=2
    const x=(z+1)%3,y=(z+2)%3
    const sx=d[x]/d[z],sy=d[y]/d[z]
    for(let h=ii[q+12],stop=this.end(h);h<stop;){
     const k=h*8,start=ni[k+3],size=ni[k+7]
     if(!slabs(nodes,k,o,r,tmin,t+eps)){h=size?h+1:start;continue}
     h++
     for(let f=start;f<start+size;f++){
      const a=8*faces[f*4],b=8*faces[f*4+1],c=8*faces[f*4+2]
      const az=p[a+z]-o[z],bz=p[b+z]-o[z],cz=p[c+z]-o[z]
      const ax=p[a+x]-o[x]-sx*az,ay=p[a+y]-o[y]-sy*az
      const bx=p[b+x]-o[x]-sx*bz,by=p[b+y]-o[y]-sy*bz
      const cx=p[c+x]-o[x]-sx*cz,cy=p[c+y]-o[y]-sy*cz
      const A=bx*cy-by*cx,B=cx*ay-cy*ax,C=ax*by-ay*bx
      if((A<0||B<0||C<0)&&(A>0||B>0||C>0))continue
      const sum=A+B+C
      if(sum===0)continue
      const s=(A*az+B*bz+C*cz)/(sum*d[z])
      if(!(s>tmin&&s<tmax))continue
      const tag=faces[f*4+3] as Surface
      const sameWall=(kind===surface.glass&&tag===surface.wet)||(kind===surface.wet&&tag===surface.glass)
      if(sameWall&&Math.abs(s-t)<=eps?kind>tag:s>=t)continue
      t=s;instance=l;face=f;kind=tag;u=A/sum;v=B/sum
     }
    }
   }
  }
  if(face<0)return
  const a=vertex(p,8*faces[4*face]),b=vertex(p,8*faces[4*face+1]),c=vertex(p,8*faces[4*face+2])
  const normal=inverseNormal(instances,instance*16,cross(sub(b,a),sub(c,a)))
  return {t,instance,face,point:plus(ray.origin,dir,t),bary:[u,v,1-u-v],normal,tag:kind,material:ii[instance*16+13]}
 }
}

export type Segment={
 start:V;end:V;medium:Medium;tag:Surface;name:string
 length:number;direction:V;normal:V
 angle:number;critical:boolean
 transmission?:number;outAngle?:number;next?:Medium
}
export type End='escaped'|'surface'|'bed'|'limit'|'mismatch'
export type LightPath={
 segments:Segment[];lengths:V;optical:number;exit:Ray
 power:V;where:End;state:Medium
}

/** Follow the primary transmitted branch, continuing the reflection at
 * total internal reflection. Power includes absorption and Fresnel losses
 * but excludes the other branches. It is a bundle power, not radiance. */
export function probe(index:RayIndex,ray:Ray,optics:Optics,max=32,from:Medium=medium.air):LightPath{
 if(!ray.origin.every(Number.isFinite)||!ray.dir.every(Number.isFinite)||norm(ray.dir)<1e-14||
  !Number.isInteger(max)||max<1||max>4095)throw RangeError('Invalid probe ray')
 const segments:Segment[]=[],lengths:V=[0,0,0]
 let where:End='limit',state=from,power:V=[1,1,1],start=ray.origin,direction=unit(ray.dir)
 const {absorption,index:n}=optics
 const deg=180/Math.PI
 for(let j=0;j<max;j++){
  const hit=index.hit({origin:start,dir:direction})
  if(!hit){where=state===medium.air?'escaped':'mismatch';break}
  const {normal,tag,point,t}=hit
  const angle=deg*Math.acos(Math.min(1,Math.abs(dot(normal,direction))))
  const segment:Segment={start,end:point,tag,medium:state,angle,direction,normal,critical:false,
   length:t,name:index.scene.names[hit.instance]}
  segments.push(segment)
  lengths[state]+=t
  if(state===medium.water)power=had(power,transmittance(t,absorption))
  start=point
  if(tag===surface.solid||tag===surface.bed){
   where=tag===surface.bed?'bed':'surface'
   break
  }
  const next=crossMedia(tag,state)
  if(next===undefined){where='mismatch';break}
  const {transmitted,reflected,R,ct}=interfaceRays(direction,normal,n[state],n[next])
  segment.transmission=1-R
  if(transmitted){
   direction=transmitted;state=next
   segment.outAngle=deg*Math.acos(ct)
   power=scale(power,1-R)
  }else{
   segment.critical=true
   direction=reflected
  }
  segment.next=state
 }
 return {where,segments,lengths,state,optical:dot(n,lengths),exit:{origin:start,dir:direction},power}
}
