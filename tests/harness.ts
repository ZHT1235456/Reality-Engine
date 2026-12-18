export type Metric={name:string;value:number;limit:number;unit:string;pass:boolean}
export type Result={stage:number;title:string;checks:Metric[];data:Record<string,unknown>;ms:number;error?:string}
export const results:Result[]=[]
type Check=(name:string,value:number,limit:number,unit?:string)=>void
type Data=Record<string,unknown>|void
function begin(stage:number,title:string){
 const t0=performance.now(),r:Result={stage,title,checks:[],data:{},ms:0}
 const check:Check=(name,value,limit,unit='')=>{
  r.checks.push({name,value,limit,unit,pass:Number.isFinite(value)&&value>=0&&value<=limit})
 }
 function finish(data:Data,error?:unknown){
  r.data=data??{}
  if(error!==undefined)r.error=error instanceof Error?error.message:String(error)
  else if(!r.checks.length)r.error='No acceptance checks'
  r.ms=performance.now()-t0
  results.push(r)
  console.log((passed(r)?'PASS':'FAIL')+' '+title+'  '+r.ms.toFixed(1)+' ms',r.error??r.checks.filter(m=>!m.pass).map(m=>m.name+'='+m.value+' > '+m.limit).join(' '))
 }
 return {check,finish}
}
export function experiment(stage:number,title:string,run:(check:Check)=>Data){
 const {check,finish}=begin(stage,title)
 try{finish(run(check))}catch(e){finish(undefined,e)}
}
export async function experimentAsync(stage:number,title:string,run:(check:Check)=>Promise<Data>){
 const {check,finish}=begin(stage,title)
 try{finish(await run(check))}catch(e){finish(undefined,e)}
}
export function passed(r:Result){return !r.error&&r.checks.length>0&&r.checks.every(m=>m.pass)}
export const relative=(y:number,x:number)=>Math.abs(y-x)/Math.max(1e-14,Math.abs(x))
export function errorStats(y:number[],x:number[]){
 if(!y.length||y.length!==x.length)throw Error('Unmatched observations')
 const errors=y.map((v,i)=>Math.abs(v-x[i]))
 const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/a.length
 return {mae:mean(errors),rmse:Math.sqrt(mean(errors.map(v=>v*v))),max:Math.max(...errors),n:x.length}
}
