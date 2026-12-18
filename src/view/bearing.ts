import * as T from 'three'
import {terrainHeight} from '../environment/terrain.ts'
import {theme,spectral} from '../ui/themes.ts'
import {mesh,texture} from './resources.ts'
import type {Lab,Frame} from '../experiments/lab.ts'
import {rotate,X} from '../math/linear.ts'

/** Horizontal azimuth protractor. The inner index points along the physical
 * body X axis projected into the XZ plane. The fixed graduation is in degrees. */
export function bearing(parent:T.Group,lab:Lab){
 const id=lab.def.platform??lab.def.id,road=lab.rig.terrain
 if(!['aerial','uav','takeoff','ugv','landing','usv','trail','stair','quadruped','humanoid'].includes(id)||!spectral())return
 const r=road?(id==='ugv'?.635:.59):id==='usv'?1.12:(lab.p.radius??.235)+.038
 const size=r*2.24,group=new T.Group()
 const palette=theme()
 const marks=texture(1536,1536,c=>{
  c.translate(768,768)
  const radius=1536/2.24
  const arc=(r:number,a:number,b:number,width:number,alpha:number,color:string)=>{
   c.beginPath();c.lineWidth=width;c.strokeStyle=color;c.globalAlpha=alpha;c.arc(0,0,r,a*Math.PI/180,b*Math.PI/180);c.stroke()
  }
  arc(radius-39,0,360,1.9,.30,palette.mark)
  arc(radius-96,0,360,1.4,.23,palette.mark)
  for(let i=0;i<360;i+=90){
   arc(radius+2,i+3,i+87,2,.43,palette.mark)
   arc(radius-39,i-9,i+9,4,.67,palette.mark)
  }
  for(let i=0;i<360;i+=2){
   const a=i*Math.PI/180,major=i%30===0
   c.save();c.rotate(-a)
   c.fillStyle=palette.mark;c.globalAlpha=major?.87:i%10===0?.65:.38
   c.fillRect(radius-33,-(major?2:1.4),major?31:i%10===0?20:10,major?4:2.8)
   if(i%30===0){
    c.translate(radius+39,0);c.rotate(-Math.PI/2)
    c.font='500 25px Consolas,monospace';c.textAlign='center';c.textBaseline='middle'
    c.fillText(String(i).padStart(3,'0'),0,0)
   }
   c.restore()
  }
 })
 const indicator=texture(1024,1024,c=>{
  c.translate(512,512);const radius=1024/2.24
  const tone=palette.accent
  c.strokeStyle=tone;c.fillStyle=tone;c.lineWidth=3.5
  c.beginPath();c.arc(0,0,radius-29,-.165,.165);c.stroke()
  c.beginPath();c.moveTo(radius-34,0);c.lineTo(radius-58,13);c.lineTo(radius-53,0);c.lineTo(radius-58,-13);c.closePath();c.fill()
  const glow=c.createRadialGradient(radius-32,0,1,radius-32,0,100)
  glow.addColorStop(0,tone+'19');glow.addColorStop(1,tone+'00');c.fillStyle=glow
  c.fillRect(radius-140,-105,223,210)
  c.fillStyle=tone;c.globalAlpha=.65;c.fillRect(-radius+31,-2,22,4)
 })
 parent.add(group)
 const layer=(map:T.Texture,order:number)=>{
  const n=road?52:1,g=new T.PlaneGeometry(size,size,n,n)
  g.rotateX(-Math.PI/2)
  const plane=mesh(group,g,new T.MeshBasicMaterial({map,transparent:true,toneMapped:false,side:T.DoubleSide,depthWrite:false}))
  // A heading overlay is instrumentation. Coplanar transparent cards
  // must not intercept light at an actual water or contact interface.
  plane.userData.guide=true
  plane.renderOrder=order;plane.castShadow=plane.receiveShadow=false
  return plane
 }
 const fixed=layer(marks,1),pointer=layer(indicator,2)
 const update=(f:Frame,visible:boolean)=>{
  group.visible=visible
  if(!visible)return
  const b=f.bodies[lab.rig.primary.id],u=rotate(b.q,X)
  const yaw=Math.atan2(-u[2],u[0])
  pointer.visible=Math.hypot(u[0],u[2])>1e-4
  pointer.rotation.y=yaw
  const [x,y,z]=b.p
  if(road){
   const base=terrainHeight(road,x,z,f.depth)
   group.position.set(x,base+.003,z)
   for(const plane of [fixed,pointer]){
    const p=plane.geometry.getAttribute('position'),a=plane.rotation.y,c=Math.cos(a),s=Math.sin(a)
    for(let i=0;i<p.count;i++){
     const v=p.getX(i),w=p.getZ(i)
     p.setY(i,terrainHeight(road,x+c*v+s*w,z-s*v+c*w,f.depth)-base)
    }
    p.needsUpdate=true
   }
  }else group.position.set(x,id==='usv'?y:Math.max(.002,y-.071),z)
 }
 return update
}
