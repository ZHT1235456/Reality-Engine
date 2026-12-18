/** A flat, threaded binary BVH. A successful internal node advances to
 * its first child. On a miss, offset skips that entire subtree, so all
 * traversal has constant private memory in compute shaders.
 *
 * Node = { lower.xyz, offset:u32, upper.xyz, count:u32 }. A nonzero
 * count addresses consecutive instances or indexed triangles. All
 * addresses, including escape offsets, are in elements, not bytes. */
const bins=12
const empty=(b:Float64Array,i=0)=>{
 b[i]=b[i+1]=b[i+2]=Infinity
 b[i+3]=b[i+4]=b[i+5]=-Infinity
}
function append(a:Float64Array,j:number,b:Float64Array,k:number){
 for(let d=0;d<3;d++){
  a[j+d]=Math.min(a[j+d],b[k+d])
  a[j+3+d]=Math.max(a[j+3+d],b[k+3+d])
 }
}
function cost(b:Float64Array,n:number){
 if(!n)return 0
 const x=b[3]-b[0],y=b[4]-b[1],z=b[5]-b[2]
 return n*(x*y+x*z+y*z)
}

export class Trees{
 readonly f:Float32Array<ArrayBuffer>
 readonly u:Uint32Array<ArrayBuffer>
 used=0
 depth=0
 leaves=0
 constructor(maxItems:number){
  this.f=new Float32Array(16*maxItems)
  this.u=new Uint32Array(this.f.buffer)
 }
 add(box:Float64Array,first:number,leafSize=4){
  const n=box.length/6
  if(!Number.isInteger(n)||n<1)throw RangeError('Empty acceleration structure')
  const order=new Uint32Array(n)
  for(let i=0;i<n;i++)order[i]=i
  const bounds=new Float64Array(6),centers=new Float64Array(6)
  const binBox=new Float64Array(6*bins),counts=new Uint32Array(bins)
  const leftCost=new Float64Array(bins),union=new Float64Array(6)
  const {u,f}=this
  const root=this.used
  // Twice the centroid avoids an unnecessary rounding in the split test.
  const center=(i:number,d:number)=>box[6*i+d]+box[6*i+3+d]
  const build=(a:number,b:number,depth:number):void=>{
   const id=this.used++*8
   this.depth=Math.max(this.depth,depth)
   empty(bounds);empty(centers)
   for(let i=a;i<b;i++){
    const j=order[i]
    append(bounds,0,box,6*j)
    for(let d=0;d<3;d++){
     const c=center(j,d)
     centers[d]=Math.min(centers[d],c)
     centers[3+d]=Math.max(centers[3+d],c)
    }
   }
   for(let d=0;d<3;d++){
    const pad=8e-7*Math.max(Math.abs(bounds[d]),Math.abs(bounds[3+d]),1e-10)
    f[id+d]=bounds[d]-pad;f[id+4+d]=bounds[3+d]+pad
   }
   let split=-1,axis=-1,best=Infinity
   if(b-a>leafSize&&depth<40)for(let d=0;d<3;d++){
    const lo=centers[d],width=centers[d+3]-lo
    if(!(width>0))continue
    const inv=bins/width
    counts.fill(0)
    for(let j=0;j<bins;j++)empty(binBox,6*j)
    for(let i=a;i<b;i++){
     const k=order[i]
     const j=Math.min(bins-1,Math.floor((center(k,d)-lo)*inv))
     counts[j]++;append(binBox,6*j,box,6*k)
    }
    empty(union)
    let m=0
    for(let j=0;j<bins-1;j++){
     m+=counts[j]
     append(union,0,binBox,6*j)
     leftCost[j]=m?cost(union,m):Infinity
    }
    empty(union);m=0
    for(let j=bins-1;j>0;j--){
     m+=counts[j]
     if(!m)continue
     append(union,0,binBox,6*j)
     const score=leftCost[j-1]+cost(union,m)
     if(score<best){axis=d;best=score;split=lo+width*(j/bins)}
    }
   }
   if(b-a<=leafSize||(b-a<=2*leafSize&&best>=cost(bounds,b-a-1))){
    u[id+3]=first+a;u[id+7]=b-a;this.leaves++
    return
   }
   let mid=a
   if(axis>=0)for(let i=a;i<b;i++)if(center(order[i],axis)<split){
    const tmp=order[i];order[i]=order[mid];order[mid++]=tmp
   }
   // Coincident centroids and excessively unbalanced sets still terminate.
   if(mid===a||mid===b)mid=(a+b)>>>1
   build(a,mid,depth+1)
   build(mid,b,depth+1)
   u[id+3]=this.used
  }
  build(0,n,0)
  if(8*this.used>f.length)throw Error('BVH allocation exhausted')
  return {root,order}
 }
}
