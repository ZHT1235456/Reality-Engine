import * as T from 'three'
import type {Frame} from '../experiments/lab.ts'
import type {EchoFrame,EchoSpec} from '../sensors/sonar.ts'
import {lastEcho} from '../sensors/export.ts'
import {type Legend,colorAt} from './fields.ts'

export const bedColors=['#dbff74','#5af3c1','#19ccea','#3788ff','#8c70ff']
export const errorColors=['#489aff','#64deff','#ecf7ef','#ffa363','#ff547f']
export const scaleBed=(mode:string,d:number):Legend=>mode==='sonar:error'?
 {label:'海床测高差',unit:'mm',lo:-45,hi:45,colors:errorColors}:
 {label:'静水面以下测深',unit:'m',lo:0,hi:Math.ceil(d*10)/10,colors:bedColors}
export function bedColor(frame:EchoFrame,i:number,mode:string,legend:Legend){
 const value=mode==='sonar:error'?frame.errors[i]*1000:-frame.point[i*3+1]
 return (value-legend.lo)/(legend.hi-legend.lo)
}

function layer(n:number,size:number,opacity:number){
 const g=new T.BufferGeometry()
 for(const name of ['position','color'])g.setAttribute(name,new T.BufferAttribute(new Float32Array(3*n),3).setUsage(T.DynamicDrawUsage))
 const m=new T.PointsMaterial({transparent:true,depthWrite:false,depthTest:false,size,sizeAttenuation:false,opacity,toneMapped:false,fog:false,vertexColors:true})
 m.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float radius=length(gl_PointCoord-.5);
   if (radius>.5) discard;
   diffuseColor.a*=1.-smoothstep(.32,.50,radius);`)
 }
 const mesh=new T.Points(g,m)
 mesh.frustumCulled=false;mesh.raycast=()=>{};mesh.renderOrder=22;g.setDrawRange(0,0)
 return mesh
}
const accumulated=38

/** Hydrographic overlay from received packets only. Transparent water
 * exposes the measured bed. Old and current swaths are drawn separately. */
export class Bathymetry{
 group=new T.Group()
 cloud:ReturnType<typeof layer>;active:ReturnType<typeof layer>
 lines:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
 legend?:Legend;mode='';packet?:EchoFrame;spec:EchoSpec;depth:number
 constructor(root:T.Group,spec:EchoSpec,depth:number){
  this.depth=depth;this.spec=spec
  root.add(this.group)
  const n=spec.columns*spec.rows,d=Math.min(devicePixelRatio,2)
  this.cloud=layer(accumulated*n,2.6*d,.61)
  this.active=layer(n,5.35*d,1)
  this.active.renderOrder=23
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(6*n),3).setUsage(T.DynamicDrawUsage))
  const m=new T.LineBasicMaterial({transparent:true,depthWrite:false,opacity:.23,color:0x72e6ff,toneMapped:false,fog:false})
  this.lines=new T.LineSegments(geometry,m)
  this.lines.frustumCulled=false;this.lines.raycast=()=>{};this.lines.renderOrder=21
  this.group.add(this.cloud,this.active,this.lines)
 }
 update(f:Frame,frames:Frame[],index:number,mode:string,traces:boolean){
  const active=mode.startsWith('sonar:'),last=active?lastEcho(frames,index):undefined
  this.group.visible=!!last
  if(!last){this.packet=undefined;this.legend=undefined;return}
  const age=f.time-last.start
  this.lines.visible=age<.6&&!f.values.stale
  this.active.material.opacity=f.values.stale?.42:1
  this.cloud.visible=traces
  if(this.mode===mode&&last===this.packet)return
  this.mode=mode;this.packet=last
  const legend=this.legend=scaleBed(mode,this.depth)
  const colors=legend.colors.map(a=>new T.Color(a)),paint=new T.Color()
  const {columns,rows}=this.spec
  const path=this.lines.geometry.getAttribute('position')
  let tail=0,heads=0,rays=0,seen=0
  for(let i=index;i>=0&&seen<accumulated+1;i--){
   const p=frames[i].sensors?.echo
   if(!p)continue
   const now=p===last
   const g=(now?this.active:this.cloud).geometry
   const xyz=g.getAttribute('position'),rgb=g.getAttribute('color')
   for(let j=0;j<p.time.length;j++){
    if(!p.time[j])continue
    const k=now?heads++:tail++,x=p.point[3*j],y=p.point[3*j+1],z=p.point[3*j+2]
    xyz.setXYZ(k,x,y,z)
    const v=bedColor(p,j,mode,legend)
    colorAt(colors,v,paint)
    rgb.setXYZ(k,paint.r,paint.g,paint.b)
    const row=Math.floor(j/columns),col=j%columns
    if(now&&((row===0||row===rows-1)&&col%2===0||row%2===0&&(col===0||col===columns-1||2*col===columns-1))){
     path.setXYZ(rays++,...p.position);path.setXYZ(rays++,x,y,z)
    }
   }
   seen++
  }
  path.needsUpdate=true;this.lines.geometry.setDrawRange(0,rays)
  for(const m of [this.cloud,this.active]){
   m.geometry.getAttribute('position').needsUpdate=m.geometry.getAttribute('color').needsUpdate=true
   m.geometry.setDrawRange(0,m===this.active?heads:tail)
  }
 }
}

/** World Y isolines on the actual collision surface. No vertex displacement. */
export function surveyBed(){
 const material=new T.MeshStandardMaterial({color:0x0b1823,metalness:.03,roughness:.95,envMapIntensity:.16})
 material.customProgramCacheKey=()=> 'depth-lines'
 material.onBeforeCompile=s=>{
  s.vertexShader='varying vec3 bedXYZ;\n'+s.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\n bedXYZ=(modelMatrix*vec4(position,1.)).xyz;')
  s.fragmentShader=`varying vec3 bedXYZ;
   float contour(float coord,float size){
    float w=fwidth(coord);
    return (1.-smoothstep(.01*size,size,abs(fract(coord+.5)-.5)/max(1.e-6,w)))*smoothstep(.00001,.0001,w);
   }
   `+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    float band=.55*contour(10.*bedXYZ.y,1.12)+.85*contour(2.*bedXYZ.y,1.5);
    float plan=.27*(contour(bedXYZ.z,1.)+contour(bedXYZ.x,1.));
    diffuseColor.rgb+=vec3(.021,.044,.073)*(band+plan);
   `)
 }
 return material
}
