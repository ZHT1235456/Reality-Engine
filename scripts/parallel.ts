import {Worker,isMainThread,parentPort} from 'node:worker_threads'

/** Each fixed-step experiment is independent. Ordered results, deterministic
 * inputs, explicit pool size and propagation of worker failures. */
export async function batch<T,R>(source:string,jobs:T[],run:(j:T)=>R,threads=3){
 if(!isMainThread){
  parentPort!.on('message',(q:T)=>parentPort!.postMessage(run(q)))
  return
 }
 if(!Number.isInteger(threads)||threads<1||threads>32)throw Error('Bad worker count')
 if(!jobs.length)return []
 const result:R[]=new Array(jobs.length)
 const pool=Array.from({length:Math.min(threads,jobs.length)},()=>new Worker(new URL(source)))
 let n=0,count=0
 try{
  await Promise.all(pool.map(w=>new Promise<void>((ok,reject)=>{
   let k=0,done=false
   const next=()=>{
    if(n<jobs.length){k=n++;w.postMessage(jobs[k])}
    else{done=true;ok()}
   }
   w.on('message',(r:R)=>{
    result[k]=r
    console.log('Completed '+(++count)+' / '+jobs.length+' · '+k)
    next()
   })
   w.on('error',reject).on('exit',code=>{if(!done)reject(Error('Unexpected exit '+code))})
   next()
  })))
  return result
 }finally{await Promise.all(pool.map(w=>w.terminate()))}
}
