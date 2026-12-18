import {lane} from '../../missions/rock-route.ts'
import * as T from 'three'
import type {Frame,Lab} from '../../experiments/lab.ts'
import {add,rotate,sub,type V} from '../../math/linear.ts'
import {chart,panel,valveX} from '../../missions/plans.ts'
import {valvePoint} from '../../missions/industrial.ts'
import {gaugeHeight,gaugeLimits,gaugeZ} from '../../recovery/gauge.ts'
import {stations as circuits,site} from '../../recovery/spec.ts'
import {radiometer} from '../../models/dog.ts'
import {terrainHeight} from '../../environment/terrain.ts'
import {mesh,finish} from '../resources.ts'
import {Yard,vertical} from './construction.ts'
import {sign,ice,safety,steel,ink} from './wayfinding.ts'

/** Fixture geometry and operational guides. Never advances a task or
 * applies a pose to a simulated body. Press travel comes from contact. */
export function operationSite(root:T.Group,lab:Lab,redraw:()=>void){
 const d=lab.rig.mission!
 const plan=d.plan,y=new Yard(root,redraw)
 const recovery=plan.id.startsWith('flood-')
 const animate:((f:Frame)=>void)[]=[]
 if(plan.platform==='uav'){
  const {x,y:h,z,side}=chart,n=8
  y.box([x+.02,h,z],[.04,side,side],ink)
  y.box([x+.055,h/2,z],[.055,h,.055],steel,'steel')
  if(recovery){
   for(const [i,offset] of gaugeZ.entries()){
    const center=z+offset
    y.box([x-.001,h,center],[.002,gaugeHeight+.036,.221],ice)
    for(let j=0;j<=40;j++){
     const yy=h+gaugeHeight*(j/40-.5)
     const length=j%10===0?.19:j%5===0?.12:.068
     y.box([x-.003,yy,center-.099+length/2],[.003,j%5===0?.007:.003,length],ink)
    }
    const bar=mesh(root,new T.BoxGeometry(.009,.014,.226),finish(i?0xd33156:0x0078e6,.2,.4),[x-.006,h,center])
    animate.push(f=>{bar.position.y=h+gaugeHeight*((i?f.values.weirSight:f.values.foreSight)/gaugeLimits[i]-.5)})
    sign(y,[x-.002,h-.426,center],.29,.086,-Math.PI/2,i?'WEIR':'LEVEL',i?'0 — 200 MM':'0 — 2 M',i?'#ff7c93':'#75d9ff')
   }
  }else for(let j=0;j<n;j++)for(let k=0;k<n;k++){
   const edge=(j===0||j===n-1)&&(k===0||k===n-1)
   y.box([x-.0004,h+((j+.5)/n-.5)*side,z+((k+.5)/n-.5)*side],[.001,side/n,side/n],edge?safety:(j+k)%2?ink:ice)
  }
  if(!recovery)sign(y,[x-.002,h-.45,0],.44,.10,-Math.PI/2,'SCAN  04','OPTICAL   /   720 mm')
 }
 if(plan.platform==='humanoid'){
  const boards=plan.steps.slice(0,d.period).filter(g=>g.work).map(g=>g.x)
  if(d.params.survey)boards.splice(3,1)
  const commands=boards.length
  if(recovery){
   boards.push(...site.poleX.filter(x=>x!==boards[0]))
   if(lab.def.id==='flood-humanoid'&&d.params.rescue>0)boards.push(site.releaseX)
  }
  for(const [i,x] of boards.entries()){
   const side=d.params.survey&&i%2?-1:1
   const h=panel.y,z=side*panel.z
   y.box([x,h/2,z+side*.104],[.074,h,.073],steel,'steel')
   y.box([x,.035,z+side*.04],[.27,.067,.18],ink)
   y.box([x,h,z+side*.093],[.353,.418,.09],ink)
   for(const a of [-1,1]){
    y.box([x+.172*a,h,z+side*.052],[.014,.414,.023],safety)
    for(const b of [-1,1])y.rod([x+a*.134,h+.185*b,z+side*.049],.008,.012,steel,'steel',vertical,6)
   }
   const code=recovery?(x===site.enableX?'AUX':x===site.resetX?'RUN':x===site.releaseX?'REV':circuits[site.poleX.findIndex(p=>p===x)+1]):['A','B','C','RST'][i]
   sign(y,[x,h+.151,z+side*.047],.225,.068,side>0?Math.PI:0,'RELAY   '+code,x===site.releaseX?'HOLD   /   REVERSE':'PUSH   /   RELEASE')
   sign(y,[x,h+.038,z+side*.14],.29,.149,side>0?0:Math.PI,'IO   '+code,'CONTACT    STATION')
   const face=new T.Group()
   face.rotation.y=side>0?0:Math.PI
   root.add(face)
   mesh(face,new T.BoxGeometry(2*panel.halfX,2*panel.halfY,.017),finish(0xe9ae35,.22,.43),[0,0,.0085])
   const surround=new T.MeshStandardMaterial({color:0x2c3c49,metalness:.52,roughness:.46})
   mesh(face,new T.TorusGeometry(.063,.004,10,36),surround,[0,0,-.001])
   const light=new T.MeshStandardMaterial({color:0x101924,emissive:0x212e3a})
   mesh(root,new T.BoxGeometry(.164,.015,.013),light,[x,h-.146,z+side*.04])
   for(let j=0;j<3;j++)mesh(face,new T.BoxGeometry(.075,.005,.002),surround,[0,(j-1)*.016,-.001])
   animate.push(f=>{
    const v=f.values,mm=v.opContact===i?v.opTravel:0
    face.position.set(x,h,z+side*mm*.001)
    const ix=d.params.survey&&i===3?4:v.diverted&&x===site.resetX?3:x===site.releaseX?2:i
    const used=i<commands||x===site.releaseX&&v.diverted
    light.emissive.setHex(used&&v['done'+((v.opRound-1)*d.period+ix)]>=0?0x1df7b6:mm>=panel.trip*1000?0xffb818:0x212e3a)
   })
  }
 }
 if(plan.platform==='quadruped'){
  const route=d.route,terrain=lab.rig.terrain
  if(route&&terrain){
   const line=new T.Line(new T.BufferGeometry().setFromPoints(Array.from({length:501},(_,i)=>{
    const x=i*.02,z=lane(route,x)
    return new T.Vector3(x,terrainHeight(terrain,x,z)+.009,z)
   })),new T.LineDashedMaterial({color:0x66f4ff,dashSize:.095,gapSize:.044,toneMapped:false}))
   line.computeLineDistances();line.userData.guide=true;root.add(line)
  }
  const points=new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()])
  const ray=new T.Line(points,new T.LineDashedMaterial({color:0xffdf81,dashSize:.048,gapSize:.018,toneMapped:false}))
  ray.frustumCulled=false;ray.userData.guide=true;root.add(ray)
  const center=lab.rig.assemblies!.base.props.center
  animate.push(f=>{
   const v=f.values,idx=d.params.survey?valveX.indexOf(v.opTargetX):v.opLocal<3?v.opLocal:v.opHot
   ray.visible=idx>=0&&v.opAligned>0&&v.opState===1
   if(!ray.visible)return
   const a=f.bodies.base,p=add(a.p,rotate(a.q,sub(radiometer,center)))
   const q=valvePoint(valveX[idx],lab.rig.terrain!.deck?.half??.86)
   points.setFromPoints([new T.Vector3(...p),new T.Vector3(...q)])
   ray.computeLineDistances()
  })
 }
 if(plan.platform==='ugv'||plan.platform==='usv'){
  const boat=plan.platform==='usv'
  if(!boat&&recovery){
   const g=plan.steps[plan.steps.length/2-1]
   const x=g.x-.13,z=g.z,ground=(x:number,z:number)=>terrainHeight(lab.rig.terrain!,x,z)
   for(const a of [-1,1]){
    for(let k=-3;k<=3;k++){
     const px=x+.147*k,pz=z+.6*a
     y.box([px,ground(px,pz)+.005,pz],[.144,.012,.07],k%2?ice:ink)
    }
    const px=x+.84,pz=z+.43*a,b=ground(px,pz)
    y.rod([px,b+.338,pz],.028,.676,steel,'steel',vertical)
    y.rod([px,b+.683,pz],.038,.092,0x37dec6,'steel',vertical)
   }
   const mx=x+.95,mh=ground(mx,z)
   y.box([mx,mh+.31,z],[.32,.62,.62],ink)
   y.box([mx-.167,mh+.33,z],[.021,.49,.55],steel,'steel')
   sign(y,[mx-.18,mh+.48,z],.5,.152,-Math.PI/2,g.x===site.nearX?'EAST  1':'WEST  2','DC COUPLER  /  51 V','#5cfad8')
   for(const i of [-1,1]){
    y.box([mx-.19,mh+.224,z+.095*i],[.046,.131,.121],i>0?0xdb422f:ink)
   }
  }
  const stations=new Set<number>()
  for(const [i,g] of plan.steps.slice(0,d.period).entries()){
   if(d.params.survey&&(boat?i>=2:i>=5))continue
   if(!g.work||stations.has(g.x))continue
   stations.add(g.x)
   if(!boat){
    const z=g.z>0?1.98:-1.98,h=terrainHeight(lab.rig.terrain!,g.x,z)
    y.box([g.x,h+.45,z],[.035,.9,.035],steel,'steel')
    const yaw=z>0?Math.PI:0
    sign(y,[g.x,h+.75,z-Math.sign(z)*.022],.384,.24,yaw,'S 0'+(i+1),'SOIL   /   '+g.x+' M')
   }
  }
 }
 y.finish('作业设施')
 const overlay=new T.Group()
 overlay.userData.guide=true
 const material=new T.MeshBasicMaterial({color:0x72efff,transparent:true,opacity:.8,side:T.DoubleSide,depthWrite:false,toneMapped:false})
 const radius=plan.platform==='usv'?.58:plan.platform==='ugv'?.43:.18
 const ring=new T.Mesh(new T.RingGeometry(radius*.95,radius,64),material)
 ring.rotation.x=-Math.PI/2;overlay.add(ring);root.add(overlay)
 animate.push(f=>{
  const v=f.values,x=v.opTargetX,z=v.opTargetZ
  const h=lab.rig.terrain?terrainHeight(lab.rig.terrain,x,z):0
  const p:V=[x,h+(plan.platform==='usv'?.075:.018),z]
  overlay.position.set(...p);overlay.visible=v.opState<3
  material.color.setHex(v.opState===1?0x70ffb5:0x62e9ff)
 })
 return (f:Frame)=>{for(const update of animate)update(f)}
}
