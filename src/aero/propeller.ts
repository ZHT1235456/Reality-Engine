import {staticFit,advanceFit,diameter,stations,rpmLimit} from './apc.ts'
import {clamp,scale,norm,dot,unit,cross,add,plus,type V} from '../math/linear.ts'
export const radToRPM=60/(2*Math.PI)
const rad=diameter/2,area=Math.PI*rad*rad
export function lookup(rows:number[][],x:number,j:number){
 let i=1
 while(i<rows.length-1&&rows[i][0]<x)i++
 const a=rows[i-1],b=rows[i],t=clamp((x-a[0])/(b[0]-a[0]),0,1)
 return (1-t)*a[j]+t*b[j]
}
const curves=[[0,lookup(staticFit,6020,1),lookup(staticFit,6020,2)],...advanceFit]
/** Fixed pitch. The axial advance ratio correction is normalized by the fitted static coefficients. */
export function propeller(omega:number,rho:number,axial=0,height=Infinity,tipFraction=1){
 const n=Math.max(0,omega/(2*Math.PI)),rpm=n*60
 const J=clamp(axial/(Math.max(5,n)*diameter),-.18,.65)
 const adjust=(j:number)=>J>=0?lookup(curves,J,j)/curves[0][j]:1+J*(curves[1][j]/curves[0][j]-1)/curves[1][0]
 const ct=lookup(staticFit,rpm,1)*adjust(1),cp=lookup(staticFit,rpm,2)*adjust(2)
 const D=diameter*clamp(tipFraction,0,1)
 const ge=1/(1-(D/(8*Math.max(height,rad*.7)))**2)
 const thrust=ct*rho*n*n*D**4*ge,torque=cp*rho*n*n*D**5/(2*Math.PI)
 const induced=D>0?Math.sqrt(Math.max(0,thrust)/(2*rho*area*(D/diameter)**2)):0
 return {thrust,torque,power:torque*omega,ct,cp,rpm,J,induced,ge,extrapolated:rpm<staticFit[0][0]-1e-7||rpm>staticFit.at(-1)![0]+1e-7||axial<0||J>=.65}
}
export function rpmForThrust(force:number,rho:number,height=Infinity){
 if(force<=0)return 0
 let lo=0,hi=rpmLimit
 for(let j=0;j<21;j++){
  const rpm=(lo+hi)/2
  if(propeller(rpm/radToRPM,rho,0,height).thrust<force)lo=rpm
  else hi=rpm
 }
 return (lo+hi)/2
}
export interface SectionPolar{liftSlope:number;zeroLift:number;cd0:number;dragFactor:number;clMax:number}
export const nominalPolar:SectionPolar={liftSlope:5.7,zeroLift:-.036,cd0:.022,dragFactor:.025,clMax:1.25}
/** Independent steady axial blade-element / annular momentum solution, approximate polars. */
export function bemt(omega:number,rho:number,axial=0,polar=nominalPolar,B=2){
 let thrust=0,torque=0,residual=0
 const sections=[]
 for(let i=1;i<stations.length;i++){
  const a=stations[i-1],b=stations[i],r=(a[0]+b[0])/2,c=(a[1]+b[1])/2,beta=(a[2]+b[2])/2,dr=b[0]-a[0]
  function blade(vi:number){
   const vt=omega*r,va=axial+vi,phi=Math.atan2(va,vt),s=Math.sin(phi),co=Math.cos(phi)
   const cl=clamp(polar.liftSlope*(beta-phi-polar.zeroLift),-polar.clMax,polar.clMax)
   const cd=polar.cd0+polar.dragFactor*cl**2
   const load=.5*rho*(vt*vt+va*va)*c*dr*B
   const dT=load*(cl*co-cd*s),dQ=load*(cl*s+cd*co)*r
   const loss=2/Math.PI*Math.acos(Math.exp(-B*(rad-r)/(2*r*Math.max(.001,Math.abs(s)))))
   return {r,vi,dT,dQ,phi,res:dT-4*Math.PI*r*rho*va*vi*dr*loss}
  }
  let lo=0,hi=omega*rad
  for(let it=0;it<36;it++){
   const mid=(lo+hi)/2
   if(blade(mid).res>0)lo=mid;else hi=mid
  }
  const st=blade((lo+hi)/2)
  sections.push(st);residual+=Math.abs(st.res);thrust+=st.dT;torque+=st.dQ
 }
 return {thrust,torque,power:torque*omega,sections,residual}
}
export function drag(relative:V,rho:number,cda:number){return scale(relative,-.5*rho*cda*norm(relative))}
export function wing(v:V,spanAxis:V,chordAxis:V,rho:number,area:number,aspect:number,efficiency=.8,cd0=.024){
 const span=unit(spanAxis),vel=plus(v,span,-dot(span,v)),liftDir=unit(cross(span,vel)),speed=norm(vel)
 const alpha=Math.atan2(-dot(vel,cross(span,chordAxis)),dot(vel,chordAxis))
 const cl=clamp(2*Math.PI*alpha/(1+2/aspect),-1.35,1.35),cd=cd0+cl*cl/(Math.PI*aspect*efficiency)
 const lift=.5*rho*speed*speed*area*cl
 return {lift,alpha,cl,cd,force:add(scale(liftDir,lift),drag(vel,rho,area*cd))}
}
/** Actuator disk far-wake estimate. Not a CFD field. */
export function wake(offset:V,axis:V,vi:number){
 const downstream=-dot(offset,axis)
 if(downstream<0)return [0,0,0] as V
 const rr=norm(plus(offset,axis,downstream)),width=rad/Math.sqrt(2)+.08*downstream
 const v=vi*(1+downstream/Math.hypot(downstream,rad))*(rad/Math.SQRT2/width)**2
 return scale(axis,-v*Math.exp(-((rr/width)**4)))
}

/** Identify two effective section parameters from each *training* CT, CP pair.
 * These absorb omitted twist, swirl, polar and radial effects. They are not airfoil measurements.
 * Cache only on explicit request so flight via the coefficient model is independent of BEMT. */
let polarTable:number[][]|undefined
export function trainPolar(){
 if(polarTable)return polarTable
 polarTable=staticFit.map(([rpm,ct,cp])=>{
  const n=rpm/60,w=n*2*Math.PI,rho=1.225
  const T=ct*rho*n*n*diameter**4,P=cp*rho*n**3*diameter**5
  const polar={...nominalPolar},d=1e-5
  for(let i=0;i<12;i++){
   const f=bemt(w,rho,0,polar),r=T-f.thrust,s=P-f.power
   if(Math.abs(r/T)+Math.abs(s/P)<1e-8)return [rpm,polar.zeroLift,polar.cd0]
   const a=bemt(w,rho,0,{...polar,zeroLift:polar.zeroLift+d})
   const b=bemt(w,rho,0,{...polar,cd0:polar.cd0+d})
   const A=(a.thrust-f.thrust)/d,B=(b.thrust-f.thrust)/d,C=(a.power-f.power)/d,D=(b.power-f.power)/d
   const det=A*D-B*C
   if(Math.abs(det)<1e-10)throw Error('Degenerate effective polar')
   polar.zeroLift=clamp(polar.zeroLift+(D*r-B*s)/det,-.25,.02)
   polar.cd0=clamp(polar.cd0+(A*s-C*r)/det,.001,.12)
  }
  throw Error('Effective polar did not converge at '+rpm+' rpm')
 })
 return polarTable
}
export function effectivePolar(rpm:number):SectionPolar{
 const fit=trainPolar()
 return {...nominalPolar,zeroLift:lookup(fit,rpm,1),cd0:lookup(fit,rpm,2)}
}
