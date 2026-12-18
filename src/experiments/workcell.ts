import {type V,add,sub,norm,rotate,scale,clamp,zero,dot,cross,unit} from '../math/linear.ts'
import {type Project,type Motion,validateProject,offset} from '../exchange/model.ts'
import {compile} from '../exchange/physical.ts'
import {metrology} from '../models/metrology.ts'
import {plane} from '../geometry/shapes.ts'
import {bodyFromAssembly,type AssemblyModel} from '../geometry/assembly.ts'
import {World} from '../dynamics/world.ts'
import {Connection} from '../multibody/joints.ts'
import {Sampled} from '../sensors/sample.ts'
import {chain,targetRates} from '../control/manipulator.ts'
import {type Experiment,type Input,type Values,type Visual,channel,param,gravity} from './lab.ts'

const deg=Math.PI/180
const factor=(j:Motion)=>j.type==='slider'?1000:1/deg
const lower=(j:Motion,h:number)=>j.limits?.[0]??(j.type==='slider'?-h:-Math.PI)
const upper=(j:Motion,h:number)=>j.limits?.[1]??(j.type==='slider'?h:Math.PI)
const name=(i:number)=>'axis'+i
const proxy=['dop','bounds','none','facets'] as const
export function workcell(custom?:Project):Experiment{
 const design=custom?validateProject(custom):metrology(),demo=!custom
 const first=compile(design),h=first.report.span,box=first.report.bounds
 const tool=design.tool
 const initial=tool?offset(first.frames[tool.link],tool.point):zero()
 const truth=(p:Values):V=>cart?[p.xGoal*.001,p.yGoal*.001,p.zGoal*.001]:initial
 const ids=design.links.flatMap((b,i)=>b.joint&&['hinge','slider'].includes(b.joint.type)?[i]:[])
 const controlled=ids.length>0
 let cart=false
 if(tool)try{cart=chain(design,tool.link).length>0}catch{cart=false}
 const targets:V=demo?[313,268,-119]:scale(initial,1e3)
 const linkName=(i:number)=>(design.links[i].joint?.name||design.links[i].name).slice(0,16)
 const limit=Math.max(20,Math.ceil(1000*h))
 const p0=design.defaultFixed||!first.report.release?1:0
 const inputs:Input[]=[]
 if(controlled){
  inputs.push({...param('drive','执行器','',demo?2:0,0,cart?2:1,1),choices:['断电','关节',...(cart?['工具点']:[])]})
  if(cart)for(const [i,k] of ['x','y','z'].entries()){
   const v=Number(targets[i].toFixed(3))
   inputs.push({...param(k+'Goal','目标 '+k.toUpperCase(),'mm',v,Math.floor(Math.min(v,0))-limit,Math.ceil(Math.max(v,0))+limit,.1,true),active:p=>p.drive===2})
  }
  for(const i of ids){
   const j=design.links[i].joint!,k=factor(j)
   const lo=lower(j,h)*k,hi=upper(j,h)*k
   if(hi>lo)inputs.push({...param(name(i),linkName(i),j.type==='slider'?'mm':'°',clamp(0,lo,hi),lo,hi,.001,true),active:p=>p.drive===1})
  }
  inputs.push({...param('authority','额定出力','%',100,0,100,1,true),active:p=>!!p.drive},
   {...param('gain','位置增益','s⁻¹',12,.5,90,.5,true),active:p=>!!p.drive},
   {...param('latency','编码器延迟','ms',2,0,100,.5),active:p=>!!p.drive},
   {...param('encoder','编码器噪声倍率','×',1,0,30,.1),active:p=>!!p.drive})
  if(ids.some(i=>design.links[i].joint?.effort===undefined))
   inputs.push({...param('effort','未标定轴出力','N·m / N',5,0,500,.1),active:p=>!!p.drive})
 }
 inputs.push({...param('fixed','固定根体','',p0,0,1,1),active:p=>!!first.report.release||!!p.envelope},
  param('clearance','最低点间隙','mm',p0?0:Math.max(1,Math.min(150,Math.round(100*h))),0,Math.max(2000,Math.ceil(3000*h)),.1),
  gravity,param('mu','动摩擦系数','',.48,0,2,.01),param('e','恢复系数','',.1,0,1,.01))
 if(custom){
  inputs.push(param('density','缺省密度','kg/m³',design.density??2700,.001,30000,.1),
   {...param('proxy','网格碰撞体','',3,0,3,1),choices:['26 向外包','包围盒','无接触','三角面']},
   param('visualCollision','按外观生成接触','',0,0,1,1))
  if(!first.report.release)inputs.push(param('envelope','按外包盒估算缺失质量','',0,0,1,1))
 }
 if(design.links.length>2)inputs.push(param('self','非相邻自碰撞','',1,0,1,1))
 inputs.push(param('resolution','最少子步数','',design.links.length>1?3:1,1,12,1))
 const shiftBy=(p:Values):V=>[-(box.hi[0]+box.lo[0])*.5,p.clearance*.001-box.lo[1],-(box.hi[2]+box.lo[2])*.5]
 const channels=[
  ...(tool?[channel('gap','目标偏差','mm',3),channel('tipX','测头 X','mm'),channel('tipY','测头 Y','mm'),channel('tipZ','测头 Z','mm')]:[]),
  channel('y','质心高度','m',5),channel('speed','速率','m/s',4),channel('mass','已知质量','kg',5),channel('kinetic','系统动能','J',5),channel('total','机械能','J',5),
  ...(controlled?[channel('servoWork','驱动净功','J',5),channel('effortPct','峰值负荷','%',2),channel('defect','约束误差','mm',5)]:[]),
  channel('contacts','接触事件',''),channel('depth','接触深度','mm',5)]
 for(const i of ids){
  const j=design.links[i].joint!,slider=j.type==='slider'
  channels.push(channel(name(i),linkName(i),slider?'mm':'°'),channel('meas'+i,'编码器 '+i,slider?'mm':'°'),channel('load'+i,'驱动 '+i,slider?'N':'N·m',4))
 }
 return {
  id:'workcell',project:custom?design:undefined,stage:9,name:design.name,category:'工程装配',
  description:custom?[design.format,design.links.length+' 个连杆',first.report.parts+' 个部件'].join('  /  '):'M-475  /  工具点定位与关节负载',
  duration:10,hz:240,rates:[120,240,480,960],inputs,channels,
  camera:p=>{
   const height=box.hi[1]-box.lo[1],drop=.001*p.clearance
   const span=Math.max(h,drop+height),look:V=[0,p.fixed?height*.5+drop:.5*(height+drop),0]
   const z=unit(demo?[.58,.44,1.32]:[.96,.69,1.06])
   let distance=span*(demo?1.71:1.48)
   if(custom){
    const x=unit(cross([0,1,0],z)),y=cross(z,x)
    const w=(box.hi[0]-box.lo[0])/2,l=(box.hi[2]-box.lo[2])/2
    for(const a of [-w,w])for(const b of [-look[1]+(p.fixed?drop:0),height+drop-look[1]])for(const c of [-l,l]){
     const v:V=[a,b,c]
     distance=Math.max(distance,dot(v,z)+Math.max(5.15*Math.abs(dot(y,v)),3.15*Math.abs(dot(x,v))))
    }
   }
   return {span,look,eye:add(look,scale(z,distance))}
  },
  setup(p,dt){
   if(!Number.isSafeInteger(p.resolution))throw Error('最少子步数应为整数')
   const compiled=custom?compile(design,{density:p.density,envelope:!!p.envelope,proxy:proxy[p.proxy],visualCollision:!!p.visualCollision}):first
   const {models,frames:firstFrames,report}=compiled
   if(!p.fixed&&!report.release&&report.dynamic&&p0&&p.envelope)throw Error('仍有连杆缺少质量，不能释放根体')
   const fixed=!!p.fixed||!report.release
   if(p.drive===2&&!fixed)throw Error('工具点定位需要固定根体，请先切换到关节或断电控制。')
   const frozen=!report.dynamic||(fixed&&design.links.every(b=>b.parent<0))
   const shift=shiftBy(p),frames=firstFrames.map(f=>({...f,p:add(f.p,shift)}))
   const world=new World({gravity:[0,-p.g,0],iterations:40,positionIterations:5,coupledImpact:true,sweepPlanes:true,skin:Math.min(.0003,h*.0006),slop:Math.min(1e-5,h*.000015)})
   const surface={friction:p.mu,staticFriction:p.mu*1.15,restitution:p.e}
   const assemblies:Record<string,AssemblyModel>={},visuals:Visual[]=[]
   const bodies=design.links.map((b,i)=>{
    const m=models[i],id='link'+i
    const spec=bodyFromAssembly(m,id,frames[i].p,frames[i].q)
    if(frozen||b.parent===-1&&fixed)spec.mass=0
    assemblies[id]=m
    visuals.push({id,label:b.name,color:m.parts[0]?.color??0xc3cbd1})
    return world.add({...spec,surface})
   })
   world.add({id:'floor',shape:plane(),mass:0,surface})
   visuals.push({id:'floor',label:'实验地面',style:'ground',color:0x30363f})
   const map=new Map<number,Connection>()
   const speeds=design.links.map(b=>b.joint?.speed??(b.joint?.type==='slider'?.25:1.6))
   const encoders=design.links.map((b,i)=>{
    const slider=b.joint?.type==='slider'
    return new Sampled(240,3407+i,{delay:(p.latency??0)*.001,sigma:(slider?1.5e-6:3e-5)*(p.encoder??0),resolution:p.encoder?(slider?.000005:.0001):0})
   })
   if(!frozen)for(const [i,b] of design.links.entries()){
    if(b.parent>=0){
     const j=b.joint,at=frames[i],axis=rotate(at.q,j?.axis??[1,0,0])
     const c=new Connection(bodies[b.parent],bodies[i],{...j,type:j?.type??'fixed',axis,anchor:offset(at,j?.anchor??zero())})
     world.constraints.push(c);map.set(i,c)
    }
    for(let k=0;k<i;k++)if(!p.self||b.parent===k)world.disablePair(bodies[k],bodies[i])
   }
   const zeros=()=>design.links.map(()=>0)
   const q=zeros(),loads=zeros(),old=zeros()
   const primary=tool?bodies[tool.link]:bodies.findLast(b=>b.invMass>0)??bodies.at(-1)!
   const actual=()=>tool?bodies[tool.link].world(sub(tool.point,models[tool.link].props.center)):primary.p
   let servoWork=0,peak=0
   function pulse(){
    let ready=true
    for(const i of ids){
     const value=map.get(i)?.coordinate()??0
     const signal=encoders[i].sample(world.time,[value])
     if(!signal)ready=false
     q[i]=signal?.value[0]??0
    }
    if(!p.drive||!ready||frozen)return
    const aims=p.drive===2&&tool?targetRates(design,q,speeds,tool,truth(p),p.gain,Math.max(.01,h*.65)).rates:null
    for(const i of ids){
     const joint=map.get(i)!,a=design.links[i].joint!
     const goal=(p[name(i)]??lower(a,h)*factor(a))/factor(a)
     const speed=aims?aims[i]:clamp(p.gain*(goal-q[i]),-speeds[i],speeds[i])
     joint.params.motor={speed,limit:(a.effort??p.effort)*p.authority*.01}
    }
   }
   if(controlled&&!frozen){
    world.beforeSubstep=()=>pulse()
    world.afterSubstep=()=>{
     for(const i of ids){
      const c=map.get(i)!,u=c.coordinate(),j=design.links[i].joint!
      const dx=u-old[i],dq=j.type==='hinge'?Math.atan2(Math.sin(dx),Math.cos(dx)):dx
      loads[i]=c.motor?c.motor.lambda/c.h:0
      servoWork+=loads[i]*dq
      old[i]=u
      peak=Math.max(peak,100*Math.abs(loads[i])/Math.max(c.params.motor?.limit??0,1e-30))
     }
    }
   }
   const extra=():Values=>{
    if(!tool)return {}
    const goal=add(truth(p),shift),v=actual()
    return {aimX:goal[0],aimY:goal[1],aimZ:goal[2],tcpX:v[0],tcpY:v[1],tcpZ:v[2],targeting:+(p.drive===2&&fixed&&!frozen)}
   }
   return {world,primary,visuals,assemblies,engineering:{design,compiled,shift,static:frozen},
    substeps:Math.max(p.resolution,Math.round(dt*(controlled?480:240))),
    before:()=>{peak=0},extra,
    read:()=>{
     const values:Values={mass:report.mass,depth:1000*world.stats.maxDepth,servoWork,effortPct:peak,defect:0}
     for(const c of map.values()){
      const [a,b]=c.anchors(),delta=sub(b,a),axis=rotate(c.a.q,c.axisA)
      const error=c.params.type==='slider'?sub(delta,scale(axis,dot(delta,axis))):delta
      values.defect=Math.max(values.defect,1000*norm(error))
     }
     for(const i of ids){
      const k=factor(design.links[i].joint!)
      values[name(i)]=(map.get(i)?.coordinate()??0)*k;values['meas'+i]=q[i]*k;values['load'+i]=loads[i]
     }
     if(tool){
      const pos=sub(actual(),shift)
      values.tipX=pos[0]*1000;values.tipY=pos[1]*1000;values.tipZ=pos[2]*1000;values.gap=norm(sub(pos,truth(p)))*1000
     }
     return values
    }}
  }}
}
