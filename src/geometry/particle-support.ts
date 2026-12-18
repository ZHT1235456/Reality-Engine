import type {LiquidSurface} from './liquid-surface.ts'

/** The liquid is sampled on a nominal lattice of pitch p. Samples with
 * disjoint circum-balls of their reference cubes do not by themselves
 * imply a liquid connection. Detect separated components using that scale,
 * not a wall mask or the distance from the tank floor. */
export class ParticleSupport{
 private parent=new Int32Array(0)
 private next=new Int32Array(0)
 private head:Int32Array
 private stride:number[]
 private position:ArrayLike<number>=[]
 private net:LiquidSurface
 private r:number
 private nearest:Int32Array
 private other:Int32Array
 private r1:Float32Array
 private r2:Float32Array
 readonly cap:Float32Array
 count=0
 get labels(){return this.parent}
 constructor(net:LiquidSurface){
  this.net=net
  const {size,pitch}=net.spec
  this.r=pitch*Math.sqrt(3)
  const [nx,ny,nz]=size.map(x=>Math.ceil(x/this.r)+2)
  this.stride=[1,nx,nx*ny]
  this.head=new Int32Array(nx*ny*nz)
  const len=net.field.length
  this.nearest=new Int32Array(len);this.other=new Int32Array(len)
  this.r1=new Float32Array(len);this.r2=new Float32Array(len);this.cap=new Float32Array(len)
 }
 private root(j:number){
  const p=this.parent
  while(p[j]!==j){p[j]=p[p[j]];j=p[j]}
  return j
 }
 partition(x:ArrayLike<number>){
  this.position=x
  const n=x.length/3
  if(this.next.length<n){this.next=new Int32Array(n);this.parent=new Int32Array(n)}
  const {head,next,parent,stride:[,sy,sz],r,net:{spec:{lo}}}=this
  const limit=r*r
  this.count=n
  head.fill(-1)
  for(let i=0;i<n;i++){
   parent[i]=i
   const a=x[3*i],b=x[3*i+1],c=x[3*i+2]
   const key=1+sy+sz+Math.floor((a-lo[0])/r)+sy*Math.floor((b-lo[1])/r)+sz*Math.floor((c-lo[2])/r)
   let p=i
   for(let z=key-sz;z<=key+sz;z+=sz)for(let y=z-sy;y<=z+sy;y+=sy)for(let h=y-1;h<=y+1;h++){
    for(let j=head[h];j>=0;j=next[j]){
     if(parent[j]===p)continue
     if((a-x[3*j])**2+(b-x[3*j+1])**2+(c-x[3*j+2])**2>limit)continue
     const q=this.root(j)
     if(q!==p){
      if(q>p)parent[q]=p
      else{parent[p]=q;p=q}
      this.count--
     }
    }
   }
   next[i]=head[key];head[key]=i
  }
  this.cap.fill(1)
  if(this.count===1)return false
  for(let i=0;i<n;i++)parent[i]=this.root(i)
  this.r1.fill(Infinity);this.r2.fill(Infinity)
  return true
 }
 /** r² is divided by the compact kernel radius squared. p is the flat
  * coordinate offset of this particle. Keep distinct component IDs. */
 add(i:number,p:number,r2:number){
  const {parent,r1,r2:b,nearest,other}=this
  if(r2>=b[i])return
  const same=r1[i]<Infinity&&parent[nearest[i]/3]===parent[p/3]
  if(r2<r1[i]){
   if(!same){b[i]=r1[i];other[i]=nearest[i]}
   r1[i]=r2;nearest[i]=p
  }else if(!same){b[i]=r2;other[i]=p}
 }
 /** Cut a gap across the perpendicular bisector of the two nearest
  * samples from distinct components. Width is their nominal free space
  * minus the particle diameter, limited to a single pitch. */
 separate(){
  const {net:{spec:{pitch}},nearest,other,r1,r2,cap,position:x}=this
  for(let i=0;i<cap.length;i++){
   if(r2[i]===Infinity)continue
   const a=nearest[i],b=other[i]
   const d=Math.sqrt((x[a]-x[b])**2+(x[a+1]-x[b+1])**2+(x[a+2]-x[b+2])**2)/pitch
   cap[i]=.5*((r2[i]-r1[i])*1.87**2/d-Math.min(1,d-1))
  }
 }
}
