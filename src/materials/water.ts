import type {V} from '../math/linear.ts'

/** IAPWS R9-97 Eq. 1, including low-density water vapour. Vacuum wavelength
 * in nm and temperature in °C, density in kg/m³. No extrapolation. */
export function refractiveIndex(temperature:number,rho:number,nm=589){
 if(!(temperature>=-12&&temperature<=500&&rho>=0&&rho<=1060&&nm>=200&&nm<=1100))throw RangeError('Outside IAPWS R9-97')
 const r=rho/1000,t=1+temperature/273.15,q=(nm/589)**2
 const p=r*(.244257733+.00974634476*r-.00373234996*t+.000268678472*q*t+.00158920570/q+
   .00245934259/(q-.2292020**2)+.900704920/(q-5.432937**2)-.0166626219*r*r)
 return Math.sqrt((1+2*p)/(1-p))
}
/** IAPWS R1-76(2014), equilibrium water/vapour surface tension in N/m. */
export function waterTension(temperature:number){
 const T=temperature+273.15
 if(!(T>=273.16-1e-10&&T<=647.096))throw RangeError('Outside IAPWS R1-76')
 const tau=1-T/647.096
 return .2358*tau**1.256*(1-.625*tau)
}
/** Pope & Fry (1997), as tabulated by Lohrenz et al., cruise report
 * Pelican 2006, Table 3. Narrow bands [650,550,450] nm. Unit m^-1. */
export const pureAbsorption:V=[.340,.0565,.00922]
export function transmittance(length:number,alpha:V=pureAbsorption):V{
 if(!(length>=0&&Number.isFinite(length))||!alpha.every(a=>a>=0&&Number.isFinite(a)))throw RangeError('Invalid attenuation')
 return alpha.map(a=>Math.exp(-length*a)) as V
}
