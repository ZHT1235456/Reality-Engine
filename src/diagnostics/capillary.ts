import data from '../../data/capillary.json' with {type:'json'}
import {Meniscus,capillaryWater,plateMean,type WetLoad} from '../fluid/meniscus.ts'

export const capillaryData=data
type Difference={error_mm:number;rise_mm:number}
export function plateMetrics(rows:Difference[]){
 const n=rows.length
 const diff=rows.map(r=>r.error_mm)
 const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/n
 return {n,bias_mm:mean(diff),mae_mm:mean(diff.map(Math.abs)),rmse_mm:Math.sqrt(mean(diff.map(x=>x*x))),
  peak_mm:Math.max(...diff.map(Math.abs)),mape_percent:100*mean(rows.map(r=>Math.abs(r.error_mm/r.rise_mm)))}
}

/** Separate, reservoir-connected reference. Never infer contact angles or
 * calibration parameters from meniscus heights. The FE result is compared
 * with the integrated force balance and with the five published markers. */
export function comparePlates(left=data.advancing_deg[0],right=data.advancing_deg[1],nx=64){
 const fluid=capillaryWater(data.temperature_C)
 const p:WetLoad={...fluid,angles:[left,right,90,90],bath:true}
 const rows=data.points.map(pt=>{
  const L=pt.gap_mm*.001,D=.15*L
  const m=new Meniscus({L,D,nx,nz:1})
  const s=m.solve(p)
  const mean_mm=s.mean*1e3
  const exact_mm=plateMean(p,L,D)*1e3
  return {...pt,mean_mm,exact_mm,numerical_um:(mean_mm-exact_mm)*1e3,
   min_mm:Math.min(...m.y)*1e3,max_mm:Math.max(...m.y)*1e3,
   error_mm:mean_mm-pt.rise_mm,force:s.force,iterations:s.iterations}
 })
 return {fluid,left,right,nx,rows,all:plateMetrics(rows),within:plateMetrics(rows.filter(r=>r.gap_mm<=.5))}
}
