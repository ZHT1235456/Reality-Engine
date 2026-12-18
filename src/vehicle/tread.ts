import {type V} from '../math/linear.ts'

/** Shared R-620 mould. The azimuth of a sample is measured from +Y
 * towards +X before the ring's positive Z rotation. Dimensions in m. */
export const treadRadius=.134,teeth=28,stagger=.39
export const shoulder:[number,number][]=[[.071,-.032],[.073,-.0368],[.082,-.04],[.088,-.0414],[.106,-.0414],
 [.113,-.0405],[.1175,-.038],[.123,-.033],[.1263,-.026],[.127,-.019]]
export const treadStations=[
 [.0007,-.003,.017,.126,.134],[.009,.001,.019,.126,.134],
 [.015,.004,.017,.125,.134],[.021,.003,.017,.125,.1338],
 [.032,.008,.021,.121,.131],[.037,.01,.019,.118,.1268],
 [.040,.012,.014,.113,.119],[.041,.014,.008,.11,.115]
]
const pitch=2*Math.PI/teeth
function bodyRadius(z:number){
 for(let i=4;i<shoulder.length-1;i++){
  const [a,u]=shoulder[i],[b,v]=shoulder[i+1]
  if(z>=-v)return a+(b-a)*(z+u)/(u-v)
 }
 return .127
}
/** Angular sections of the mould, piecewise linear in arc length and
 * axial position. Sidewall beyond the tread is handled by the fallback
 * toroidal law at high camber. */
export function rollingRadius(angle:number,lateral:number){
 const z=Math.abs(lateral)
 if(z>.0414)return 0
 const r=bodyRadius(z)
 const a=angle+(lateral>0?stagger*pitch:0)
 const s=treadRadius*(a-pitch*Math.round(a/pitch))
 if(z<treadStations[0][0]||z>treadStations.at(-1)![0])return r
 for(let i=1;i<treadStations.length;i++){
  const u=treadStations[i-1],v=treadStations[i]
  if(z>v[0])continue
  const t=(z-u[0])/(v[0]-u[0]),mix=(j:number)=>u[j]+t*(v[j]-u[j])
  const l=Math.abs(s-mix(1))/mix(2),bottom=mix(3),top=mix(4)
  if(l<=.36)return Math.max(r,top)
  if(l<=.425)return Math.max(r,top-.0011*(l-.36)/.065)
  if(l<=.5)return Math.max(r,bottom+(top-.0011-bottom)*(.5-l)/.075)
  return r
 }
 return r
}

export const referenceFlat=.00355
/** Material, not ground, quadrature. Constant area per elastic element.
 * Only the phase average of the static response at referenceFlat is set
 * to the specified pneumatic stiffness. This is an engineering prior. */
export function treadSamples(perTooth=12,halfRows=8){
 if(!Number.isInteger(perTooth)||!Number.isInteger(halfRows)||perTooth<4||halfRows<2)throw Error('花纹积分密度不足')
 const nx=teeth*perTooth,nz=2*halfRows,dq=2*Math.PI/nx,dz=.0828/nz
 const p:V[]=[],area=treadRadius*dq*dz
 let average=0,min=Infinity,max=-Infinity
 const phases=24
 for(let j=0;j<nx;j++){
  const a=(j+.5)*dq
  for(let k=0;k<nz;k++){
   const z=dz*(k+.5-halfRows),r=rollingRadius(a,z)
   p.push([r*Math.sin(a),r*Math.cos(a),z])
  }
 }
 for(let m=0;m<phases;m++){
  const angle=pitch*m/phases,cs=Math.cos(angle),sn=Math.sin(angle)
  let d=0
  for(const [x,y] of p)d+=Math.max(0,referenceFlat-treadRadius-x*sn-y*cs)
  min=Math.min(min,d);max=Math.max(max,d);average+=d/phases
 }
 return {p,area,nx,nz,dq,coefficient:referenceFlat/average,min:min/average,max:max/average}
}
export type Tread=ReturnType<typeof treadSamples>
export const treadQuadrature=(level:number)=>level===2?treadSamples(24,16):treadSamples()
