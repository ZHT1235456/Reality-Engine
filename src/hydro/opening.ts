import {clamp} from '../math/linear.ts'

/** Sharp-edged opening correlation, van 't Veer et al. (2023), Eq. (13).
 * R is Re calculated with the ideal mean velocity, Re = Cd R. Solve the
 * two rational branches explicitly, and the high-Re branches by iteration. */
export function discharge(R:number){
 if(R<=19.82)return 0
 if(R<=154.82)return (1-19.82/R)/1.35
 if(R<=755)return (1-5/R)/1.5
 let c=.63
 for(let i=0;i<7;i++){
  const re=c*R
  c=R<1e4/.635?.59+.2/Math.pow(re,1/6):.59+4.5/Math.sqrt(re)
 }
 return c
}
export type Opening={
 outside:number;inside:number;area:number;height:number;g:number;cd:number;nu?:number
}
export type Flow={rate:number;jet:number;pressure:number;wet:number;cd:number;re:number;flowY:number;pressureY:number}
function none():Flow{return {rate:0,jet:0,pressure:0,wet:0,cd:0,re:0,flowY:0,pressureY:0}}
/** Depth-integrated Torricelli flow. Head and projected slot height are
 * measured from the opening center. Negative heads represent partly wetted
 * or dry ports. The pressure integral has dimensions m³ before multiplying
 * by ρg. A constant head difference applies where both sides are flooded. */
export function slot(a:Opening):Flow{
 const {outside:A,inside:B,area,g}=a,h=Math.abs(a.height),lo=Math.min(A,B),hi=Math.max(A,B),s=Math.sign(A-B)
 if(!(area>=0&&g>0&&a.cd>0&&Number.isFinite(area+h+g)))throw Error('Invalid port dimensions')
 if(!area||hi<=-.5*h||!s)return none()
 let wet=area,root=0,head=0,flowY=0,pressureY=0
 if(h<1e-9||lo>=.5*h){
  head=Math.max(0,hi)-Math.max(0,lo)
  root=Math.sqrt(head)
 }else{
  const y=-.5*h,end=clamp(lo,y,-y),l=end-y
  const w=clamp(hi,y,-y)-end
  const full=l>0?hi-lo:0
  const u=Math.max(0,hi-end),v=Math.max(0,u-w)
  const b=Math.sqrt(u),c=Math.sqrt(v)
  // Rationalized differences of half powers, stable for deep narrow slots.
  const d=b+c>0?w/(b+c):0
  const r=(2/3)*d*(u+b*c+v),f=.5*w*(u+v)
  const z=(2/5)*d*(u*u+b*c*(u+v)+u*v+v*v)
  root=(l*Math.sqrt(full)+r)/h;head=(l*full+f)/h
  wet=(l+w)*area/h
  const center=.5*(end+y)
  if(root>0)flowY=(l*center*Math.sqrt(full)+hi*r-z)/(root*h)
  if(head>0)pressureY=(l*center*full+f*end+w*w*(u+2*v)/6)/(head*h)
 }
 if(root<=0||wet<=0)return none()
 const v=Math.sqrt(2*g)
 const R=a.nu?v*root*area/(a.nu*Math.sqrt(wet)):0
 const cd=a.nu?discharge(R):a.cd
 return {rate:s*cd*area*v*root,jet:s*v*head/root,pressure:s*head*area,wet,cd,re:R*cd,flowY,pressureY}
}
/** Signed volume implicit in the receiving surface height. A monotone
 * bracket keeps the exchange between zero and the explicit estimate. */
export function slotStep(a:Opening,h:number,surface:number){
 let flow=slot(a)
 const raw=h*flow.rate
 if(surface<=1e-10||!raw)return {...flow,volume:raw}
 let lo=Math.min(0,raw),hi=Math.max(0,raw),x=raw
 const end={...a}
 for(let i=0;i<32;i++){
  end.inside=a.inside+x/surface
  flow=slot(end)
  const residual=x-h*flow.rate
  if(Math.abs(residual)<1e-14)break
  if(residual>0)hi=x
  else lo=x
  x=.5*(lo+hi)
 }
 return {...flow,volume:x}
}
