/** Exact transient at constant heat input, convective conductance and ambient temperature. */
export function thermalStep(T:number,ambient:number,power:number,capacity:number,conductance:number,h:number){
 if(!(capacity>0&&conductance>=0&&h>0))throw Error('Invalid thermal parameters')
 if(!conductance)return T+h*power/capacity
 return T+(ambient+power/conductance-T)*(-Math.expm1(-h*conductance/capacity))
}
export function conductPair(a:number,b:number,ca:number,cb:number,k:number,h:number){
 const d=(a-b)*(-Math.expm1(-k*h*(1/ca+1/cb)))/(1/ca+1/cb)
 return [a-d/ca,b+d/cb]
}
