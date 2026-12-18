import * as T from 'three'
import type {Frame} from '../../experiments/lab.ts'
/** A replayable subset of actual optical returns. Missing returns
 * have no apparent endpoint. Coordinates belong to the captured scan. */
export class Footing{
 root=new T.Group()
 lines=new T.BufferGeometry()
 dots=new T.BufferGeometry()
 plane=new T.BufferGeometry()
 light=new T.LineBasicMaterial({color:0x59fce0,transparent:true,opacity:.35,depthWrite:false,toneMapped:false})
 point=new T.PointsMaterial({color:0x99ff37,size:6,sizeAttenuation:false,toneMapped:false})
 stop=new T.LineBasicMaterial({color:0xff5228,toneMapped:false})
 constructor(parent:T.Object3D){
  const bounds=(g:T.BufferGeometry,n:number)=>g.setAttribute('position',new T.BufferAttribute(new Float32Array(n*3),3))
  this.root.add(new T.LineSegments(bounds(this.lines,42),this.light),new T.Points(bounds(this.dots,21),this.point),new T.LineSegments(bounds(this.plane,6),this.stop))
  this.root.traverse(o=>{o.frustumCulled=false;o.userData.guide=true})
  this.root.visible=false;parent.add(this.root)
 }
 update(f:Frame,active:boolean,half:number){
  const e=f.extra,z=f.values,n=e.fanPoints??0
  this.root.visible=!!(active&&n&&!z.scanStale)
  if(!this.root.visible)return
  const a=this.lines.getAttribute('position'),b=this.dots.getAttribute('position')
  for(let j=0;j<n;j++){
   const k='echo'+j,x=e[k+'X'],y=e[k+'Y']+.006,w=e[k+'Z']
   a.setXYZ(2*j,e.fanX,e.fanY,e.fanZ);a.setXYZ(2*j+1,x,y,w);b.setXYZ(j,x,y,w)
  }
  a.needsUpdate=b.needsUpdate=true
  this.lines.setDrawRange(0,2*n);this.dots.setDrawRange(0,n)
  this.light.color.setHex(z.ledgeStop?0xff7e42:0x59fce0)
  const q=this.plane.getAttribute('position')
  if(z.observedEdge){
   const x=e.limitX,h=z.y-z.height+.027
   q.setXYZ(0,x,h,-half);q.setXYZ(1,x,h,half)
   for(let j=0;j<2;j++){
    const w=(j*2-1)*half
    q.setXYZ(2+j*2,x,h,w);q.setXYZ(3+j*2,x,h+.14,w)
   }
   q.needsUpdate=true
  }
  this.plane.setDrawRange(0,z.observedEdge?6:0)
 }
}
