// Survey a 10 m strip on the quantized range map. Each layer connects
// adjacent lanes only. Keep the instrument centered at the three valves.
export function rockRoute(range:(x:number,z:number)=>number){
 const lanes=Array.from({length:9},(_,i)=>(i-4)*.05)
 const back:number[][]=[]
 let cost=lanes.map(z=>z?Infinity:0)
 for(let i=1;i<=40;i++){
  const x=i*.25
  back[i]=[]
  const next=lanes.map((z,j)=>{
   let best=Infinity
   for(let k=Math.max(0,j-1);k<=Math.min(8,j+1);k++){
    const c=cost[k]+(j===k?0:.8)
    if(c<best){best=c;back[i][j]=k}
   }
   if(z&&[2,20,38,40].includes(i))return Infinity
   let risk=0
   for(const side of [-.14,.14])for(let n=-3;n<=3;n++){
    const u=x+.036*n,v=z+side
    const h=range(u,v)
    risk+=100*(Math.abs(h-range(u+.035,v))+Math.abs(h-range(u,v+.035))+Math.abs(h-range(u,v-.035))+Math.max(0,h))
   }
   return best+risk+2*Math.abs(z)
  })
  cost=next
 }
 const route:number[]=[]
 for(let i=40,j=4;i>=0;i--){route[i]=lanes[j];if(i)j=back[i][j]}
 return route
}
export function lane(route:number[],x:number){
 const u=Math.min(40,Math.max(0,x*4)),i=Math.floor(u)
 return route[i]+(u-i)*((route[i+1]??0)-route[i])
}
