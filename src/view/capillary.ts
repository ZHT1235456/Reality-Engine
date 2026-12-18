import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {tankSeat} from '../geometry/tank-frame.ts'
import {plateDimensions} from '../tracing/mesh.ts'
import {plateIndex} from '../tracing/interface.ts'
import {texture,mesh,finish,bedInsert} from './resources.ts'

/** Micro-cell drawn in mm in its own group. Every glass inside face
 * coincides with the physical wall. Only the two-fluid channel has a lid. */
export function capillaryBench(parent:T.Object3D,spec:VolumeDisplay){
 const [L,H,D]=spec.size.map(u=>1000*u),base=new T.Group()
 base.scale.setScalar(.001);base.position.set(spec.lo[0]+L*.0005,spec.lo[1],spec.lo[2]+D*.0005)
 parent.add(base)
 const glass=new T.MeshPhysicalMaterial({transparent:true,color:0xc1dded,opacity:.052,depthWrite:false,metalness:0,roughness:.045,
  envMapIntensity:.32,ior:plateIndex,side:T.FrontSide})
 const strip=new T.MeshBasicMaterial({transparent:true,color:0xc7e3f9,opacity:.44,depthWrite:false,toneMapped:false})
 const core=finish(0x253549,.72,.28),silver=finish(0x96aabc,.82,.18),rubber=finish(0x17222c,.14,.51)
 const block=(m:T.Material,w:number,h:number,d:number,x:number,y:number,z:number,r=0)=>{
  const b=mesh(base,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),m,[x,y,z])
  if(m===strip)b.userData.guide=true
  if(m.transparent){b.castShadow=b.receiveShadow=false;b.renderOrder=2}
  return b
 }
 const fittings={base:core,cap:silver,gasket:rubber},seat=tankSeat(spec)
 bedInsert(base,L,D,seat.depth*1000,silver)
 for(const f of [...seat.foundation,...seat.pad]){
  const [x,y,z]=f.center,[w,h,d]=f.extent
  const part=block(fittings[f.finish],w*1000,h*1000,d*1000,x*1000,y*1000,z*1000,f.fillet*1000)
  part.name=f.name
  if(seat.pad.includes(f))part.userData.opticalSeat=true
 }
 const plate=texture(1800,600,c=>{
  c.fillStyle='#94a8b6';c.fillRect(0,0,1800,600)
  c.fillStyle='#78909e'
  for(let i=0;i<=36;i++){
   const x=i*50
   c.fillRect(x-1,0,1.6,600)
   for(let j=1;j<12;j++)c.fillRect(x-8,50*j-1,16,2)
  }
  c.fillStyle='#546c7a'
  for(let i=0;i<36;i+=3){
   c.fillRect(i*50-1,0,2,600)
   for(let j=3;j<12;j+=3)c.fillRect(i*50-14,50*j-1.5,28,3)
  }
  c.fillRect(0,299,1800,2)
 })
 const bed=mesh(base,new T.PlaneGeometry(L,D),new T.MeshStandardMaterial({map:plate,metalness:.25,roughness:.58,envMapIntensity:.34}))
 bed.rotation.x=-Math.PI/2;bed.castShadow=false;bed.userData.opticalBed=true
 const clear=plateDimensions(spec).wall*1000
 if(spec.capillary?.column){
  block(glass,L+2*clear,clear,D+2*clear,0,H+clear/2,0)
  for(const s of [-1,1]){
   block(strip,L+2*clear,.08,.10,0,H+clear,s*(D/2+clear))
   block(core,1.12,.52,D+2*clear,s*(L+clear)/2,H+clear+.26,0,.15)
  }
 }
 const screw=new T.CylinderGeometry(.88,.88,.29,36)
 const socket=new T.CylinderGeometry(.434,.434,.043,6)
 for(const i of [-1,1]){
  block(glass,clear,H,D+2*clear,i*(L+clear)/2,H/2,0)
  block(glass,L,H,clear,0,H/2,i*(D+clear)/2)
  block(strip,L,.093,clear,0,H-.05,i*(D+clear)/2)
  block(strip,clear,.093,D+2*clear,i*(L+clear)/2,H-.05,0)
  block(core,1.34,.96,D+2*clear,i*(L/2+1.40),.27,0,.15)
  for(const j of [-1,1]){
   block(strip,.10,H,.10,i*(L/2+clear),H/2,j*(D/2+clear))
   const x=i*(L/2+3.16),z=j*(D/2+.43)
   mesh(base,screw,silver,[x,-.21,z])
   mesh(base,socket,rubber,[x,-.05,z]).rotation.y=(i+j)*.26
  }
 }
 const marks=texture(2048,128,c=>{
  c.fillStyle='#deecf5';c.textAlign='center';c.textBaseline='top';c.font='500 49px Consolas,monospace'
  for(let i=0;i<=L*2;i++){
   const x=2048*i/(2*L)
   c.fillRect(x-1,0,i%2?2:3,i%6===0?34:i%2===0?24:13)
   if(i%6===0&&i&&i<L*2)c.fillText(String(i/2),x,46)
  }
 })
 const horizontal=mesh(base,new T.PlaneGeometry(L,1.86),new T.MeshBasicMaterial({map:marks,transparent:true,depthWrite:false,toneMapped:false}),[0,-1.52,D/2+3.504])
 const ruler=texture(264,2048,c=>{
  c.fillStyle='#e3f1fa';c.textAlign='right';c.textBaseline='middle';c.font='500 78px Consolas, monospace'
  for(let i=0;i<=2*H;i++){
   const y=2048*(1-i/(2*H))
   c.fillRect(264,y-1.6,-(i%4===0?98:i%2===0?65:30),i%2?2:4)
   if(i%4===0&&i&&i<2*H)c.fillText(String(i/2),148,y)
  }
 })
 const x=-L/2-2.45,z=D/2+.3
 block(core,3.06,H+.24,.52,x,H/2-.09,z,.16)
 block(silver,.14,H+.12,.64,x-1.41,H/2-.13,z,.049)
 const upright=mesh(base,new T.PlaneGeometry(2.75,H),new T.MeshBasicMaterial({map:ruler,transparent:true,depthWrite:false,toneMapped:false}),[x+.1,H/2,z+.27])
 for(const s of [horizontal,upright]){s.renderOrder=3;s.castShadow=s.receiveShadow=false}
 return base
}
