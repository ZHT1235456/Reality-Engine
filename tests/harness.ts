export type Metric={name:string;value:number;limit:number;unit:string;pass:boolean}
export type Result={stage:number;title:string;checks:Metric[];data:Record<string,unknown>;ms:number;error?:string}
export const results:Result[]=[]
export function experiment(stage:number,title:string,run:(check:(label:string,x:number,limit:number,unit?:string)=>void)=>Record<string,unknown>|void){
 const t0=performance.now(),r:Result={stage,title,checks:[],data:{},ms:0}
 try{
  r.data=run((name,value,limit,unit='')=>{
   r.checks.push({name,value,limit,unit,pass:Number.isFinite(value)&&value>=0&&value<=limit})
  })??{}
  if(!r.checks.length)throw Error('No acceptance checks')
 }catch(e){r.error=e instanceof Error?e.message:String(e)}
 r.ms=performance.now()-t0
 results.push(r)
 console.log((passed(r)?'PASS':'FAIL')+' '+title+'  '+r.ms.toFixed(1)+' ms',r.error??r.checks.filter(m=>!m.pass).map(m=>m.name+'='+m.value+' > '+m.limit).join(' '))
}
export function passed(r:Result){return !r.error&&r.checks.length>0&&r.checks.every(m=>m.pass)}
export const relative=(y:number,x:number)=>Math.abs(y-x)/Math.max(1e-14,Math.abs(x))
export function errorStats(y:number[],x:number[]){
 if(!y.length||y.length!==x.length)throw Error('Unmatched observations')
 const errors=y.map((v,i)=>Math.abs(v-x[i]))
 const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/a.length
 return {mae:mean(errors),rmse:Math.sqrt(mean(errors.map(v=>v*v))),max:Math.max(...errors),n:x.length}
}
