import type {VolumeDisplay,WaterSurface} from './liquid-surface.ts'

/** A conforming liquid boundary. Top triangles use the same eliminated
 * cell centres as the variational model. The sides share contact points
 * geometrically, with separate shading normals at the solid boundary. */
export class MeniscusSurface implements WaterSurface{
 readonly spec:VolumeDisplay
 readonly vertices:number
 readonly drawVertices:number
 readonly length:number
 readonly xyz:Float32Array
 readonly normals:Float32Array
 readonly indices:Uint32Array
 readonly drawIndices:Uint32Array
 readonly top:number
 readonly nx:number
 readonly nz:number
 private patch:Int8Array
 private rim:number[]=[]
 private topEnd:number
 private copy:Uint32Array
 constructor(spec:VolumeDisplay){
  this.spec=spec
  if(!spec.capillary)throw Error('Missing capillary description')
  const {nx,nz}=spec.capillary
  this.nx=nx;this.nz=nz
  const top=this.top=(nx+1)*(nz+1)+nx*nz
  const faces:number[]=[],wall:number[]=[]
  let m=(nx+1)*(nz+1)
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
   const a=i*(nz+1)+j,b=a+nz+1
   faces.push(b,a,m,b+1,b,m,a+1,b+1,m,a,a+1,m)
   wall.push(0,0,0,0);m++
  }
  this.topEnd=faces.length
  const sides:number[]=[],rim=this.rim
  const edge=(i:number,j:number,normal:number)=>{rim.push(i*(nz+1)+j);sides.push(normal)}
  for(let i=0;i<nx;i++)edge(i,0,-3)
  for(let j=0;j<nz;j++)edge(nx,j,1)
  for(let i=nx;i>0;i--)edge(i,nz,3)
  for(let j=nz;j>0;j--)edge(0,j,-1)
  const center=top+rim.length
  for(let i=0;i<rim.length;i++){
   const j=(i+1)%rim.length
   faces.push(rim[i],rim[j],top+j,rim[i],top+j,top+i,top+i,top+j,center)
   wall.push(sides[i],sides[i],-2)
  }
  this.length=faces.length;this.indices=Uint32Array.from(faces);this.patch=Int8Array.from(wall)
  this.vertices=center+1
  const copies:number[]=[],variants=new Map<number,number>()
  this.drawIndices=this.indices.map((a,i)=>{
   const side=this.wall(i)
   if(!side||side===-2)return a
   const tag=a*8+4+side
   if(!variants.has(tag)){variants.set(tag,this.vertices+copies.length);copies.push(a)}
   return variants.get(tag)!
  })
  this.drawVertices=this.vertices+copies.length
  this.copy=Uint32Array.from(copies)
  const p=this.xyz=new Float32Array(3*this.drawVertices)
  const normal=this.normals=new Float32Array(p.length)
  for(let i=top;i<this.vertices;i++)normal[3*i+1]=-1
  for(const [key,i] of variants){
   const d=key%8-4
   normal[3*i+Math.abs(d)-1]=Math.sign(d)
  }
  const {lo,size}=spec
  p[3*center]=lo[0]+size[0]*.5;p[3*center+1]=lo[1];p[3*center+2]=lo[2]+size[2]*.5
 }
 wall(i:number){return this.patch[Math.floor(i/3)]}
 /** Uniform extrusion of a conservative line in the 2D channel. */
 columns(h:ArrayLike<number>){
  const {nx,nz,spec:{lo,size}}=this
  if(nz!==1||h.length!==nx+1||!this.spec.capillary?.column)throw Error('Invalid wave profile')
  const a=this.xyz
  const emit=(id:number,x:number,y:number,z:number)=>{
   a[3*id]=lo[0]+x*size[0]/nx;a[3*id+1]=lo[1]+y;a[3*id+2]=lo[2]+z*size[2]
  }
  for(let i=0;i<=nx;i++){
   emit(2*i,i,h[i],0);emit(2*i+1,i,h[i],1)
   if(i<nx)emit(2*(nx+1)+i,i+.5,.5*(h[i]+h[i+1]),.5)
  }
  this.update(a.subarray(0,3*this.top))
 }
 update(x:ArrayLike<number>){
  if(x.length!==3*this.top)throw Error('Invalid capillary field size')
  const {xyz:p,top,normals:n,rim,spec:{lo},indices}=this
  p.set(x)
  for(let i=0;i<rim.length;i++){
   const a=3*rim[i],b=3*(top+i)
   p[b]=p[a];p[b+1]=lo[1];p[b+2]=p[a+2]
  }
  for(let i=0;i<this.copy.length;i++){
   const a=3*this.copy[i],b=3*(this.vertices+i)
   p[b]=p[a];p[b+1]=p[a+1];p[b+2]=p[a+2]
  }
  n.fill(0,0,3*top)
  for(let i=0;i<this.topEnd;i+=3){
   const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2]
   const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
   const X=p[c]-p[a],Y=p[c+1]-p[a+1],Z=p[c+2]-p[a+2]
   const nx=y*Z-z*Y,ny=z*X-x*Z,nz=x*Y-y*X
   for(let k=i;k<i+3;k++){
    const j=3*indices[k];n[j]+=nx;n[j+1]+=ny;n[j+2]+=nz
   }
  }
  for(let i=0;i<3*top;i+=3){
   const r=1/Math.hypot(n[i],n[i+1],n[i+2])
   n[i]*=r;n[i+1]*=r;n[i+2]*=r
  }
 }
 /** Interpolate the energy triangles at a tank-local (x,z) location. */
 height(x:number,z:number){
  const {xyz:p,nx,nz,spec:{lo}}=this
  const atX=x+lo[0],atZ=z+lo[2]
  const stride=(nz+1)*3
  let i=0,j=nx
  while(i+1<j){
   const k=(i+j)>>1
   if(p[k*stride]<atX)i=k
   else j=k
  }
  let a=0,b=nz
  while(a+1<b){
   const k=(a+b)>>1
   if(p[k*3+2]<atZ)a=k
   else b=k
  }
  const off=i*stride+3*a
  const dx=Math.max(0,Math.min(1,(atX-p[off])/(p[off+stride]-p[off])))-.5
  const dz=Math.max(0,Math.min(1,(atZ-p[off+2])/(p[off+5]-p[off+2])))-.5
  const u=p[off+1],v=p[off+stride+1],w=p[off+stride+4],q=p[off+4]
  const slopeX=Math.abs(dx)>Math.abs(dz)?.5*(v+w-u-q):dz>0?w-q:v-u
  const slopeZ=Math.abs(dx)>Math.abs(dz)?dx>0?w-v:q-u:.5*(w+q-u-v)
  return .25*(u+v+w+q)+dx*slopeX+dz*slopeZ-lo[1]
 }
}
