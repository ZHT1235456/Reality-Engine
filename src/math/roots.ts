/** Real roots of a degree <= 4 polynomial on the unit time interval.
 * Coefficients in ascending powers. Split at derivative roots, then
 * bracket each simple root. Near-zero stationary values are candidates
 * too; the caller must check geometry and closing speed independently. */
function value(c:number[],t:number){
 let x=c[c.length-1]
 for(let i=c.length-2;i>=0;i--)x=x*t+c[i]
 return x
}
const eps=Number.EPSILON*32
export function roots01(input:number[]):number[]{
 if(!input.length||input.length>5||!input.every(Number.isFinite))throw Error('Invalid sweep polynomial')
 const max=Math.max(...input.map(Math.abs))
 if(!max)return []
 const c=input.map(x=>x/max)
 while(c.length>1&&Math.abs(c.at(-1)!)<eps)c.pop()
 if(c.length===1)return []
 const candidates:number[]=[]
 const save=(x:number)=>{
  if(x>=-eps&&x<=1+eps&&(!candidates.length||x-candidates.at(-1)!>eps))candidates.push(Math.min(1,Math.max(0,x)))
 }
 if(c.length===2)save(-c[0]/c[1])
 else if(c.length===3){
  const [d,b,a]=c
  const delta=b*b-4*a*d
  if(delta>=-eps){
   const q=-.5*(b+(b<0?-1:1)*Math.sqrt(Math.max(0,delta)))
   if(q===0)save(0)
   else{
    const x=q/a,y=d/q
    save(Math.min(x,y));save(Math.max(x,y))
   }
  }
 }else{
  const derivative=c.slice(1).map((x,i)=>x*(i+1))
  let t=0,f=c[0]
  if(Math.abs(f)<=eps)save(0)
  for(const stop of [...roots01(derivative),1]){
   const g=value(c,stop)
   if(f*g<0){
    let a=t,b=stop
    for(let k=0;k<58;k++){
     const mid=.5*(a+b)
     if(mid===a||mid===b)break
     const m=value(c,mid)
     if(!m){a=b=mid;break}
     if(f*m<0)b=mid
     else a=mid
    }
    save(.5*(a+b))
   }
   if(Math.abs(g)<=eps)save(stop)
   t=stop;f=g
  }
 }
 return candidates
}
