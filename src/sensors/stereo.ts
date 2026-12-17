import {clamp} from '../math/linear.ts'

export type Matching={directions:4|8;disparities:number;p1:number;p2:number;uniqueness:number;check:number;island:number;minContrast?:number;minDisparity?:number}
export const referenceStereo:Matching={directions:8,disparities:64,p1:16,p2:96,uniqueness:.06,check:1.5,island:25}
export type Disparity={disparity:Float32Array;confidence:Uint8Array}
export function grey(rgb:Uint8Array){
 if(rgb.length%3)throw RangeError('Expected RGB triplets')
 const out=new Uint8Array(rgb.length/3)
 for(let j=0;j<out.length;j++)out[j]=(77*rgb[j*3]+150*rgb[j*3+1]+29*rgb[j*3+2]+128)>>8
 return out
}
/** Center-symmetric 9x7 census. Exclude center. Clamp to edge. */
export function census(y:Uint8Array,width:number,height:number){
 if(y.length!==width*height)throw RangeError('Mismatched image')
 const out=new Uint32Array(y.length)
 for(let j=0,i=0;j<height;j++)for(let x=0;x<width;x++,i++){
  let v=0
  for(let b=-3;b<=0;b++){
   const l=width*Math.max(0,j+b),r=width*Math.min(height-1,j-b)
   for(let a=-4;a<=(b?4:-1);a++){
    const k=y[l+clamp(x+a,0,width-1)],d=y[r+clamp(x-a,0,width-1)]
    v=(v<<1)|Number(k<d)
   }
  }
  out[i]=v
 }
 return out
}
function popcnt(x:number){
 x-=x>>>1&0x55555555
 x=(x&0x33333333)+((x>>>2)&0x33333333)
 return Math.imul((x+(x>>>4))&0x0f0f0f0f,0x01010101)>>>24
}
function costVolume(l:Uint8Array,r:Uint8Array,width:number,height:number,D:number){
 const a=census(l,width,height),b=census(r,width,height)
 const C=new Uint8Array(width*height*D)
 for(let j=0,i=0;j<height;j++)for(let x=0;x<width;x++,i++){
  const q=i*D,m=Math.min(x+1,D)
  for(let k=0;k<m;k++)C[q+k]=2*popcnt(a[i]^b[i-k])+Math.min(16,Math.abs(l[i]-r[i-k])>>1)
  for(let k=m;k<D;k++)C[q+k]=255
 }
 return C
}
/** Normalized one-dimensional path DP with an edge-aware jump penalty.
 * Traversal starts only at path boundaries, retaining two local cost vectors. */
function aggregate(C:Uint8Array,l:Uint8Array,width:number,height:number,M:Matching){
 const D=M.disparities,S=new Uint16Array(C.length)
 const {p1,p2}=M
 let prev=new Uint16Array(D+2),next=new Uint16Array(D+2)
 prev[0]=next[0]=prev[D+1]=next[D+1]=65535
 const paths=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]
 for(let t=0;t<M.directions;t++){
  const [dx,dy]=paths[t]
  for(let y0=0;y0<height;y0++)for(let x0=0;x0<width;x0++){
   if(y0-dy>=0&&y0-dy<height&&x0-dx>=0&&x0-dx<width)continue
   let min=0,last=l[y0*width+x0]
   prev.fill(0,1,D+1)
   for(let x=x0,y=y0;x>=0&&x<width&&y>=0&&y<height;x+=dx,y+=dy){
    const i=y*width+x,q=i*D
    const large=min+Math.max(p1+1,Math.round(p2/(1+Math.abs(l[i]-last)/24)))
    let best=65535
    for(let k=0;k<D;k++){
     const v=C[q+k]+Math.min(prev[k+1],p1+Math.min(prev[k],prev[k+2]),large)-min
     S[q+k]+=v
     best=Math.min(best,v);next[k+1]=v
    }
    const swap=prev;prev=next;next=swap;min=best;last=l[i]
   }
  }
 }
 return S
}
function clean(s:Disparity,width:number,height:number,island:number){
 const u=s.disparity,c=s.confidence,seen=new Uint8Array(u.length),queue=new Int32Array(u.length)
 for(let i=0;i<u.length;i++){
  if(!u[i]||seen[i])continue
  seen[i]=1;queue[0]=i
  let n=1
  for(let h=0;h<n;h++){
   const q=queue[h],x=q%width
   for(let k=0;k<4;k++){
    if(k===0&&!x||k===1&&x===width-1)continue
    const j=q+(k===0?-1:k===1?1:k===2?width:-width)
    if(!seen[j]&&u[j]&&Math.abs(u[q]-u[j])<1.5){seen[j]=1;queue[n++]=j}
   }
  }
  if(n<island)for(let k=0;k<n;k++)c[queue[k]]=u[queue[k]]=0
 }
 if(height*width!==u.length)throw Error('Disparity size changed')
}
/** Local visibility in DN. The trigger depends only on the stereo pair.
 * Demand a change along the epipolar line in both images. */
export function texturePass(a:Uint8Array,i:number,width:number,minContrast:number){
 if(minContrast<=0)return true
 const x=i%width
 const start=Math.max(1-x,-1),end=Math.min(width-1-x,2)
 let n=0,v=0
 for(let row=i-width;row<=i+width;row+=width)if(row>=0&&row<a.length){
  for(let dx=start;dx<=end;dx++){const j=row+dx;v+=(a[j]-a[j-1])**2;n++}
 }
 return v>=minContrast*minContrast*n
}
/** Rectified stereo with the reference camera on the left. The right
 * winner is evaluated along diagonals of the same aggregated cost volume.
 * Zero means rejected or no positive depth. Never fill occlusions. */
export function matchStereo(leftRGB:Uint8Array,rightRGB:Uint8Array,width:number,height:number,m:Matching=referenceStereo):Disparity{
 const D=m.disparities,N=width*height
 if(!(leftRGB.length===3*N&&rightRGB.length===3*N&&D>=3&&D<=width&&D*N<=96*1024**2
  &&[width,height,D,m.p1,m.p2,m.island].every(Number.isSafeInteger)&&height>0&&m.p2>m.p1&&m.p1>=0&&m.p2<=4096&&
  (m.directions===4||m.directions===8)&&m.uniqueness>=0&&m.uniqueness<=1&&m.check>=0))throw RangeError('Bad stereo configuration')
 const l=grey(leftRGB),r=grey(rightRGB)
 const minContrast=m.minContrast??0,minDisparity=m.minDisparity??0
 if(!(minContrast>=0&&minContrast<256&&minDisparity>=0&&Number.isFinite(minDisparity)))throw RangeError('Invalid quality gates')
 const C=costVolume(l,r,width,height,D)
 const S=aggregate(C,l,width,height,m)
 const disparity=new Float32Array(N),confidence=new Uint8Array(N),right=new Int16Array(N)
 for(let j=0,i=0;j<height;j++)for(let x=0;x<width;x++,i++){
  let best=Infinity,idx=0
  for(let k=0;k<Math.min(width-x,D);k++){
   const v=S[i*D+k*(D+1)]
   if(v<best){best=v;idx=k}
  }
  right[i]=idx
 }
 for(let i=0;i<N;i++){
  const n=i*D,end=Math.min(D,i%width+1)
  let k=0,v=S[n],second=Infinity
  for(let j=1;j<end;j++)if(S[n+j]<v){v=S[n+j];k=j}
  if(!k||k>=D-1||Math.abs(k-right[i-k])>m.check)continue
  for(let j=0;j<end;j++)if(Math.abs(j-k)>1)second=Math.min(second,S[n+j])
  if(!Number.isFinite(second)||second===0)continue
  const score=(second-v)/second
  if(score<m.uniqueness)continue
  const a=S[n+k-1]-v,b=S[n+k+1]-v
  const d=k+(a+b ? .5*(a-b)/(a+b):0)
  if(d<minDisparity||!texturePass(l,i,width,minContrast)||!texturePass(r,i-k,width,minContrast))continue
  disparity[i]=d
  confidence[i]=Math.round(255*score)
 }
 const data={disparity,confidence}
 if(m.island>1)clean(data,width,height,m.island)
 return data
}
