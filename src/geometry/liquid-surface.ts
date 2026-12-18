import type {ParticleSupport} from './particle-support.ts'
import type {V} from '../math/linear.ts'
export type VolumeDisplay={lo:V;size:V;pitch:number;plic?:V;capillary?:{nx:number;nz:number;rho:number;temperature:number;column?:boolean};gate?:{x:number;tip:number}}
export interface WaterSurface{
 spec:VolumeDisplay;xyz:Float32Array;normals:Float32Array;indices:Uint32Array;drawIndices:Uint32Array
 vertices:number;drawVertices:number;length:number
 wall(index:number):number
}
/** Optional derivatives for a bounded isosurface fit. All geometric
 * wall constraints are imposed before differentiating the free axes. */
export interface EdgeSensitivity{
 begin:(vertex:number)=>void
 edge:(vertex:number,d:number,i:number,j:number,k:number,scale:number,w:number,at:number,inc:number)=>void
 end:(vertex:number,count:number)=>void
}
/** Twice signed area in the outward-oriented tangent plane. Work on the
 * stored FP32 vertices with FP64 differences, exactly as in the Rust kernel. */
function turn(p:Float32Array,i:number,j:number,k:number,u:number,v:number){
 const a=3*i,b=3*j,c=3*k
 return (p[b+u]-p[a+u])*(p[c+v]-p[a+v])-(p[b+v]-p[a+v])*(p[c+u]-p[a+u])
}
/** Convolve particle volumes, average surface crossings in each dual cell
 * and connect them around lattice edges. This optional visualization mesh
 * never enters a force, pressure or physical volume estimate. */
export class LiquidSurface{
 spec:VolumeDisplay;spacing:number;dims:V;origin:V
 field:Float32Array;drop:Float32Array;id:Int32Array
 xyz:Float32Array;normals:Float32Array;indices:Uint32Array
 /** Geometric triangles stay welded. A second index stream splits the
  * optical normal on intersections between glass and a free surface. */
 drawIndices:Uint32Array
 /** Signed one-based normal axis for each quad, zero on the free surface. */
 planes:Int8Array
 private copies:Int32Array
 readonly pad:number
 vertices=0;length=0;drawVertices=0
 wall(index:number){return this.planes[Math.floor(index/6)]}
 constructor(spec:VolumeDisplay){
  this.spec=spec
  const {pitch,size,lo}=spec
  const h=this.spacing=size[2]/Math.ceil(size[2]/pitch*(pitch>.038?2.6:1.55))
  const pad=this.pad=Math.ceil(pitch*1.87/h)
  this.dims=size.map(d=>Math.round(d/h)+2*pad) as V
  this.origin=lo.map((x,i)=>x+.5*(size[i]-(this.dims[i]-1)*h)) as V
  const [nx,ny,nz]=this.dims,n=nx*ny*nz
  this.field=new Float32Array(n);this.drop=new Float32Array(n);this.id=new Int32Array(n)
  const cap=4*(nx*ny+nx*nz+ny*nz)
  this.xyz=new Float32Array(3*cap);this.normals=new Float32Array(3*cap);this.indices=new Uint32Array(6*cap);this.drawIndices=new Uint32Array(6*cap)
  this.planes=new Int8Array(cap);this.copies=new Int32Array(3*cap)
 }
 splat(x:ArrayLike<number>,keepMass=false,components?:ParticleSupport){
  const {spacing:h,spec:{pitch:P},dims:[nx,ny,nz],origin:o,field,drop}=this
  field.fill(0);drop.fill(-.5)
  const radius=1.87*P/h,inv=1/(radius*radius),factor=315/(64*Math.PI*1.87**3),nxy=nx*ny
  for(let i=0;i<x.length;i+=3){
   const a=(x[i]-o[0])/h,b=(x[i+1]-o[1])/h,c=(x[i+2]-o[2])/h
   const i0=Math.max(0,Math.ceil(a-radius)),i1=Math.min(nx-1,Math.floor(a+radius))
   const j0=Math.max(0,Math.ceil(b-radius)),j1=Math.min(ny-1,Math.floor(b+radius))
   const k0=Math.max(0,Math.ceil(c-radius)),k1=Math.min(nz-1,Math.floor(c+radius))
   for(let k=k0;k<=k1;k++)for(let j=j0;j<=j1;j++){
    const yz=inv*((k-c)**2+(j-b)**2),base=k*nxy+j*nx
    if(yz>=1)continue
    for(let u=i0;u<=i1;u++){
     const r2=yz+inv*(u-a)**2,t=1-r2
     if(t<=0)continue
     const key=base+u
     if(components)components.add(key,i,r2)
     field[key]+=factor*t*t*t
     drop[key]=Math.max(drop[key],.22-2.96*r2)
    }
   }
  }
  // A wall-clipped kernel loses mass. Reflect the missing samples on a
  // cell-centered lattice, extending one axis at a time for corners.
  const pad=Math.ceil(radius)
  for(let q=0;q<3;q++){
   const s=[1,nx,nxy],a=s[q],A=(q+1)%3,B=(q+2)%3,n=this.dims
   for(let k=0;k<n[B];k++)for(let j=0;j<n[A];j++){
    const off=k*s[B]+j*s[A]
    for(let i=0;i<pad;i++){
     field[off+(pad+i)*a]+=field[off+(pad-1-i)*a]
     field[off+(n[q]-pad-1-i)*a]+=field[off+(n[q]-pad+i)*a]
    }
   }
  }
  if(keepMass)return
  // Keep density and the wall as independent implicit functions. Mixing
  // them into a single sampled minimum would round the contact line and
  // bias the position of the liquid-air interface at the first wet sample.
  for(let k=0;k<nz;k++)for(let j=0;j<ny;j++){
   const base=k*nxy+j*nx
   if(k<pad||k>=nz-pad||j<pad||j>=ny-pad){field.fill(-.5,base,base+nx);continue}
   field.fill(-.5,base,base+pad);field.fill(-.5,base+nx-pad,base+nx)
   for(let a=base+pad;a<base+nx-pad;a++)field[a]=Math.max(drop[a],field[a]-.5)
  }
 }
 update(x:ArrayLike<number>){
  this.splat(x)
  this.extract();this.shade()
 }
 protected extract(fit?:EdgeSensitivity){
  const {field:f,id,dims:[nx,ny,nz],spacing:h,origin:o,spec:{lo,size}}=this
  let p=this.xyz,t=this.indices,count=0,num=0
  const sy=nx,sz=nx*ny,s=[1,sy,sz],off=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
  const low=this.pad-1,xmax=nx-this.pad-1,ymax=ny-this.pad-1,zmax=nz-this.pad-1
  for(let k=low;k<=zmax;k++)for(let j=low;j<=ymax;j++)for(let i=low;i<=xmax;i++){
   const a=i+sy*j+sz*k,solid=f[a]>0
   if((f[a+1]>0)===solid&&(f[a+sy]>0)===solid&&(f[a+sy+1]>0)===solid&&
    (f[a+sz]>0)===solid&&(f[a+sz+1]>0)===solid&&(f[a+sz+sy]>0)===solid&&(f[a+sz+sy+1]>0)===solid)continue
   if(3*num>=p.length)p=this.grow()
   id[a]=num
   fit?.begin(num)
   const mx=i===low||i===xmax,my=j===low||j===ymax,mz=k===low||k===zmax
   const mask=Number(mx)+2*Number(my)+4*Number(mz)
   // A dual cell becomes active only when at least one inner sample is
   // wet. On a boundary cell solve its plane constraints exactly and use
   // only genuine liquid-air crossings for the tangential coordinates.
   let x=0,y=0,z=0,n=0
   for(let u=0;u<7;u++){
    const left=f[a+off[u]]
    for(let d=0;d<3;d++){
     if((1<<d)&(u|mask))continue
     const right=f[a+off[u]+s[d]]
     if((left>0)===(right>0))continue
     const w=left/(left-right)
     if(fit)fit.edge(num,d,i+(u&1),j+((u>>1)&1),k+((u>>2)&1),h/(left-right),w,a+off[u],s[d])
     x+=(u&1)+(d===0?w:0)
     y+=((u>>1)&1)+(d===1?w:0)
     z+=((u>>2)&1)+(d===2?w:0)
     n++
    }
   }
   fit?.end(num,n)
   p[3*num]=mx?lo[0]+(i===low?0:size[0]):o[0]+(i+(n?x/n:.5))*h
   p[3*num+1]=my?lo[1]+(j===low?0:size[1]):o[1]+(j+(n?y/n:.5))*h
   p[3*num+2]=mz?lo[2]+(k===low?0:size[2]):o[2]+(k+(n?z/n:.5))*h
   for(let d=0;d<3;d++){
    if((f[a+s[d]]>0)===solid)continue
    if(count+6>t.length){
     this.indices=new Uint32Array(t.length*2);this.indices.set(t);t=this.indices
     this.drawIndices=new Uint32Array(t.length)
     const next=new Int8Array(t.length/6);next.set(this.planes);this.planes=next
    }
    this.planes[count/6]=mask&(1<<d)?(solid?d+1:-d-1):0
    const u=(d+(solid?1:2))%3,v=(d+(solid?2:1))%3
    const b=id[a-s[u]],c=id[a-s[u]-s[v]],e=id[a-s[v]]
    // A wet patch may be concave. Its four dual vertices lie in successive
    // quadrants about the crossed edge, so the other diagonal is internal
    // whenever either triangle on the default diagonal turns backwards.
    if((mask&(1<<d))&&(turn(p,num,b,c,u,v)<=0||turn(p,num,c,e,u,v)<=0)){
     t[count++]=b;t[count++]=c;t[count++]=e
     t[count++]=b;t[count++]=e;t[count++]=num
    }else{
     t[count++]=num;t[count++]=b;t[count++]=c
     t[count++]=num;t[count++]=c;t[count++]=e
    }
   }
   num++
  }
  this.vertices=num;this.length=count
 }
 protected accept(mesh:Pick<LiquidSurface,'vertices'|'length'|'xyz'|'indices'|'planes'|'field'>){
  while(this.xyz.length<mesh.vertices*3)this.grow()
  if(this.indices.length<mesh.length){
   this.indices=new Uint32Array(mesh.length)
   this.drawIndices=new Uint32Array(mesh.length)
   this.planes=new Int8Array(mesh.length/6)
  }
  this.vertices=mesh.vertices
  this.length=mesh.length
  this.field.set(mesh.field)
  this.xyz.set(mesh.xyz.subarray(0,mesh.vertices*3))
  this.indices.set(mesh.indices.subarray(0,mesh.length))
  this.planes.set(mesh.planes.subarray(0,mesh.length/6))
 }
 private grow(){
  const p=new Float32Array(this.xyz.length*2);p.set(this.xyz);this.xyz=p
  this.normals=new Float32Array(p.length);this.copies=new Int32Array(p.length)
  return p
 }
 protected shade(){
  const {vertices:num,length:count,indices:t,drawIndices:draw,planes}=this
  // At most three independent wall normals per geometric vertex.
  while(this.xyz.length<12*num)this.grow()
  const {xyz:p,normals:normal,copies}=this
  normal.fill(0,0,num*3);copies.fill(-1,0,num*3)
  let end=num
  for(let i=0;i<count;i+=6){
   const plane=planes[i/6]
   if(plane){
    const axis=Math.abs(plane)-1
    for(let j=i;j<i+6;j++){
     const a=3*t[j],key=a+axis
     if(copies[key]<0){
      copies[key]=end
      const b=3*end++
      p[b]=p[a];p[b+1]=p[a+1];p[b+2]=p[a+2]
      normal[b]=normal[b+1]=normal[b+2]=0
      normal[b+axis]=Math.sign(plane)
     }
     draw[j]=copies[key]
    }
    continue
   }
   for(let j=i;j<i+6;j+=3){
    const a=3*t[j],b=3*t[j+1],c=3*t[j+2]
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const X=p[c]-p[a],Y=p[c+1]-p[a+1],Z=p[c+2]-p[a+2]
    const u=y*Z-z*Y,v=z*X-x*Z,w=x*Y-y*X
    for(let k=j;k<j+3;k++){draw[k]=t[k];const q=3*t[k];normal[q]+=u;normal[q+1]+=v;normal[q+2]+=w}
   }
  }
  this.drawVertices=end
  for(let i=0;i<3*num;i+=3){
   const r=1/(Math.sqrt(normal[i]**2+normal[i+1]**2+normal[i+2]**2)||1)
   normal[i]*=r;normal[i+1]*=r;normal[i+2]*=r
  }
 }
}
