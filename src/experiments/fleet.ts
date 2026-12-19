import {World} from '../dynamics/world.ts'
import type {Body} from '../dynamics/body.ts'
import {box} from '../geometry/shapes.ts'
import type {AssemblyModel} from '../geometry/assembly.ts'
import {catamaran} from '../models/vessel.ts'
import {buildQuad,armGroups} from '../models/quad.ts'
import {equilibrium} from '../hydro/statics.ts'
import {calm,Incident,Wake} from '../hydro/sea.ts'
import {clamp,rotate,unrotate,sub,scale,cross,mv,unit,dot,X,Y,expQ,type V} from '../math/linear.ts'
import {channel,param,type Experiment,type Visual,type Values} from './lab.ts'

const g=9.81
type Member={b:Body;air:boolean;row:number;col:number;spin:number;thrust:number}
// Slots are control references only. The world advances all thirty bodies.
function slot(air:boolean,row:number,col:number,shape:number,spread:number,alt:number):V{
 const x=(air?1.5:1.25)*(air?1-2*row:3-2*row)
 const z=col*spread
 return [x-(shape===1?.82:shape===2?-.52:0)*(shape===1?Math.abs(col):col),air?alt:0,z]
}
function fly(m:Member,target:V,v:number,h:number){
 const b=m.b,e=sub(target,b.p),up=rotate(b.q,Y)
 const demand:V=[clamp(1.5*e[0]+2*(v-b.v[0]),-3,3),clamp(g+4*e[1]-3*b.v[1],3,16),clamp(1.5*e[2]-2*b.v[2],-3,3)]
 const tilt=cross(up,unit(demand)),nose=rotate(b.q,X)
 const alpha:V=[55*tilt[0]-12*b.w[0],10*nose[2]-6*b.w[1],55*tilt[2]-12*b.w[2]]
 const torque=rotate(b.q,mv(b.inertia,unrotate(b.q,alpha)))
 b.applyTorque(torque.map(x=>clamp(x,-.55,.55)) as V)
 m.thrust+=(b.mass*demand[1]/Math.max(.7,up[1])-m.thrust)*(1-Math.exp(-h/.06))
 b.applyForce(scale(up,m.thrust))
 m.spin+=Math.sqrt(m.thrust/(4*1.2e-5))*h
}
function sail(m:Member,target:V,v:number,sea:Incident,t:number,freeboard:number){
 const b=m.b,e=sub(target,b.p),nose=rotate(b.q,X),side=rotate(b.q,[0,0,1])
 // Four waterplane patches with a linearized draft response and heave damping.
 for(const x of [-.44,.44])for(const z of [-.24,.24]){
  const p=b.world([x,-freeboard,z])
  const vy=b.v[1]+cross(b.w,sub(p,b.p))[1]
  const lift=b.mass*.25*clamp(g+93*(sea.level(p[0],p[2],t)-p[1])-12*vy,0,3*g)
  b.applyForce([0,lift,0],p)
 }
 const vx=dot(b.v,nose),vz=dot(b.v,side)
 const course=clamp(Math.atan2(.75*e[2],Math.max(.55,v)),-.61,.61)
 const yaw=Math.atan2(-nose[2],nose[0])
 const speed=clamp(v+.82*e[0],-.6,3.5)
 const drive=clamp(46*(speed-vx)+5*speed*Math.abs(speed),-48,94)
 const moment=clamp(19*(-course-yaw)-16*b.w[1],-12,12)
 for(const s of [-1,1])b.applyForce(scale(nose,clamp(drive/2+s*moment/.5,-32,55)),b.world([-.56,0,.25*s]))
 b.applyForce(scale(nose,-5*vx*Math.abs(vx)))
 b.applyForce(scale(side,-72*vz))
}
export const fleet:Experiment={
 id:'fleet',name:'海空联合编队',category:'多机编队',stage:10,description:'6 架无人机 · 24 艘无人艇 · 海上队形切换',
 hz:30,rates:[30,60],duration:90,follow:true,
 inputs:[param('cruise','编队航速','m/s',1.35,.6,2.4,.05,true),param('spread','艇列间距','m',1.95,1.65,2.6,.05,true),
 param('altitude','伴飞高度','m',2.4,1.6,5,.1,true),param('wave','入射波高','m',.065,0,.22,.005)],
 commands:[{id:'form',arg:0,name:'矩形阵'},{id:'form',arg:1,name:'楔形阵'},{id:'form',arg:2,name:'斜列阵'},{id:'gust',arg:1,name:'侧风扰动'}],
 channels:[channel('fleetSpeed','平均艇速','m/s',2),channel('fleetAlt','平均飞行高度','m',2),channel('slotError','队形均方根误差','m',2),channel('nearest','最近艇心距离','m',2),channel('pattern','目标阵型','',0),channel('boatCount','无人艇','艘',0),channel('airCount','无人机','架',0)],
 camera:()=>({eye:[-13,15,17],look:[0,.8,0],span:15,followOffset:[-1.25,.7,.975]}),
 setup(p,dt){
  const world=new World({gravity:[0,-g,0],ccd:false})
  const hull=catamaran(0,0,undefined,true,true),quad=buildQuad(.235,0,0,true,true)
  const spec={...calm,depth:6},wave={height:p.wave,period:2.6,direction:.83}
  const sea=new Incident(spec,wave),waveFrame=new Float32Array(new Wake(spec).state)
  const y=hull.model.props.center[1]-equilibrium(hull.cells.map(c=>c.outer),hull.model.props,spec.rho).level
  const members:Member[]=[],visuals:Visual[]=[],assemblies:Record<string,AssemblyModel>={}
  for(const air of [false,true]){
   const model=air?quad.model:hull.model
   const lod={...model,parts:model.parts.filter(a=>a.role!=='inner'&&a.role!=='fastener'&&(a.volume>(air?1e-6:1e-5)||a.group.startsWith('桨叶')||a.marking))}
   for(let i=0;i<(air?6:24);i++){
    const row=Math.floor(i/(air?3:6)),col=air?2*(i%3-1):i%6-2.5
    const n=String(i+1).padStart(2,'0'),id=air?'air'+n:i===8?'ship':'boat'+n
    const pos=slot(air,row,col,0,p.spread,p.altitude)
    if(!air)pos[1]=y+sea.level(pos[0],pos[2],0)
    const b=world.add({id,mass:model.props.mass,inertia:model.props.inertia,p:pos,v:[p.cruise,0,0],
     shape:air?box(.5,.21,.5):box(1.46,.48,.76)})
    members.push({b,air,row,col,spin:0,thrust:air?b.mass*g:0})
    assemblies[id]=lod
    visuals.push({id,label:(air?'无人机 A':'无人艇 S')+n,color:air?0xf1bd42:0x40c4de})
   }
  }
  let advance=0,v=p.cruise,shape=0,wind=0
  const target=(m:Member)=>{
   const q=slot(m.air,m.row,m.col,shape,p.spread,p.altitude)
   q[0]+=advance
   return q
  }
  return {world,visuals,assemblies,primary:world.get('ship'),site:'harbour',cycles:Math.round(dt*120),
   ocean:{spec,wave,cells:[],center:hull.model.props.center},wave:()=>waveFrame.slice(),
   extra:()=>{const a:Values={dx:0,dy:0,dz:0};for(const m of members)if(m.air)a[m.b.id]=m.spin;return a},
   motion:(id,a)=>{
    const result:Record<string,{pivot:V;q:ReturnType<typeof expQ>}>={}
    if(id.startsWith('air'))quad.rotors.forEach(({pivot,hand},i)=>{
     const groups=armGroups(i)
     result[groups[2]]=result[groups[3]]={pivot,q:expQ(Y,hand*a[id])}
    })
    return result
   },
   command:(key,arg)=>{if(key==='form'&&[0,1,2].includes(arg))shape=arg;if(key==='gust')wind=1.4},
   before:h=>{
    v+=clamp(p.cruise-v,-.45*h,.45*h)
    for(const m of members){
     if(m.air)fly(m,target(m),v,h)
     else sail(m,target(m),v,sea,world.time,y)
     if(wind>0)m.b.applyForce([0,0,m.air?2.2:12])
    }
    wind=Math.max(0,wind-h);advance+=h*v
   },
   read:()=>{
    let err=0,speed=0,alt=0,nearest=Infinity
    for(const [i,m] of members.entries()){
     const d=sub(target(m),m.b.p)
     err+=d[0]**2+d[2]**2+(m.air?d[1]**2:0)
     if(m.air){alt+=m.b.p[1];continue}
     speed+=Math.hypot(m.b.v[0],m.b.v[2])
     for(let j=0;j<i;j++){const q=sub(m.b.p,members[j].b.p);nearest=Math.min(nearest,Math.hypot(q[0],q[2]))}
    }
    return {fleetSpeed:speed/24,fleetAlt:alt/6,slotError:Math.sqrt(err/30),nearest,pattern:shape,boatCount:24,airCount:6}
   }}
 }
}
