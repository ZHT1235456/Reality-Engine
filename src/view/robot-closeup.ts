import {add,rotate,sub,type V} from '../math/linear.ts'
import type {Lab,Frame} from '../experiments/lab.ts'

type Detail={title:string;label:string;target:V;offset:V}
export type TrackingDetail=Detail & {link:string;local:V}
const biped:Detail[]=[
 {title:'头部与双目',label:'头俯仰',target:[.026,.08,0],offset:[.518,-.118,.306]},
 {title:'肩架与供电舱',label:'腰俯仰',target:[0,.215,0],offset:[-.68,.265,.681]},
 {title:'腕部与指节',label:'右腕回旋',target:[0,-.052,0],offset:[.129,.045,.306]},
 {title:'膝部传动',label:'右膝关节',target:[0,-.009,0],offset:[.263,.081,.401]},
 {title:'踝架与足底',label:'右踝侧倾',target:[0,-.029,0],offset:[.27,.132,.374]}
]
const dog:Detail[]=[
 {title:'双目与前护架',label:'躯干',target:[.192,.024,0],offset:[.452,-.073,.296]},
 {title:'电池检修舱',label:'躯干',target:[-.031,.026,0],offset:[-.39,.397,.556]},
 {title:'右前髋传动',label:'右前髋屈伸',target:[0,-.026,0],offset:[.18,.102,.322]},
 {title:'右前膝叉',label:'右前膝关节',target:[0,-.012,0],offset:[.066,.067,.294]},
 {title:'右前足端',label:'右前膝关节',target:[0,-.194,0],offset:[.084,.073,.204]}
]
export function inspectionPoints(lab:Lab):TrackingDetail[]{
 const id=lab.def.platform??lab.def.id
 const items=['humanoid','stair'].includes(id)?biped:['quadruped','trail'].includes(id)?dog:[]
 return items.flatMap(d=>{
  const link=lab.rig.visuals.find(v=>v.label===d.label)?.id
  const props=link&&lab.rig.assemblies?.[link]?.props
  if(!link||!props)return []
  const offset:V=lab.def.id==='relayRun'&&d.label==='右腕回旋'?[.37,.084,-.142]:d.offset
  return [{...d,offset,link,local:sub(d.target,props.center)}]
 })
}
/** The solver exports the COM pose. Subtracting each link's own COM
 * converts a drawing coordinate into a COM-relative camera target. */
export function detailTarget(f:Frame,d:TrackingDetail){
 const b=f.bodies[d.link]
 return add(b.p,rotate(b.q,d.local))
}
