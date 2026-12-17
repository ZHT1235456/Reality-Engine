import {readFileSync} from 'node:fs'
import {matchStereo,referenceStereo,type Matching} from '../src/sensors/stereo.ts'

export const width=450,height=375,N=width*height
export function loadPairs(scene:string){
 const b=readFileSync('.local/'+scene+'.raw')
 if(b.length!==N*8)throw new Error('Run reference/middlebury.py first')
 return {left:b.subarray(0,3*N),right:b.subarray(3*N,6*N),dl:b.subarray(6*N,7*N),dr:b.subarray(7*N)}
}
export function evaluate(scene:string,m:Matching=referenceStereo){
 const {left,right,dl,dr}=loadPairs(scene)
 const t=performance.now()
 const {disparity,confidence}=matchStereo(left,right,width,height,m)
 const ms=performance.now()-t
 const stats=(common:boolean,min=0)=>{
  const errors:number[]=[]
  let truth=0,y=0,sq=0,bad=0
  for(let i=0;i<N;i++){
   const d=dl[i]*.25,k=Math.round(d)
   if(!d||common&&(i%width<k||!dr[i-k]||Math.abs(dr[i-k]*.25-d)>1))continue
   truth++
   if(disparity[i]&&confidence[i]>=min){
    const err=Math.abs(disparity[i]-d)
    y+=err;sq+=err*err;errors.push(err)
    if(err>1)bad++
   }
  }
  const n=errors.length
  errors.sort((x,y)=>x-y)
  return {truth,n,coverage:n/truth,bad:bad/n,rejectedOrBad:(truth-n+bad)/truth,mae:y/n,rmse:Math.sqrt(sq/n),median:errors[n>>1],p95:errors[Math.floor(n*.95)],max:errors[n-1]}
 }
 return {scene,settings:m,ms,known:stats(false),common:stats(true),confident:stats(false,128)}
}
