import {clamp,dot,plus,scale,unit,type V} from '../math/linear.ts'
import {pureAbsorption,refractiveIndex} from '../materials/water.ts'
import type {VolumeDisplay} from '../geometry/liquid-surface.ts'

// At a coincident boundary the wet interface replaces the dry glass face.
// Larger tags win ties. Values shared with WGSL via the shader header.
export const surface={solid:0,glass:1,free:2,wet:3,bed:4} as const
export type Surface=typeof surface[keyof typeof surface]
export const medium={air:0,water:1,glass:2} as const
export type Medium=typeof medium[keyof typeof medium]
export type Optics={index:V;absorption:V;wavelength:number}

// SCHOTT BOROFLOAT 33, 589.3 nm. Nominal optical plate assumption.
// Set surrounding air to 1 here, consistently with the external-ray model.
export const plateIndex=1.47133
export function indices(volume?:VolumeDisplay,tint=false):Optics{
 const wavelength=589.3
 const temperature=volume?.capillary?.temperature??20
 const density=volume?.capillary?.rho??998.2
 const index:V=[1,refractiveIndex(temperature,density,wavelength),plateIndex]
 const absorption:V=tint?(volume?.capillary?[112,26,5]:[6.5,1.1,.24]):[...pureAbsorption]
 return {index,absorption,wavelength}
}

/** The medium carried by a ray disambiguates the two propagation senses.
 * A mismatched state is retained as an explicit diagnostic. */
export function crossMedia(tag:Surface,from:Medium):Medium|undefined{
 if(tag===surface.free)return from===medium.glass?undefined:from===medium.air?medium.water:medium.air
 if(tag===surface.wet)return from===medium.air?undefined:from===medium.glass?medium.water:medium.glass
 if(tag===surface.glass)return from===medium.water?undefined:from===medium.air?medium.glass:medium.air
 return undefined
}

/** Unpolarized, smooth, non-magnetic, non-absorbing interface. Radiant
 * power fractions for a ray bundle. Direction points towards the face. */
export function interfaceRays(direction:V,plane:V,n1:number,n2:number){
 if(!(n1>0&&n2>0&&Number.isFinite(n1+n2)))throw RangeError('Invalid refractive index')
 const s=dot(plane,direction)
 const normal=s>0?scale(plane,-1):plane
 const ci=clamp(Math.abs(s),0,1)
 const reflected=unit(plus(direction,normal,2*ci))
 const eta=n1/n2
 const ct2=1-eta*eta*(1-ci*ci)
 if(n1===n2)return {reflected,transmitted:direction,ci,ct:ci,R:0}
 if(ct2<=0)return {reflected,transmitted:undefined,ci,ct:0,R:1}
 const ct=Math.sqrt(ct2)
 const rs=(n1*ci-n2*ct)/(n1*ci+n2*ct)
 const rp=(n2*ci-n1*ct)/(n2*ci+n1*ct)
 const R=clamp(.5*(rs*rs+rp*rp),0,1)
 const transmitted=unit(plus(scale(direction,eta),normal,eta*ci-ct))
 return {reflected,transmitted,ci,ct,R}
}
