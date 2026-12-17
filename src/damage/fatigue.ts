export type Cycle={range:number;mean:number;count:number;start:number;end:number}
export function rainflow(load:ArrayLike<number>){
 const peaks:number[]=[],stack:number[]=[],cycles:Cycle[]=[]
 for(let i=0;i<load.length;i++){
  if(!Number.isFinite(load[i]))throw Error('Nonfinite stress history')
  const u=peaks.at(-2),t=peaks.at(-1)
  if(t!==undefined&&load[i]===load[t])continue
  if(t!==undefined&&u!==undefined&&(load[i]-load[t])*(load[t]-load[u])>0)peaks.pop()
  peaks.push(i)
 }
 function store(a:number,b:number,count:number){
  cycles.push({range:Math.abs(load[b]-load[a]),mean:.5*(load[a]+load[b]),count,start:a,end:b})
 }
 for(const p of peaks){
  stack.push(p)
  while(stack.length>=3){
   const l=stack.length,a=stack[l-3],b=stack[l-2],c=stack[l-1]
   if(Math.abs(load[b]-load[a])>Math.abs(load[c]-load[b]))break
   if(l===3){store(a,b,.5);stack.shift()}
   else{store(a,b,1);stack.splice(l-3,2)}
  }
 }
 for(let i=1;i<stack.length;i++)store(stack[i-1],stack[i],.5)
 return cycles
}
/** Fully reversed S-N points ordered by increasing life and decreasing amplitude. */
export function fatigueLife(amplitude:number,sn:[number,number][],endurance=0){
 if(sn.length<2||sn.some(([n,s],i)=>!(n>0&&s>0)||(i>0&&(n<=sn[i-1][0]||s>=sn[i-1][1]))))throw Error('Invalid S-N curve')
 if(amplitude<=endurance)return Infinity
 let i=1
 while(i<sn.length-1&&sn[i][1]>amplitude)i++
 const [n1,s1]=sn[i-1],[n2,s2]=sn[i]
 return Math.exp(Math.log(n1)+Math.log(amplitude/s1)*Math.log(n2/n1)/Math.log(s2/s1))
}
export function miner(cycles:Cycle[],sn:[number,number][],ultimate=Infinity,endurance=0){
 let damage=0
 const bins=cycles.map(c=>{
  const ratio=Math.max(0,c.mean)/ultimate
  const amplitude=ratio>=1?Infinity:c.range/(2*(1-ratio))
  const life=Number.isFinite(amplitude)?fatigueLife(amplitude,sn,endurance):0
  damage+=c.count/life
  return {...c,amplitude,life}
 })
 return {damage,bins,failed:damage>=1}
}
