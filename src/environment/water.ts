/** Uniform water column for the shallow-water test rig.
 * T: ITS-90 Celsius, S: practical salinity, pressure: excess Pa.
 * See reference/water.py and reports/water.md for independent TEOS-10 checks. */
function domain(T:number,S:number,p=0){
 if(!(T>=0&&T<=35&&S>=0&&S<=40&&p>=0&&p<=1e8))throw RangeError('水体温度需在 0–35 °C，实用盐度在 0–40，表压在 0–100 MPa')
}

/** Chen–Millero in the Wong & Zhu (1995) ITS-90 formulation (NPL). */
export function soundSpeed(T:number,S:number,pressure=0){
 domain(T,S,pressure)
 const p=pressure*1e-5
 const c0=1402.388+T*(5.03830+T*(-.058109+T*(3.3432e-4+T*(-1.47797e-6+T*3.1419e-9))))
 const c1=.153563+T*(6.8999e-4+T*(-8.1829e-6+T*(1.3632e-7-T*6.126e-10)))
 const c2=3.126e-5+T*(-1.7111e-6+T*(2.5986e-8+T*(-2.5353e-10+T*1.0415e-12)))
 const c3=-9.7729e-9+T*(3.8513e-10-T*2.3654e-12)
 const a0=1.389+T*(-.01262+T*(7.166e-5+T*(2.008e-6-T*3.21e-8)))
 const a1=9.4742e-5+T*(-1.2583e-5+T*(-6.4928e-8+T*(1.0515e-8-T*2.0142e-10)))
 const a2=-3.9064e-7+T*(9.1061e-9+T*(-1.6009e-10+T*7.994e-12))
 const a3=1.1e-10+T*(6.651e-12-T*3.391e-13)
 const c=c0+p*(c1+p*(c2+p*c3)),a=a0+p*(a1+p*(a2+p*a3))
 const b=-.01922-T*4.42e-5+p*(7.3637e-5+T*1.795e-7),d=.001727-p*7.9836e-6
 return c+S*(a+b*Math.sqrt(S)+d*S)
}

export function water(T:number,S:number){
 domain(T,S)
 // EOS-80 at atmospheric pressure uses IPTS-68.
 const t=1.00024*T
 const fresh=999.842594+t*(.06793952+t*(-.00909529+t*(1.001685e-4+t*(-1.120083e-6+t*6.536336e-9))))
 const a=.824493+t*(-.0040899+t*(7.6438e-5+t*(-8.2467e-7+t*5.3875e-9)))
 const b=-.00572466+t*(1.0227e-4-t*1.6546e-6)
 const rho=fresh+S*(a+b*Math.sqrt(S)+4.8314e-4*S)
 // Sharqawy, Lienhard & Zubair (2010), Eqs 22–23.
 // Reference composition salinity as kg/kg, no regional anomaly term.
 const fraction=S*(.03516504/35)
 const mu0=4.2844e-5+1/(.157*(T+64.993)**2-91.296)
 const am=1.541+T*(.01998-9.52e-5*T),bm=7.974+T*(-.07561+4.724e-4*T)
 const mu=mu0*(1+fraction*(am+bm*fraction))
 return {rho,mu,nu:mu/rho,c:soundSpeed(T,S),fraction}
}
