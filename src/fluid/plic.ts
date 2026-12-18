/** Piecewise linear interface reconstruction (PLIC).
 *
 * Work from the corner nearest the liquid. Reflect axes whose normal is
 * negative. The liquid in the unit cube obeys ax+by+cz <= distance, with
 * nonnegative a,b,c. Sorting, symmetry and integrating out the shortest
 * direction first avoid subtracting nearly equal cubic terms. A zero
 * coefficient reduces the dimension exactly. */
function low(a:number,b:number,c:number,d:number){
 if(d>=a+b)return (d-.5*(a+b))/c
 // Even with an L1-normal, both transverse components and the liquid
 // fraction can be subnormal. Form the small simplex by bounded ratios.
 if(d<a)return (d/a)*(d/b)*(d/c)/6
 if(d<=b)return .5*(d/b)*((d-a)/c)+(a/b)*(a/c)/6
 const t=d-b,u=Math.max(0,d-c)
 return .5*(d/b)*((d-a)/c)+(a/b)*(a/c)*(1-(t/a)**3-(u/a)**3)/6
}
export function cubeFraction(a:number,b:number,c:number,d:number){
 if(d<=0)return 0
 const span=a+b+c
 if(d>=span)return 1
 if(a>b){const t=a;a=b;b=t}
 if(b>c){const t=b;b=c;c=t}
 if(a>b){const t=a;a=b;b=t}
 return d<=.5*span?low(a,b,c,d):1-low(a,b,c,span-d)
}
/** Monotone inverse by closed form on the simplex, 2D and linear
 * branches. A safeguarded Newton solve covers the remaining cubic. */
export function cutDistance(a:number,b:number,c:number,f:number){
 if(a>b){const t=a;a=b;b=t}
 if(b>c){const t=b;b=c;c=t}
 if(a>b){const t=a;a=b;b=t}
 const span=a+b+c
 if(f<=0)return 0
 if(f>=1)return span
 if(f===.5)return .5*span
 const v=Math.min(f,1-f)
 let d=0
 if(!b||c>=a+b&&v*c>=.5*(a+b))d=v*c+.5*(a+b)
 else if(6*v<(a/b)*(a/c)){
  const p=6*a*b*c*v
  d=p>1e-300?Math.cbrt(p):Math.cbrt(6*v)*Math.cbrt(a)*Math.cbrt(b)*Math.cbrt(c)
 }
 else if(!a||6*v*c<=3*(b-a)+a*(a/b)){
  d=.5*a+Math.sqrt(b)*Math.sqrt(Math.max(0,2*v*c-a*(a/b)/12))
 }
 else{
  let left=b,right=Math.min(.5*span,a+b)
  d=.5*(left+right)
  for(let i=0;i<28;i++){
   const y=d-b,z=Math.max(0,d-c)
   const r=3*d*(d-a)+a*a-(y*y*y+z*z*z)/a-6*b*c*v
   if(Math.abs(r)<=4e-15*b*c)break
   if(r>0)right=d
   else left=d
   const slope=6*d-3*a-3*(y*y+z*z)/a
   const trial=d-r/slope
   if(trial===d)break
   d=trial>left&&trial<right?trial:.5*(left+right)
  }
 }
 return f>.5?span-d:d
}
/** Outflow into a slab of width |courant| at the upper or lower side.
 * signedNormal is the component in the direction of the sweep. */
export function slabFraction(signedNormal:number,b:number,c:number,d:number,courant:number){
 const a=Math.abs(signedNormal),w=Math.abs(courant)
 return w*cubeFraction(a*w,b,c,d-(signedNormal*courant>0?(1-w)*a:0))
}
/** Integral of the unit-box coordinate over the liquid, not divided
 * by the fraction. Cross-sectional area is piecewise quadratic; the
 * two Gauss points integrate x*area exactly on each subinterval. */
export function firstMoment(f:number,n:number,b:number,c:number,alpha:number){
 if(n===0||f===0||f===1)return .5*f
 const a=Math.abs(n)
 if(!b&&!c)return n>0?.5*f*f:f*(1-.5*f)
 const l=Math.max(b,c),s=Math.min(b,c)
 let start=0,value=0
 for(const v of [l+s,l,s,0]){
  const end=Math.min(1,(alpha-v)/a)
  if(end<=start)continue
  const h=.5*(end-start),mid=.5*(start+end),p=mid-h/Math.sqrt(3),q=mid+h/Math.sqrt(3)
  value+=h*(p*cubeFraction(0,b,c,alpha-a*p)+q*cubeFraction(0,b,c,alpha-a*q))
  start=end
 }
 return n<0?f-value:value
}
/** Area fraction on one of the incident faces. A face coincident with
 * the free surface of a full/empty cell follows the cell value. */
export function wallFraction(f:number,x:number,y:number,z:number,axis:number,high:boolean){
 if(f<=0||f>=1)return f
 const n=axis===0?x:axis===1?y:z
 const b=Math.abs(axis===0?y:x),c=Math.abs(axis===2?y:z)
 const alpha=cutDistance(Math.abs(n),b,c,f)
 return cubeFraction(0,b,c,alpha-(high===(n>0)?Math.abs(n):0))
}
