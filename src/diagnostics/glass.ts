import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {add,norm,scale,sub,unit,type V} from '../math/linear.ts'
import {plateDimensions} from '../tracing/mesh.ts'
import {probe,RayIndex,type End,type LightPath,type Ray} from '../tracing/ray.ts'
import type {Layout} from '../tracing/scene.ts'
import {surface,type Optics} from '../tracing/interface.ts'
import type {WaterSnapshot} from '../geometry/water-section.ts'

export const ends:End[]=['escaped','surface','bed','limit','mismatch']
export const beamLimit=512
export const detailedLimit=2048
export const beamCount=4096
const triple=(a:Float32Array,i:number):V=>[a[i],a[i+1],a[i+2]]
function radical(i:number,b:number){
 let x=0,h=1/b
 while(i){x+=i%b*h;h/=b;i=Math.floor(i/b)}
 return x
}
export function beamRays(v:VolumeDisplay,count=beamCount){
 const rays=new Float32Array(count*8)
 const {size,lo}=v,{wall,top}=plateDimensions(v)
 for(let i=0;i<count;i++){
  // Concentrate on the two long vertical tank walls, but include light
  // from either end and from above. Stay clear of the external corner.
  const j=i+1,k=i%8,axis=k<4?2:k<6?0:1
  const u=(axis+1)%3,w=(axis+2)%3
  const p:V=[...lo],d:V=[0,0,0]
  p[u]+=size[u]*(.002+.996*radical(j,3))
  p[w]+=size[w]*(.002+.996*radical(j,5))
  const side=axis===1||k%2===0?1:-1
  p[axis]+=(side>0?size[axis]:0)+side*((axis===1?top:wall)+.001*size[axis])
  d[axis]=-side
  if(i%7!==0){d[u]=1.7*(radical(j,7)-.5);d[w]=1.7*(radical(j,11)-.5)}
  rays.set(p,i*8);rays.set(unit(d),i*8+4)
 }
 return rays
}
export function asRay(rays:Float32Array,i:number):Ray{
 return {origin:triple(rays,i*8),dir:triple(rays,i*8+4)}
}
export type BeamResult={
 lengths:V;end:End;point:V;count:number;direction:V;critical:number;power:V;code:number;entrance:number
}
export function resultOf(q:LightPath):BeamResult{
 let code=0
 for(const s of q.segments)code=(Math.imul(code,13)+s.tag+(s.critical?5:0))>>>0
 return {lengths:q.lengths,end:q.where,point:q.exit.origin,direction:q.exit.dir,power:q.power,code,entrance:q.segments[1]?.tag??0,
  count:q.segments.length,critical:q.segments.filter(s=>s.critical).length}
}
export function referenceRays(layout:Layout,rays:Float32Array,settings:Optics,limit=beamLimit){
 const trace=new RayIndex(layout),data:BeamResult[]=[]
 const start=performance.now()
 for(let i=0;i<rays.length/8;i++)data.push(resultOf(probe(trace,asRay(rays,i),settings,limit)))
 return {data,ms:performance.now()-start}
}
/** A second, independent dispatch only for rays that hit a segment cap.
 * The original audit is kept intact even if the two extensions agree. */
export function longPaths(a:BeamResult[],b:BeamResult[],rays:Float32Array){
 if(a.length!==b.length||rays.length!==8*a.length)throw Error('截断光路的输入不匹配。')
 const ids:number[]=[]
 for(let i=0;i<a.length;i++)if(a[i].end==='limit'||b[i].end==='limit')ids.push(i)
 const data=new Float32Array(ids.length*8)
 for(let i=0;i<ids.length;i++)data.set(rays.subarray(8*ids[i],8*ids[i]+8),8*i)
 return {ids,data}
}
export function unpack(data:Float32Array,shift:V){
 const out:BeamResult[]=[],words=new Uint32Array(data.buffer,data.byteOffset,data.length)
 for(let i=0;i<data.length;i+=16){
  if(!ends[data[i+3]]||!data.subarray(i,i+15).every(Number.isFinite))throw Error('显卡返回了无效的光路。')
  out.push({lengths:triple(data,i),end:ends[data[i+3]],point:add(shift,triple(data,i+4)),count:data[i+7]%4096,entrance:Math.floor(data[i+7]/4096),
   direction:triple(data,i+8),critical:data[i+11],power:triple(data,i+12),code:words[i+15]})
 }
 return out
}
export function compareBeams(a:BeamResult[],b:BeamResult[],tolerance:number){
 if(a.length!==b.length||!a.length)throw Error('光路数据不成对。')
 const rows=a.map((cpu,i)=>{
  const gpu=b[i]
  const d=norm(sub(cpu.point,gpu.point)),w=Math.abs(cpu.lengths[1]-gpu.lengths[1])
  const angle=2*Math.asin(Math.min(1,norm(sub(cpu.direction,gpu.direction))*.5))
  const loss=Math.max(...sub(cpu.power,gpu.power).map(Math.abs))
  const glass=Math.abs(cpu.lengths[2]-gpu.lengths[2])
  const same=cpu.count===gpu.count&&cpu.entrance===gpu.entrance&&cpu.code===gpu.code&&cpu.end===gpu.end&&cpu.critical===gpu.critical
  const valid=same&&!['limit','mismatch'].includes(cpu.end)
  return {i,d,w,angle,loss,glass,same,valid,over:w>tolerance||!valid}
 })
 const stats=(values:number[])=>{
  const sorted=values.slice().sort((a,b)=>a-b)
  const sum=sorted.reduce((s,v)=>s+v*v,0)
  return {rms:Math.sqrt(sum/Math.max(1,sorted.length)),max:sorted.at(-1)??0,p95:sorted[Math.ceil(sorted.length*.95)-1]??0}
 }
 const good=rows.filter(x=>x.valid)
 const summary={
  total:rows.length,tolerance,over:rows.filter(x=>x.over).length,
  changed:rows.filter(x=>!x.same).length,comparable:good.length,
  truncated:[a,b].map(data=>data.filter(x=>x.end==='limit').length),
  mismatch:[a,b].map(data=>data.filter(x=>x.end==='mismatch').length),
  water:stats(rows.map(x=>x.w)),matchedWater:stats(good.map(x=>x.w)),glass:stats(good.map(x=>x.glass)),
  matchedAngle:stats(good.map(x=>x.angle*180/Math.PI)),matchedPower:stats(good.map(x=>x.loss)),
  position:stats(good.map(x=>x.d)),worst:rows.reduce((a,b)=>a.w>=b.w?a:b).i
 }
 return {summary,rows}
}

/** Entry = world point at the outside surface. Keep this coordinate
 * fixed when the incidence changes. Angles measured from the inward
 * normal, with tilt and yaw rotations applied successively. */
export type Entrance={side:0|1|2|3|4;u:number;v:number;yaw:number;tilt:number}
export function entranceRay(v:VolumeDisplay,e:Entrance){
 const {lo,size}=v,{wall,top}=plateDimensions(v)
 const a=e.side===4?1:e.side>=2?0:2
 const b=a===0?2:0,c=3-a-b
 const p:V=[...lo],d:V=[0,0,0]
 const theta=e.yaw*Math.PI/180,phi=e.tilt*Math.PI/180
 const side=e.side%2?-1:1
 d[a]=-side*Math.cos(theta)*Math.cos(phi)
 d[b]=Math.sin(theta)*Math.cos(phi)
 d[c]=Math.sin(phi)
 p[a]+=(side>0?size[a]:0)+side*(a===1?top:wall)
 p[b]+=size[b]*e.u;p[c]+=size[c]*e.v
 return {origin:sub(p,scale(d,.11*Math.max(...size))),dir:d}
}

export const portNames=['前壁','后壁','右端壁','左端壁','顶面']
export type MapSettings=Pick<Entrance,'yaw'|'tilt'|'side'>&{width:number;height:number}
export function detectorSize(v:VolumeDisplay,side:Entrance['side']){
 const [L,H,D]=v.size
 const front=side<2,top=side===4
 return {w:front||top?L:D,h:top?D:H,normal:([3,-3,1,-1,2] as const)[side]}
}
export function detectorRays(s:VolumeDisplay,e:MapSettings){
 const {width,height}=e
 const r=entranceRay(s,{...e,u:0,v:0})
 const x=sub(entranceRay(s,{...e,u:1,v:0}).origin,r.origin)
 const y=sub(entranceRay(s,{...e,u:0,v:1}).origin,r.origin)
 const out=new Float32Array(8*width*height)
 let a=0
 for(let j=0;j<height;j++)for(let i=0;i<width;i++,a+=8){
  const u=(i+.5)/width,v=1-(j+.5)/height
  for(let d=0;d<3;d++)out[a+d]=r.origin[d]+x[d]*u+y[d]*v
  out.set(r.dir,a+4)
 }
 return out
}

export type Detector={values:Float32Array;retraced?:number;truncated:number;mismatch:number;wet:number;where:number[]}
export function detectorCPU(data:Float32Array,idx:RayIndex,opt:Optics):Detector{
 const out=new Float32Array(data.length/2)
 let wet=0
 const where=ends.map(()=>0)
 for(let i=0;i<data.length/8;i++){
  const q=probe(idx,asRay(data,i),opt,detailedLimit)
  const a=ends.indexOf(q.where),b=q.segments[1]?.tag===surface.wet?1:0
  where[a]++;wet+=b
  const j=4*i
  out[j]=q.lengths[1];out[j+1]=b;out[j+2]=a
  out[j+3]=q.power[1]
 }
 return {values:out,wet,where,truncated:where[3],mismatch:where[4]}
}
export function detectorGPU(data:Float32Array):Detector{
 const out=new Float32Array(data.length/4)
 let wet=0
 const where=ends.map(()=>0)
 for(let i=0,k=0;i<data.length;i+=16,k+=4){
  const a=data[i+3],b=Math.floor(data[i+7]/4096)===surface.wet?1:0
  if(!ends[a]||!Number.isFinite(data[i+1]+data[i+13]))throw Error('无效探测器数据。')
  where[a]++;wet+=b
  out[k]=data[i+1];out[k+1]=b;out[k+2]=a;out[k+3]=data[i+13]
 }
 return {values:out,wet,where,truncated:where[3],mismatch:where[4]}
}

/** Independent geometric reference. Project wet wall triangles onto
 * their own plane and test each pixel center. No optical ray tracing. */
export function contactRaster(s:WaterSnapshot,cam:MapSettings){
 const {width,height,side}=cam
 const {w,h,normal}=detectorSize(s.spec,side)
 const p=s.positions,mask=new Uint8Array(width*height)
 const a=Math.abs(normal)===1?2:0,b=3-a-(Math.abs(normal)-1)
 const xx=(i:number)=>(p[3*i+a]-s.spec.lo[a])*width/w-.5
 const yy=(i:number)=>(1-(p[3*i+b]-s.spec.lo[b])/h)*height-.5
 let area=0
 for(let i=0;i<s.plane.length;i++){
  if(s.plane[i]!==normal)continue
  const j=3*i
  const A=s.triangles[j],B=s.triangles[j+1],C=s.triangles[j+2]
  const x=xx(A),y=yy(A),u=xx(B),v=yy(B),r=xx(C),t=yy(C)
  const x0=Math.max(0,Math.ceil(Math.min(x,u,r))),x1=Math.min(width-1,Math.floor(Math.max(x,u,r)))
  const y0=Math.max(0,Math.ceil(Math.min(y,v,t))),y1=Math.min(height-1,Math.floor(Math.max(y,v,t)))
  const det=(u-x)*(t-y)-(r-x)*(v-y)
  if(det===0)continue
  area+=.5*Math.abs(det)*w*h/(width*height)
  for(let row=y0;row<=y1;row++)for(let col=x0;col<=x1;col++){
   const px=col-x,py=row-y,bb=(px*(t-y)-py*(r-x))/det,cc=((u-x)*py-(v-y)*px)/det
   if(bb>=-1e-10&&cc>=-1e-10&&bb+cc<=1+1e-10)mask[row*width+col]=1
  }
 }
 return {mask,area}
}

/** RGB path displays may retry flagged GPU rays. The independent audit
 * always receives unmodified raw values, including truncated paths. */
export function retryDetector(dst:Detector,rays:Float32Array,trace:RayIndex,opt:Optics){
 const v=dst.values
 let count=0
 for(let i=0;i<v.length;i+=4)if(v[i+2]>=3){
  const full=probe(trace,asRay(rays,i/4),opt,detailedLimit)
  dst.where[v[i+2]]--;dst.wet-=v[i+1]
  v[i]=full.lengths[1]
  v[i+1]=full.segments[1]?.tag===surface.wet?1:0
  v[i+2]=ends.indexOf(full.where)
  v[i+3]=full.power[1]
  dst.where[v[i+2]]++;dst.wet+=v[i+1];count++
 }
 dst.retraced=count;dst.truncated=dst.where[3];dst.mismatch=dst.where[4]
}

/** Tangential displacement through the first plate, relative to both
 * its entrance point and the same ray continued in a uniform medium. */
export function parallax(p:LightPath,s:VolumeDisplay,side:Entrance['side']){
 const a=p.segments[0],b=p.segments[1],{normal}=detectorSize(s,side)
 if(!a||!b||a.tag!==surface.glass||b.next===undefined||b.critical)return
 const d=Math.abs(normal)-1
 const wall=d===1?plateDimensions(s).top:plateDimensions(s).wall
 const v=sub(b.end,a.end)
 const inside=s.lo[d]+(normal>0?s.size[d]:0)
 if(Math.abs(v[d]+Math.sign(normal)*wall)>1e-6*wall+1e-7*s.size[d]||
    Math.abs(b.end[d]-inside)>5e-7*s.size[d])return
 const straight=scale(a.direction,v[d]/a.direction[d])
 v[d]=straight[d]=0
 return {through:norm(v),uniform:norm(straight),difference:norm(sub(straight,v)),tangent:v}
}
