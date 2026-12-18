/** Infer a standing mode period from a uniformly sampled, signed Fourier
 * amplitude. The measured period is independent of the comparison model.
 * Reject constant or virtually flat data, report both slopes separately. */
export function standingPeriod(timeStep:number,amplitudes:ArrayLike<number>){
 if(!(timeStep>0&&Number.isFinite(timeStep))||amplitudes.length<4)throw Error('Invalid wave record')
 const up:number[]=[],down:number[]=[],a=amplitudes
 let peak=0
 for(let j=0;j<a.length;j++){
  if(!Number.isFinite(a[j]))throw Error('Nonfinite wave amplitude')
  peak=Math.max(peak,Math.abs(a[j]))
  if(j===0)continue
  if(a[j-1]<0&&a[j]>=0||a[j-1]>0&&a[j]<=0){
   const c=(j-1-a[j-1]/(a[j]-a[j-1]))*timeStep
   ;(a[j]>a[j-1]?up:down).push(c)
  }
 }
 const spans=[up,down].flatMap(s=>s.slice(1).map((t,j)=>t-s[j]))
 const mean=spans.length?spans.reduce((s,v)=>s+v,0)/spans.length:0
 const frequency=peak>1e-10&&mean>2*timeStep?1/mean:undefined
 return {up,down,spans,frequency,peak}
}
