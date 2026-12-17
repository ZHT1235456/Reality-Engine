import {Assembly,block,plate,tube,wire,filletRect,type Component,type Stock,type Finish} from '../geometry/assembly.ts'
import {armGroups,buildQuad,quadColors as C} from './quad.ts'
import {type V,X,Y,Z,add,rotate,expQ,mul,fromTo,identity,zero} from '../math/linear.ts'
import {pipeSection} from '../fem/beam.ts'
import {ElasticRotor,type Attachment} from '../fem/rotor.ts'
import {property} from '../materials/database.ts'

export const hubArm=1,footprint=armGroups(hubArm),[armLabel,mountLabel,rotorLabel,bladeLabel]=footprint
export const tubeName=armLabel+' · 碳纤管',sensorName=mountLabel+' · 振动传感器'
const stand='测量基座',support='固支夹具',axisX=fromTo(Y,X),axisZ=fromTo(Y,Z)
const fixed=.077
/** Same manufactured end fittings as Q-470. Span is from the outboard
 * clamp face, and can be deliberately extended on this test fixture. */
export function buildSpin(L:number,U:number,E:number,damping:number,modes=3,n=14){
 if(!(L>=.12&&L<=.4&&U>=0&&U<=1e-4&&E>0))throw Error('Invalid arm rig')
 const a=new Assembly(),R=fixed+L,q=expQ(Y,-3*Math.PI/4),base:V=[-.5*L-fixed,.183,0]
 const root=add(base,[fixed,0,0]),tip=add(base,[R,0,0]),origin=add(tip,[0,.047,0])
 const assembly=buildQuad(R)
 for(const group of footprint)a.group(group)
 for(const c of assembly.model.parts)if(footprint.includes(c.group)){
  a.add({...c,p:add(base,rotate(q,c.p)),q:mul(q,c.q),collision:false})
 }
 const radius=.078,bead=U/radius
 if(bead>0)a.add({group:bladeLabel,name:bladeLabel+' · 偏心试重',p:add(origin,[radius,.00145,0]),mass:bead,material:'trim',stock:block(.008,.001,.006,.0004),color:0xf3b444,finish:'brushed',role:'load'})
 a.add({group:mountLabel,name:sensorName,p:add(tip,[-.005,.004,.015]),mass:.0024,material:'sensor',stock:block(.012,.007,.009,.0014),color:0x255361,finish:'metal',role:'sensor'})
 a.add({group:mountLabel,name:mountLabel+' · 灵敏轴',p:add(tip,[-.005,.004,.0196]),mass:0,material:'ink',stock:block(.006,.001,.0002),color:C.trim,finish:'led',role:'sensor'})
 const mobile=a.build(c=>c.group!==armLabel)
 const deflecting=a.parts.filter(c=>c.group===armLabel&&c.name!==tubeName&&c.props.center[0]>root[0])
 const xOf=(c:Component)=>Math.min(L,c.props.center[0]-root[0])
 const attached:Attachment[]=deflecting.map(c=>({x:xOf(c),mass:c.props.mass,pitchInertia:c.props.inertia[4]}))
 // Represent the complete end assembly by a translating tip mass.
 // Include stator rotational inertia, while the bell and propeller spin independently.
 const stator=a.build(c=>c.group===mountLabel)
 const I=stator.parts.reduce((r,p)=>r+p.props.inertia[4]+p.props.mass*((p.props.center[0]-tip[0])**2+p.props.center[2]**2),0)
 attached.push({x:L,mass:mobile.props.mass,pitchInertia:I})
 const J=assembly.rotors[hubArm].inertia+bead*(radius**2+(.008**2+.006**2)/12)
 const solver=new ElasticRotor({length:L,section:pipeSection(.0085,.007,E,property('cfrp','rho')),elements:n,modes,loads:attached,
  damping,gravity:9.81,inertia:J,eccentricity:U})
 a.group(stand);a.group(support,root)
 const put=(name:string,stock:Stock,p:V,color:number,material='al6061',finish:Finish='brushed',axis=identity(),group=support,mass?:number)=>
  a.add({name:group+' · '+name,group,p,q:axis,color,material,finish,stock,mass,role:'load'})
 const b=[root[0]-.03,.009,0] as V
 const holes=[-.076,.076].flatMap(x=>[-.052,.052].map(z=>({x,z,r:.006})))
 put('基板',plate(filletRect(.18,.132,.014),.012,holes,.0013),b,C.gun,'al6061','brushed',identity(),stand)
 for(const {x,z} of holes){
  const s=' '+Math.sign(x)+'/'+Math.sign(z)
  put('脚垫'+s,tube(.010,.003),add(b,[x,-.0075,z]),C.rubber,'rubber','rubber',identity(),stand)
  put('沉头螺丝'+s,tube(.0057,.006,.0026,6),add(b,[x,.004,z]),C.silver,'ss304','brushed',identity(),stand)
 }
 put('传感底托',block(.077,.015,.078,.0018),[-.03,-.1605,0],C.silver)
 put('六分力座',tube(.031,.017,.012),[-.03,-.1445,0],0x486171)
 put('力座隔环',tube(.0312,.002,.012),[-.03,-.145,0],C.trim,'pom','paint')
 put('立柱',tube(.023,.118,.017),[-.03,-.077,0],C.gun)
 put('加强衬套',tube(.027,.023,.023),[-.03,-.123,0],C.silver)
 for(let i=0;i<4;i++){
  const t=i*Math.PI/2,r=rotate(expQ(Y,t),[.023,0,0])
  put('柱身棱 '+i,block(.003,.083,.004,.0005),add([-.03,-.064,0],r),C.silver,'al6061','metal',expQ(Y,t))
 }
 put('支承',block(.062,.007,.048,.0015),[-.031,-.0175,0],C.silver)
 put('夹具孔座',plate(filletRect(.041,.05,.006),.034,[{x:0,z:0,r:.0104}],.00065),[-.017,0,0],C.gun,'al6061','brushed',axisX)
 put('弹性芯套',tube(.0104,.014,.0085),[-.024,0,0],0x4c5965,'al6061','brushed',axisX)
 put('锁紧盖',block(.032,.004,.045,.001),[-.017,.022,0],C.silver)
 for(const s of [-1,1]){
  put('上部垫片 '+s,tube(.005,.001,.0026),[-.017,.0245,s*.015],C.silver,'ss304')
  put('夹紧螺钉 '+s,tube(.004,.004,.0018,6),[-.017,.027,s*.015],C.black,'ss304')
  put('引线套管 '+s,tube(.004,.007,.0018),[-.026,-.005,s*.026],C.black,'pom','matte',axisZ)
  put('采集接口 '+s,block(.028,.012,.019,.002),[-.088,-.162,.04*s],C.black,'pom','matte')
  put('接口外圈 '+s,tube(.0058,.005,.002),[-.087,-.155,.04*s],C.silver,'ss304')
  put('应力释放套 '+s,tube(.0038,.006,.00145),[-.087,-.151,.04*s],C.rubber,'rubber','rubber')
  put('接口标记 '+s,block(.002,.0005,.016),[-.098,-.1559,.04*s],C.trim,'ink','paint',identity(),support,0)
  const points:V[]=[[-.026,-.005,.029*s],[-.028,-.018,.035*s],[-.036,-.099,.035*s],[-.053,-.116,.04*s],[-.082,-.13,.04*s],[-.087,-.145,.04*s],[-.087,-.155,.04*s]]
  put('采集线 '+s,wire(points,.00165),zero(),s===1?0x38426a:C.black,'wire','rubber',identity(),support,.006)
 }
 return {a,model:a.build(),solver,root,tip,origin,deflecting:deflecting.map(c=>({name:c.name,x:xOf(c)})),mass:mobile.props.mass}
}
