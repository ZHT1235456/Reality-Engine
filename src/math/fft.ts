import {vec,type Vec} from './sparse.ts'
/** Reusable unscaled radix-2 plan for strided complex lines. */
export class FourierPlan{
 n:number;bit:Int32Array;c:Vec;s:Vec
 constructor(n:number){
  if(n<2||!Number.isInteger(n)||n>1048576||n&(n-1))throw Error('Power-of-two transform size required')
  this.n=n
  this.bit=new Int32Array(n)
  this.c=vec(n/2);this.s=vec(n/2)
  for(let i=0;i<n;i++){
   let r=0
   for(let k=1;k<n;k*=2)r=r*2+Number(!!(i&k))
   this.bit[i]=r
   if(i<n/2){const a=2*Math.PI*i/n;this.c[i]=Math.cos(a);this.s[i]=Math.sin(a)}
  }
 }
 line(re:Vec,im:Vec,o=0,stride=1,forward=false){
  const {n,bit,c,s}=this
  for(let i=1;i<n;i++)if(bit[i]>i){
   const j=o+i*stride,k=o+bit[i]*stride
   const x=re[j],y=im[j]
   re[j]=re[k];im[j]=im[k];re[k]=x;im[k]=y
  }
  for(let m=1;m<n;m*=2){
   const inc=n/(m*2)
   for(let i=0;i<n;i+=m*2){
    let j=o+i*stride,k=j+m*stride
    for(let u=0;u<n/2;u+=inc,j+=stride,k+=stride){
     const w=forward?-s[u]:s[u]
     const x=c[u]*re[k]-w*im[k],y=w*re[k]+c[u]*im[k]
     re[k]=re[j]-x;im[k]=im[j]-y;re[j]+=x;im[j]+=y
    }
   }
  }
 }
}
