import {makeDense,length2,axpy,type CSR,type Vec} from '../math/sparse.ts'

/** Direct complex dynamic stiffness. Input and response are phasors with
 * exp(+i omega t). Dense partial pivoting, intended for reduced laboratory
 * systems. No assumed modal cut-off. */
export function resolvent(K:CSR,M:CSR,D:CSR,hz:number,load:Vec){
 const n=K.n
 if(!(n===M.n&&n===D.n&&load.length===n&&hz>=0&&Number.isFinite(hz)))throw Error('Bad harmonic system')
 const w=2*Math.PI*hz,R=K.dense(),I=makeDense(n),r=load.slice(),im=new Float64Array(n)
 M.each((i,j,x)=>R[i][j]-=w*w*x)
 D.each((i,j,x)=>I[i][j]=w*x)
 const divide=(i:number,j:number,a:number,b:number)=>{
  const x=R[i][j],y=I[i][j],d=x*x+y*y
  if(!(d>0&&Number.isFinite(d)))throw Error('Singular dynamic stiffness')
  return [(a*x+b*y)/d,(b*x-a*y)/d]
 }
 for(let i=0;i<n;i++){
  let k=i
  for(let u=i+1;u<n;u++)if(Math.hypot(R[u][i],I[u][i])>Math.hypot(R[k][i],I[k][i]))k=u
  if(k!==i){
   const real=R[i],imag=I[i],a=r[i],b=im[i]
   R[i]=R[k];I[i]=I[k];r[i]=r[k];im[i]=im[k]
   R[k]=real;I[k]=imag;r[k]=a;im[k]=b
  }
  for(let j=i+1;j<n;j++){
   if(R[j][i]===0&&I[j][i]===0)continue
   const [a,b]=divide(i,i,R[j][i],I[j][i])
   for(let l=i+1;l<n;l++){
    R[j][l]-=a*R[i][l]-b*I[i][l]
    I[j][l]-=a*I[i][l]+b*R[i][l]
   }
   r[j]-=a*r[i]-b*im[i];im[j]-=a*im[i]+b*r[i]
  }
 }
 for(let i=n-1;i>=0;i--){
  let a=r[i],b=im[i]
  for(let j=i+1;j<n;j++){
   a-=R[i][j]*r[j]-I[i][j]*im[j];b-=R[i][j]*im[j]+I[i][j]*r[j]
  }
  const point=divide(i,i,a,b);r[i]=point[0];im[i]=point[1]
 }
 const rr=axpy(axpy(axpy(K.mul(r),-w*w,M.mul(r)),-w,D.mul(im)),-1,load)
 const ri=axpy(axpy(K.mul(im),-w*w,M.mul(im)),w,D.mul(r))
 return {real:r,imag:im,residual:Math.hypot(length2(rr),length2(ri))/Math.max(1e-30,length2(load))}
}
