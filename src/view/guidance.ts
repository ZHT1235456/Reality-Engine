import * as T from 'three'
import type {Frame} from '../experiments/lab.ts'
import {type M,principal} from '../math/linear.ts'
import {theme} from '../ui/themes.ts'
import {texture} from './resources.ts'

const overlay={depthTest:false,depthWrite:false,toneMapped:false,transparent:true,fog:false}
function track(points:number,dashed=false){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(points*3),3).setUsage(T.DynamicDrawUsage))
 if(dashed)geometry.setAttribute('lineDistance',new T.BufferAttribute(new Float32Array(points),1))
 const p=new T.Line(geometry,dashed?new T.LineDashedMaterial({...overlay,dashSize:.036,gapSize:.021}):new T.LineBasicMaterial(overlay))
 p.frustumCulled=false;p.renderOrder=9
 return p
}
/** World coordinates are never magnified. The 2σ ellipsoid is for center of
 * mass position, including transport of attitude and cross-covariance. */
export class Guidance {
 group=new T.Group()
 names=new T.Group()
 ellipsoid=new T.Group()
 skin=new T.Mesh(new T.SphereGeometry(1,32,20),new T.MeshBasicMaterial({...overlay,opacity:.16,side:T.DoubleSide}))
 orbit=new T.LineBasicMaterial({...overlay,opacity:.88})
 beacon=new T.Mesh(new T.SphereGeometry(.0035,12,10),new T.MeshBasicMaterial(overlay))
 estimated=track(642);deviation=track(2)
 links:ReturnType<typeof track>[]=[]
 constructor(world:T.Group,field:NonNullable<Frame['field']>){
  const ring=Array.from({length:80},(_,i)=>new T.Vector3(Math.sin(i*Math.PI/40),Math.cos(i*Math.PI/40),0))
  const shape=new T.BufferGeometry().setFromPoints(ring)
  for(let i=0;i<3;i++){
   const loop=new T.LineLoop(shape,this.orbit)
   loop.rotation.set(i===0?Math.PI/2:0,i===1?Math.PI/2:0,0)
   loop.renderOrder=10
   this.ellipsoid.add(loop)
  }
  this.skin.renderOrder=8;this.beacon.renderOrder=11
  this.ellipsoid.add(this.skin)
  this.group.add(this.names,this.ellipsoid,this.beacon,this.estimated,this.deviation)
  const xyz=field.x
  for(let i=0;i<xyz.length/3-1;i++){
   const line=track(2,true)
   this.links.push(line);this.group.add(line)
   line.geometry.getAttribute('position').setXYZ(0,xyz[i*3],xyz[i*3+1],xyz[i*3+2])
   const map=texture(160,94,c=>{
    c.fillStyle='rgba(9,21,35,.90)';c.beginPath();c.roundRect(0,0,160,94,26);c.fill()
    c.font='600 60px Consolas, monospace';c.textAlign='center';c.textBaseline='middle';c.fillStyle='#c9ebff';c.fillText('A'+(i+1),80,48)
   })
   const tag=new T.Sprite(new T.SpriteMaterial({map,...overlay}))
   tag.renderOrder=12
   tag.position.set(xyz[3*i],xyz[3*i+1]+.53,xyz[3*i+2])
   this.names.add(tag)
  }
  world.add(this.group)
 }
 scaleLabels(camera:T.PerspectiveCamera,visible:boolean,height:number){
  this.names.visible=visible
  if(!visible)return
  const size=Math.tan(Math.PI/360*camera.fov)*2/(height*camera.zoom)
  for(const label of this.names.children){
   const h=label.position.distanceTo(camera.position)*size*22
   label.scale.set(h*160/94,h,1)
  }
 }
 update(f:Frame,frames:Frame[],index:number,visible:boolean,traces:boolean){
  this.group.visible=visible
  if(!visible)return
  const v=f.values,p=this.ellipsoid.position.set(v.estX,v.estY,v.estZ),{compare,chart,mark}=theme()
  const {values,vectors}=principal(Array.from({length:9},(_,i)=>v['C'+Math.floor(i/3)+i%3]) as M)
  const [a,b,c,d,e,g,h,k,l]=vectors
  this.ellipsoid.quaternion.setFromRotationMatrix(new T.Matrix4().set(a,b,c,0,d,e,g,0,h,k,l,0,0,0,0,1))
  this.ellipsoid.scale.fromArray(values.map(t=>2*Math.sqrt(Math.max(0,t))))
  this.beacon.position.copy(p)
  this.beacon.material.color.set(compare);this.orbit.color.set(compare);this.skin.material.color.set(compare)
  const ends=this.deviation.geometry.getAttribute('position')
  ends.setXYZ(0,v.x,v.y,v.z);ends.setXYZ(1,p.x,p.y,p.z);ends.needsUpdate=true
  this.deviation.material.color.set(chart)
  this.estimated.visible=traces&&index>0
  if(this.estimated.visible){
   const points=this.estimated.geometry.getAttribute('position'),step=Math.max(1,Math.ceil(index/640))
   let j=0
   for(let i=0;i<index;i+=step){
    const n=frames[i].values
    points.setXYZ(j++,n.estX,n.estY,n.estZ)
   }
   points.setXYZ(j++,p.x,p.y,p.z);points.needsUpdate=true
   this.estimated.geometry.setDrawRange(0,j);this.estimated.material.color.set(compare)
  }
  for(const [i,line] of this.links.entries()){
   const age=v['age'+i]
   line.visible=age>=0
   if(!line.visible)continue
   const points=line.geometry.getAttribute('position'),dists=line.geometry.getAttribute('lineDistance')
   const x=v['tag'+i+0],y=v['tag'+i+1],z=v['tag'+i+2]
   points.setXYZ(1,x,y,z);points.needsUpdate=true
   dists.setX(1,Math.hypot(points.getX(0)-x,points.getY(0)-y,points.getZ(0)-z))
   dists.needsUpdate=true
   line.material.color.set(v['used'+i]?mark:'#ff8079')
   line.material.opacity=Math.max(.2,.72-age*3)
  }
 }
}
