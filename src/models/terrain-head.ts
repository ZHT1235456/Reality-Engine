import {type V,expQ,rotate,add,sub,Z,identity} from '../math/linear.ts'
import {type Assembly,block,axisZ,tube,filletRect,plate} from '../geometry/assembly.ts'
import {fittings} from './hardware.ts'
import {lensPair} from './servo.ts'

export const stereoFov=(human:boolean)=>(human?99:105)*Math.PI/180

/** Physical window centers in the machined link frame. When registered
 * to a rigid segment the origin is shifted to that segment's COM. */
export function eyeMount(human:boolean,scout:boolean,trim=0){
 if(!Number.isFinite(trim)||Math.abs(trim)>12)throw RangeError('双目安装微调超出设计范围')
 const w=human?.119:.123,s=w/.125
 const bar:V=scout?(human?[.112,.064,0]:[.24,.013,0]):(human?[.093,.077,0]:[.218,.008,0])
 const pitch=(scout?(human?56:42):0)+trim
 const tilt=expQ(Z,-pitch*Math.PI/180),baseline=.62*w
 const lens=add(bar,rotate(tilt,[.026*s,0,-baseline*.5]))
 return {w,bar,tilt,baseline,lens,pitch}
}
export function terrainHead(human:boolean,trim=0){
 const slot:V=human?[.105,.147,0]:[.234,.095,0]
 return {...eyeMount(human,true,trim),slot}
}
export function installStereo(a:Assembly,group:string,human:boolean,trim:number){
 const {bar,w,tilt}=eyeMount(human,false,trim)
 a.group(group,bar,tilt)
 lensPair(a,group,0,0,w)
}
export function terrainInstruments(human:boolean,center:V,trim=0){
 const {lens,tilt,slot,baseline}=terrainHead(human,trim)
 return {camera:{p:sub(lens,center),q:tilt},laser:{p:sub(slot,center),q:identity()},baseline}
}
export function addTerrainHead(a:Assembly,human:boolean,trim=0){
 const {part,strut,bolt,cable,c}=fittings(a)
 const {bar,w,tilt,slot}=terrainHead(human,trim),group='地形测距',laser='扇扫测距'
 a.group(group,bar,tilt).group(laser)
 lensPair(a,group,0,0,w)
 for(const side of [-1,1]){
  const y=side*(w*.51)
  const rear:V=human?[.027,.084,y]:[.194,.024,y]
  const end:V=[bar[0],bar[1],y]
  strut(laser,'镜座支架 '+side,rear,end,.007,.003,c.gun)
  part(laser,'调平枢轴 '+side,tube(.012,.009,0,24),end,c.silver,'al6061','brushed',undefined,axisZ)
  bolt(laser,'枢轴盖 '+side,add(end,[0,0,side*.005]),.004,axisZ)
  // Registration mark is ink on the rotating part. The support and
  // laser frame remain fixed when the optics bench is adjusted.
  part(group,'俯角指示 '+side,block(.007,.0017,.00055),[.008,0,side*(w*.51+.00467)],0xe84e22,'pom','paint',0,identity(),'sensor')
  part(laser,'水平基准 '+side,block(.002,.003,.0012),add(end,[-.012,0,side*.0044]),c.silver,'al6061','metal',0,identity(),'sensor')
  const z=side*.029
  strut(laser,'扫描桥 '+side,human?[.034,.126,z]:[.182,.067,z],[slot[0]-.031,slot[1]+.004,z],.006,.003,c.gun)
 }
 const p=add(slot,[-.026,.002,0])
 part(laser,'发射器',block(.042,.028,.079,.009),p,c.gun,'al6061','metal',.044,identity(),'sensor')
 part(laser,'光窗',block(.008,.022,.073,.003),add(slot,[-.004,0,0]),c.lens,'glass','glass',.009,identity(),'sensor')
 part(laser,'檐罩',plate(filletRect(.05,.083,.011),.0025),add(slot,[-.023,.017,0]),c.graphite,'pom','matte',.006,identity(),'cover')
 part(laser,'同步指示',block(.003,.002,.017),add(slot,[-.003,.013,0]),0xa2f4ff,'glass','led',.0006,identity(),'sensor')
 cable(laser,'曝光同步线',[add(p,[-.013,0,-.03]),add(p,[-.026,-.017,-.04]),add(bar,[-.026,.012,-.04])],.0017,c.graphite,.003)
}
