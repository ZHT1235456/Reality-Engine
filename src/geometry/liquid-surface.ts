import type {V} from '../math/linear.ts'
export type VolumeDisplay={lo:V;size:V;pitch:number}
/** Convolve particle volumes, average surface crossings in each dual cell
 * and connect them around lattice edges. This optional visualization mesh
 * never enters a force, pressure or physical volume estimate. */
export class LiquidSurface{
 spec:VolumeDisplay;spacing:number;dims:V;origin:V
 field:Float32Array;drop:Float32Array;id:Int32Array
 xyz:Float32Array;normals:Float32Array;indices:Uint32Array
 vertices=0;length=0
 constructor(spec:VolumeDisplay){
  this.spec=spec
  const {pitch,size,lo}=spec
  const h=this.spacing=size[2]/Math.ceil(size[2]/pitch*(pitch>.038?2.6:1.55))
  const pad=Math.ceil(pitch*1.87/h)
  this.dims=size.map(d=>Math.round(d/h)+2*pad) as V
  this.origin=lo.map((x,i)=>x+.5*(size[i]-(this.dims[i]-1)*h)) as V
  const [nx,ny,nz]=this.dims,n=nx*ny*nz
  this.field=new Float32Array(n);this.drop=new Float32Array(n);this.id=new Int32Array(n)
  const cap=4*(nx*ny+nx*nz+ny*nz)
  this.xyz=new Float32Array(3*cap);this.normals=new Float32Array(3*cap);this.indices=new Uint32Array(6*cap)
 }
 splat(x:ArrayLike<number>){
  const {spacing:h,spec:{pitch:P,lo,size},dims:[nx,ny,nz],origin:o,field,drop}=this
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
  for(let k=0;k<nz;k++){
   const z=o[2]+h*k-lo[2],dz=Math.min(z,size[2]-z)
   for(let j=0;j<ny;j++){
    const y=o[1]+h*j-lo[1],dyz=Math.min(y,size[1]-y,dz)
    for(let i=0;i<nx;i++){
     const x=o[0]+h*i-lo[0],key=i+j*nx+k*nxy
     const wall=Math.min(x,size[0]-x,dyz)/P
     field[key]=wall<0?wall:Math.min(wall,Math.max(drop[key],field[key]-.5))
    }
   }
  }
 }
 update(x:ArrayLike<number>){
  this.splat(x)
  const {field:f,id,dims:[nx,ny,nz],spacing:h,origin:o}=this
  let p=this.xyz,t=this.indices,count=0,num=0
  const sy=nx,sz=nx*ny,s=[1,sy,sz],off=[0,1,sy,sy+1,sz,sz+1,sz+sy,sz+sy+1]
  for(let k=0;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
   const a=i+sy*j+sz*k,solid=f[a]>0
   if((f[a+1]>0)===solid&&(f[a+sy]>0)===solid&&(f[a+sy+1]>0)===solid&&
    (f[a+sz]>0)===solid&&(f[a+sz+1]>0)===solid&&(f[a+sz+sy]>0)===solid&&(f[a+sz+sy+1]>0)===solid)continue
   if(3*num>=p.length){
    this.xyz=new Float32Array(p.length*2);this.xyz.set(p);p=this.xyz
    this.normals=new Float32Array(p.length)
   }
   id[a]=num
   let x=0,y=0,z=0,n=0
   for(let u=0;u<7;u++){
    const left=f[a+off[u]]
    for(let d=0;d<3;d++){
     if((1<<d)&u)continue
     const right=f[a+off[u]+s[d]]
     if((left>0)===(right>0))continue
     const w=left/(left-right)
     x+=(u&1)+(d===0?w:0)
     y+=((u>>1)&1)+(d===1?w:0)
     z+=((u>>2)&1)+(d===2?w:0)
     n++
    }
   }
   p[3*num]=o[0]+(i+x/n)*h;p[3*num+1]=o[1]+(j+y/n)*h;p[3*num+2]=o[2]+(k+z/n)*h
   for(let d=0;d<3;d++){
    if((f[a+s[d]]>0)===solid)continue
    if(count+6>t.length){this.indices=new Uint32Array(t.length*2);this.indices.set(t);t=this.indices}
    const u=s[(d+(solid?1:2))%3],v=s[(d+(solid?2:1))%3]
    t[count++]=num;t[count++]=id[a-u];t[count++]=id[a-u-v]
    t[count++]=num;t[count++]=id[a-u-v];t[count++]=id[a-v]
   }
   num++
  }
  this.vertices=num;this.length=count
  const normal=this.normals
  normal.fill(0,0,num*3)
  for(let i=0;i<count;i+=3){
   const a=3*t[i],b=3*t[i+1],c=3*t[i+2]
   const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
   const X=p[c]-p[a],Y=p[c+1]-p[a+1],Z=p[c+2]-p[a+2]
   const u=y*Z-z*Y,v=z*X-x*Z,w=x*Y-y*X
   for(let j=i;j<i+3;j++){const q=3*t[j];normal[q]+=u;normal[q+1]+=v;normal[q+2]+=w}
  }
  for(let i=0;i<3*num;i+=3){
   const r=1/(Math.sqrt(normal[i]**2+normal[i+1]**2+normal[i+2]**2)||1)
   normal[i]*=r;normal[i+1]*=r;normal[i+2]*=r
  }
 }
}
