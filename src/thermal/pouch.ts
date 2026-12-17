import {HeatGrid} from './heat.ts'
import {clamp} from '../math/linear.ts'

export type PouchModel={
 nx:number;ny:number;maxStep:number;scaleAh:number
 knots:number[];potential:number[];inverseCapacity:number;lag:number
 diffusivity:number[];logits:number[];leakage:number;sourceGradient:number[]
}
export type ElectricalHistory={
 current:number[];voltage:number[];time:number[];initial:number
 width:number;height:number
}
export function potential(x:number,knots:number[],Y:number[]){
 if(x<=knots[0])return Y[0]
 for(let i=1;i<knots.length;i++)if(x<=knots[i])return Y[i-1]+(Y[i]-Y[i-1])*(x-knots[i-1])/(knots[i]-knots[i-1])
 return Y[Y.length-1]
}

/** Depth-integrated heat equation on the instrumented field of view.
 * z is a dummy axis of unit extent. The integrated heat capacity is fitted.
 * Input is limited to I, V, time, dimensions and a scalar initial temperature. */
export class PouchSurface{
 grid:HeatGrid;surface:Float64Array;P:Float64Array
 law:PouchModel;history:ElectricalHistory;divisor:number
 index=0;soc:number
 constructor(law:PouchModel,run:ElectricalHistory,spatial=1,divisor=1){
  const {current,voltage,time,width,height,initial}=run
  if(time.length<2||current.length!==time.length||voltage.length!==time.length||time[0]!==0||
    time.some((t,i)=>!Number.isFinite(t+current[i]+voltage[i])||i>0&&t<=time[i-1])||!(divisor>=1&&Number.isFinite(divisor)))throw Error('Invalid cell profile')
  this.law=law;this.history=run;this.divisor=divisor
  this.soc=current[0]>0?1:0
  const cv=1/(law.inverseCapacity*width*height),[x,y]=law.diffusivity
  this.grid=new HeatGrid([width,height,1],[law.nx*spatial,law.ny*spatial,1],{volumetric:cv,k:[cv*x,cv*y,cv],temperature:initial})
  const w=law.logits.map(Math.exp),s=w.reduce((a,b)=>a+b)
  const loss=w.map((v,i)=>cv*law.leakage*v/s*[width,width,height,height,1][i])
  this.grid.boundary(f=>({ambient:initial,h:f.axis===2?loss[4]/(2-loss[4]/(2*cv)):loss[2*f.axis+(f.sign===1?1:0)]}))
  this.surface=this.grid.t.slice()
  this.P=new Float64Array(this.grid.n)
 }
 private step(dt:number,I:number,V:number){
  const {law,grid,surface,P}=this
  const dz=-I*dt/(3600*law.scaleAh),z=clamp(this.soc+.5*dz,0,1)
  const EH=potential(z,law.knots,law.potential)
  const load=I*(EH-V)/grid.n
  const [ax,bx,ay,by]=law.sourceGradient
  const g1=2*(ax+bx*(2*z-1))/grid.size[0],g2=2*(ay+by*(2*z-1))/grid.size[1]
  for(let i=0;i<P.length;i++)P[i]=load*(1+g1*grid.xyz[3*i]+g2*grid.xyz[3*i+1])
  grid.advance(dt,P)
  this.soc+=dz
  const alpha=dt/(law.lag+dt)
  for(let i=0;i<P.length;i++)surface[i]+=alpha*(grid.t[i]-surface[i])
 }
 next(){
  const {time,voltage,current}=this.history,i=this.index
  if(i+1>=time.length)throw Error('End of cell record')
  const duration=time[i+1]-time[i]
  const n=Math.ceil(duration*this.divisor/this.law.maxStep)
  for(let j=0;j<n;j++){
   const f=(j+.5)/n
   this.step(duration/n,current[i]+(current[i+1]-current[i])*f,voltage[i]+(voltage[i+1]-voltage[i])*f)
  }
  this.index++
  return this.surface
 }
 at(x:number,y:number){
  const {grid,surface:t}=this,[nx,ny]=grid.dims
  const u=clamp((x/grid.size[0]+.5)*nx-.5,0,nx-1),v=clamp((y/grid.size[1]+.5)*ny-.5,0,ny-1)
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=Math.min(nx-1,i+1),l=Math.min(ny-1,j+1)
  return (1-b)*((1-a)*t[j*nx+i]+a*t[j*nx+k])+b*((1-a)*t[l*nx+i]+a*t[l*nx+k])
 }
}
