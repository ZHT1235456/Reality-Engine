import {Coast} from '../hydro/coast.ts'
import {FleetLoads} from '../hydro/fleet-loads.ts'
import {World} from '../dynamics/world.ts'
import type {Body} from '../dynamics/body.ts'
import {islands,PassagePlanner,separate,blend} from '../missions/passage.ts'
import {box,sphere} from '../geometry/shapes.ts'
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
function slot(air:boolean,row:number,col:number,shape:number,spread:number,alt:number,survey:boolean):V{
 if(air&&survey)return [13+1.5*(1-2*row),alt,col*3.4]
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
function sail(m:Member,target:V,v:number,water:FleetLoads,i:number,t:number,h:number,feed?:number){
 const b=m.b,e=sub(target,b.p),nose=rotate(b.q,X)
 const vx=dot(b.v,nose)
 const limit=feed===undefined?.61:.78
 const course=clamp(Math.atan2(.75*e[2]+(feed??0),Math.max(.55,v)),-limit,limit)
 const yaw=Math.atan2(-nose[2],nose[0])
 const speed=clamp((v+.82*e[0])/(feed===undefined?1:Math.max(.72,nose[0])),-.6,3.5)
 const drive=clamp(46*(speed-vx)+5*speed*Math.abs(speed),-48,94)
 const moment=clamp((feed===undefined?19:32)*(-course-yaw)-(feed===undefined?4:8)*b.w[1],-12,12)
 water.apply(i,b,t,h,drive,moment)
}
export const fleet:Experiment={
 id:'fleet',name:'海空联合编队',category:'多机编队',stage:10,description:'6 架无人机 · 24 艘无人艇 · 前出侦察与自主导航',
 hz:30,rates:[30,60],duration:160,follow:true,
 inputs:[{...param('chart','航行海域','',1,0,2,1),choices:['开阔水面','交错岛礁','镜像岛礁']},
 {...param('interaction','艇间水动力','',3,0,3,1),choices:['关闭反馈','仅兴波','仅射流','联合']},
 param('cruise','编队航速','m/s',1.35,.6,2.4,.05,true),param('spread','艇列间距','m',1.95,1.65,2.6,.05,true),
 param('altitude','伴飞高度','m',2.4,1.6,5,.1,true),param('wave','入射波高','m',.065,0,.22,.005),
 param('shortSea','风浪有效波高','mm',32,0,50,1),
 {...param('windDir','风浪传播方向','°',132,-180,180,1),active:p=>p.shortSea>0}],
 commands:[{id:'form',arg:0,name:'矩形阵'},{id:'form',arg:1,name:'楔形阵'},{id:'form',arg:2,name:'斜列阵'},{id:'gust',arg:1,name:'侧风扰动'}],
 channels:[channel('navPhase','航行阶段','',0),channel('knownReefs','探明岛礁','处',0),channel('risks','避碰干预','项',0),channel('fleetSpeed','平均艇速','m/s',2),channel('fleetAlt','平均飞行高度','m',2),channel('slotError','队形均方根误差','m',2),channel('nearest','最近艇心距离','m',2),channel('pattern','目标阵型','',0),channel('boatCount','无人艇','艘',0),channel('airCount','无人机','架',0),
 channel('wakeEta','后艇扰动水位 RMS','mm',2),channel('wakeSpeed','后艇扰动流速 RMS','m/s',3),channel('wakeJet','后艇射流 RMS','m/s',3),
 channel('wakeForce','后艇附加载荷','N',2),channel('wakeRoll','后艇附加横摇力矩','N·m',3),channel('wakePitch','后艇附加纵摇力矩','N·m',3),
 channel('wakeYaw','后艇附加偏航力矩','N·m',3),channel('shipRoll','后艇横摇','°',2),channel('shipPitch','后艇纵摇','°',2),
 channel('surfPower','破浪与撞礁耗散','W',2),channel('spray','空中水滴包','个',0),channel('sprayHigh','水滴最高高程','m',3),channel('runup','湿润岸线高程','m',3),channel('breakWork','破浪累计耗散','J',2)],
 camera:p=>p.chart?{eye:[-17,22,17],look:[5,.8,0],span:23,followOffset:[3.75,.7,.975]}:({eye:[-13,15,17],look:[0,.8,0],span:15,followOffset:[-1.25,.7,.975]}),
 setup(p,dt){
  const world=new World({gravity:[0,-g,0],ccd:false})
  const hull=catamaran(0,0,undefined,true,true),quad=buildQuad(.235,0,0,true,true)
  const spec={...calm,depth:6,length:19.2,band:0},wave={height:p.wave,period:2.6,direction:.83,chop:p.shortSea*.001,windHeading:p.windDir*Math.PI/180}
  const sea=new Incident(spec,wave),waveFrame=new Float32Array(new Wake(spec).state)
  const y=hull.model.props.center[1]-equilibrium(hull.cells.map(c=>c.outer),hull.model.props,spec.rho).level
  const members:Member[]=[],visuals:Visual[]=[],assemblies:Record<string,AssemblyModel>={}
  for(const air of [false,true]){
   const model=air?quad.model:hull.model
   const lod={...model,parts:model.parts.filter(a=>a.role!=='inner'&&a.role!=='fastener'&&(a.volume>(air?1e-6:1e-5)||a.group.startsWith('桨叶')||a.marking))}
   for(let i=0;i<(air?6:24);i++){
    const row=Math.floor(i/(air?3:6)),col=air?2*(i%3-1):i%6-2.5
    const n=String(i+1).padStart(2,'0'),id=air?'air'+n:i===8?'ship':'boat'+n
    const pos=slot(air,row,col,0,p.spread,p.altitude,!!p.chart)
    if(!air)pos[1]=y+sea.level(pos[0],pos[2],0)
    const b=world.add({id,mass:model.props.mass,inertia:model.props.inertia,p:pos,v:[p.cruise,0,0],
     mask:air?1:-1,shape:air?box(.5,.21,.5):box(1.46,.48,.76)})
    members.push({b,air,row,col,spin:0,thrust:air?b.mass*g:0})
    assemblies[id]=lod
    visuals.push({id,label:(air?'无人机 A':'无人艇 S')+n,color:air?0xf1bd42:0x40c4de})
   }
  }
  const terrain=islands(p.chart),pilot=new PassagePlanner()
  terrain.forEach(({x,z,r},i)=>world.add({id:'reef'+i,mass:0,shape:sphere(r),p:[x,0,z],layer:2,mask:1}))
  const boats=members.filter(m=>!m.air).map(m=>m.b),scouts=members.filter(m=>m.air).map(m=>m.b)
  const offsets=boats.map(():V=>[0,0,0])
  const coast=new Coast(terrain,sea)
  const water=new FleetLoads(boats.length,sea,y,hull.model.props.center,p.interaction,terrain,coast)
  let risks=0,navPhase=0
  let advance=0,v=p.cruise,shape=0,wind=0
  const target=(m:Member)=>{
   const q=slot(m.air,m.row,m.col,shape,p.spread,p.altitude,!!p.chart)
   q[0]+=advance
   if(!m.air&&p.chart){
    const base=advance+3.75-2.5*m.row,gate=pilot.at(base)
    if(gate)q[0]+=(base-q[0])*blend(base,gate.x)
    q[2]=pilot.lateral(q[0],m.col,p.spread)
   }
   return q
  }
  return {world,visuals,assemblies,primary:world.get('ship'),site:'harbour',cycles:Math.round(dt*120),
   after:h=>{
    water.end(world.time,h)
    coast.step(world.time,boats[8].p[0],water.field,p.interaction)
   },
   compute:p.chart?'CPU + WASM':'CPU',surf:()=>coast.snapshot(),stern:()=>water.history.slice(),
   ocean:{spec,wave,cells:[],center:hull.model.props.center},wave:()=>waveFrame.slice(),
   extra:()=>{const a:Values={dx:0,dy:0,dz:0,advance,knownMask:terrain.reduce((n,r,i)=>pilot.known.some(k=>k.x===r.x&&k.z===r.z)?n|(1<<i):n,0)}
    pilot.passages.forEach((g,i)=>{a['cross'+i]=g.x;a['shift'+i]=g.shift})
    for(const m of members)if(m.air)a[m.b.id]=m.spin;return a},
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
    water.begin(world.time)
    let demand=p.cruise
    if(p.chart){
     pilot.observe(scouts,terrain,world.time,p.spread)
     risks=separate(boats,pilot.known,offsets)
     const gate=pilot.passages.find(g=>g.x-advance>=-30&&g.x-advance<23)
     const ahead=gate?gate.x-advance:Infinity
     navPhase=!gate?0:gate.blocked?4:ahead>7?1:ahead< -7?3:2
     if(gate)demand=gate.blocked?0:Math.min(1.25,demand)
    }
    v+=clamp(demand-v,-.45*h,.45*h)
    for(const [i,m] of members.entries()){
     if(m.air)fly(m,target(m),v,h)
     else if(p.chart){
      const q=target(m),z=(x:number)=>pilot.lateral(x,m.col,p.spread)
      const feed=v*(z(q[0]+.15)-z(q[0]-.15))/.3
      q[0]+=offsets[i][0];q[2]+=offsets[i][2]
      sail(m,q,v,water,i,world.time,h,feed)
     }
     else sail(m,target(m),v,water,i,world.time,h)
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
    const probe=boats[8],wake=water.loads[8],up=rotate(probe.q,Y)
    const shipRoll=Math.atan2(-rotate(probe.q,[0,0,1])[1],up[1])*180/Math.PI
    const shipPitch=Math.asin(clamp(rotate(probe.q,X)[1],-1,1))*180/Math.PI
    return {surfPower:coast.power,spray:coast.count,sprayHigh:coast.high,runup:coast.runup,breakWork:coast.work,surfMassError:coast.error,surfCfl:coast.cfl,sprayEmitted:coast.emitted,spraySaturated:coast.saturated,
     wakeEta:1e3*wake.eta,wakeSpeed:wake.flow,wakeJet:wake.jet,wakeForce:wake.df,wakeRoll:wake.roll,wakePitch:wake.pitch,wakeYaw:wake.yaw,shipRoll,shipPitch,navPhase,risks,knownReefs:pilot.known.length,fleetSpeed:speed/24,fleetAlt:alt/6,slotError:Math.sqrt(err/30),nearest,pattern:shape,boatCount:24,airCount:6}
   }}
 }
}
