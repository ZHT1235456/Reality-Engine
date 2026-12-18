import {Lab,parameters,type Recipe,type Values} from './lab.ts'
import type {FieldFrame} from './fields.ts'
import {tank} from './tank.ts'
import {twoPhase} from './vof.ts'
import {VolumeSurface} from '../geometry/water-fit.ts'
import {MeniscusSurface} from '../geometry/meniscus-surface.ts'
import {PolyLiquid} from '../geometry/poly-liquid.ts'
import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {captureWater,type WaterSnapshot} from '../geometry/water-section.ts'

export type SectionRequest={recipe:Recipe;display:VolumeDisplay;sample:FieldFrame}
export type SectionResult=
 |{kind:'mesh';data:WaterSnapshot[];peer?:Recipe}
 |{kind:'progress';tick:number;max:number;label:string}
 |{kind:'end';note:string}
 |{kind:'error';message:string}

export function counterpart(source:Recipe):{peer?:Recipe;note:string}{
 if(source.scene==='capwave')return {note:'同一帧的守恒水柱和逐格 PLIC 切面。两者保留各列水量，局部界面与接触线求法不同。'}
 if(source.scene==='wetting')return {note:source.values.walls?'四壁接触角相同。拖动距后壁滑块可以比较角隅与中部的爬升。':'弯月面由准静态平衡求得。前后壁中性时，各纵剖面应一致。'}
 if(source.scene==='gate')return {note:'二维闸门模型沿槽宽挤出，剖面在深度方向相同。'}
 if(source.scene!=='vof'&&source.scene!=='fluid')throw Error('Unsupported tank')
 const def=source.scene==='fluid'?twoPhase:tank,values:Values={}
 const common=['n','g','seed','shake','frequency','rho','nu']
 for(const k of common)values[k]=source.values[k]
 if(values.n<5||values.n>8)return {note:'相同分格对照要求槽宽 5 至 8 格。保留当前网格，仅显示本次计算。'}
 if(values.nu>3000)return {note:'液体黏度超出两相水槽的范围，仅显示当前粒子模型。'}
 if(source.values.method<3&&source.values.sigma>0)return {note:'当前粒子仿真有非零表面张力，暂无法在相同条件下与两相模型比较。'}
 const ok=source.actions.every(a=>!a.impulse&&def.inputs.some(f=>f.live&&f.key===a.id&&common.includes(a.id)))
 if(!ok)return {note:'操作历史包含另一模型不支持的载荷，仅显示当前帧。'}
 const peer:Recipe={version:1,hz:source.hz,tick:source.tick,scene:def.id,values:parameters(def,values),actions:source.actions.map(a=>({...a}))}
 const a=source.scene==='fluid'?source:peer,b=source.scene==='vof'?source:peer
 const note='同一初始水量、分格、液体物性和激励记录。'+particleName(a.values.method)+' 与两相 VOF 分别推进，气相密度 '+b.values.air+' kg/m³。'
 return {peer,note}
}
function particleName(i:number){return ['APIC','FLIP 95%','PIC','DFSPH','WCSPH'][i]}

export function sectionSources(r:SectionRequest):WaterSnapshot[]{
 const {display:s,recipe,sample}=r
 if(s.capillary){
  const net=new MeniscusSurface(s)
  if(sample.waterline){
   net.columns(sample.waterline)
   const raw=new PolyLiquid(s)
   raw.update(sample.scalars.fraction,sample.vectors!.normal)
   return [captureWater(net,'column','VOF'),captureWater(raw,'plic','VOF')]
  }
  net.update(sample.x)
  return [captureWater(net,'meniscus','FEM')]
 }
 if(s.plic){
  const net=new PolyLiquid(s)
  net.update(sample.scalars.fraction,sample.vectors!.normal)
  return [captureWater(net,'plic','VOF')]
 }
 const net=new VolumeSurface(s,undefined,true)
 const model=particleName(recipe.values.method)
 net.update(sample.x)
 const fit=captureWater(net,'fit',model)
 net.fit=false;net.update(sample.x)
 return [fit,captureWater(net,'raw',model)]
}

export function studySection(r:SectionRequest,send:(result:SectionResult)=>void){
 send({kind:'mesh',data:sectionSources(r)})
 const {peer,note}=counterpart(r.recipe)
 if(peer){
  const def=peer.scene==='vof'?twoPhase:tank
  let last=-Infinity
  const other=Lab.restore(def,peer,undefined,frame=>{
   const now=performance.now()
   if(now-last>=90){
    last=now
    send({kind:'progress',tick:frame,max:peer.tick,label:peer.scene==='vof'?'气液两相':'APIC'})
   }
  })
  const data=sectionSources({recipe:other.recipe(),display:other.rig.grid!.liquid!,sample:other.frame().field!})
  send({kind:'mesh',data,peer})
 }
 send({kind:'end',note})
}
