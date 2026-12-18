import * as T from 'three'
import {surface} from './cad.ts'
import {VolumeView} from './volume.ts'
import {TankView} from './tank.ts'
import {gridRange,type Scalar,type FieldFrame,type Grid} from '../experiments/fields.ts'
import {clamp} from '../math/linear.ts'

const ramps={sequential:['#172c55','#245c88','#198b99','#57bfa6','#b0dc97','#f7f6b6'],
 diverging:['#314e9c','#4ba4c9','#eef0eb','#e4816f','#8f294b']}
export const ramp=(m:Scalar)=>m.key==='temperature'||m.key==='watts'?['#2248a2','#3265e3','#29c9e3','#69e7be','#d7fa76','#ffc65d','#ff6869','#e83066']:m.signed?ramps.diverging:ramps.sequential
export function colorAt(palette:T.Color[],alpha:number,to:T.Color){
 const u=clamp(alpha,0,1)*(palette.length-1),i=Math.min(palette.length-2,Math.floor(u))
 return to.copy(palette[i]).lerp(palette[i+1],u-i)
}
export type Legend={label:string;unit:string;lo:number;hi:number;colors:string[]}
export class FieldView{
 volume?:VolumeView
 tank?:TankView
 grid:Grid;group=new T.Group();geom=new T.BufferGeometry()
 plain=new T.MeshStandardMaterial({color:0xc7cbd0,roughness:.39,metalness:.34,side:T.DoubleSide,flatShading:true})
 paint=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false})
 wire=new T.LineBasicMaterial({color:0xe9ecf0,transparent:true,opacity:.7})
 panels=new Map<string,{mesh:T.Mesh;edges:T.LineSegments;root:T.Group}>()
 shaded?:T.Mesh;edges?:T.LineSegments;cloud?:T.InstancedMesh
 symbols=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xe9ecf0,toneMapped:false}))
 arrows?:T.InstancedMesh
 glyphs:T.BufferAttribute;xyz:T.BufferAttribute;rgb:T.BufferAttribute
 span:number;legend?:Legend
 constructor(g:Grid,parent:T.Object3D,span:number){
  this.grid=g;this.span=span
  parent.add(this.group)
  if(g.liquid)this.tank=new TankView(this.group,g.liquid)
  this.xyz=new T.BufferAttribute(new Float32Array(g.count*3),3).setUsage(T.DynamicDrawUsage)
  this.rgb=new T.BufferAttribute(new Float32Array(g.count*3),3).setUsage(T.DynamicDrawUsage)
  this.geom.setAttribute('position',this.xyz);this.geom.setAttribute('color',this.rgb)
  if(g.type==='surface'){
   if(g.overlay){
    for(const m of [this.plain,this.paint]){m.polygonOffset=true;m.polygonOffsetFactor=-3;m.polygonOffsetUnits=-4}
   }
   if(!g.faces)throw Error('Missing grid boundary')
   if(g.skin){
    this.geom.setAttribute('uv',new T.Float32BufferAttribute(g.skin.uv,2))
    this.plain.dispose();this.plain=surface('carbon',0x595f69);this.plain.side=T.DoubleSide
   }
   this.geom.setIndex(g.faces)
   const s=this.shaded=new T.Mesh(this.geom,this.plain)
   if(g.skin)s.userData.part=g.skin.part
   s.castShadow=s.receiveShadow=true
   const pairs=new Set<string>(),segments:number[]=[]
   const links=(i:number,j:number)=>{
    const key=Math.min(i,j)+'/'+Math.max(i,j)
    if(!pairs.has(key)){pairs.add(key);segments.push(i,j)}
   }
   for(let i=0;i<g.faces.length;i+=3)for(let j=0;j<3;j++)links(g.faces[i+j],g.faces[i+(j+1)%3])
   if(g.tets)for(let i=0;i<g.tets.length;i+=4)for(let j=0;j<4;j++)for(let k=j+1;k<4;k++)links(g.tets[i+j],g.tets[i+k])
   const edges=new T.BufferGeometry();edges.setAttribute('position',this.xyz);edges.setIndex(segments)
   this.edges=new T.LineSegments(edges,this.wire);this.edges.frustumCulled=false
   if(g.panels){
    this.geom.dispose();edges.dispose()
    for(const panel of g.panels){
     const geom=new T.BufferGeometry(),index=g.faces.slice(panel.start,panel.start+panel.count)
     geom.setAttribute('position',this.xyz);geom.setAttribute('color',this.rgb);geom.setIndex(index)
     const mesh=new T.Mesh(geom,this.plain),lines=new T.BufferGeometry()
     mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.userData.part=panel.part
     pairs.clear();segments.length=0
     for(let i=0;i<index.length;i+=3)for(let j=0;j<3;j++)links(index[i+j],index[i+(j+1)%3])
     lines.setAttribute('position',this.xyz);lines.setIndex(segments.slice())
     const edge=new T.LineSegments(lines,this.wire);edge.frustumCulled=false
     const root=new T.Group();root.add(mesh,edge);this.group.add(root)
     this.panels.set(panel.part,{mesh,edges:edge,root})
    }
   }else this.group.add(s,this.edges)
  }else if(g.volume){
   this.volume=new VolumeView(g.volume,g.count,this.group)
  }else{
   const c=this.cloud=new T.InstancedMesh(new T.SphereGeometry(g.radius??span*.006,g.count>2048?6:16,g.count>2048?4:8),new T.MeshBasicMaterial({toneMapped:false}),g.count)
   c.instanceMatrix.setUsage(T.DynamicDrawUsage);c.frustumCulled=false
   if(g.type==='probes'){c.material.depthTest=false;c.material.depthWrite=false;c.material.transparent=true;c.renderOrder=8}
   c.castShadow=g.type!=='probes';this.group.add(c)
  }
  this.glyphs=new T.BufferAttribute(new Float32Array(18*g.count),3).setUsage(T.DynamicDrawUsage)
  this.symbols.geometry.setAttribute('position',this.glyphs);this.symbols.frustumCulled=false
  if(g.type==='probes'||g.volume){
   this.symbols.material.depthTest=false;this.symbols.material.transparent=true;this.symbols.renderOrder=10
   const profile=[[0,0],[.026,0],[.026,.73],[.088,.73],[0,1]].map(([x,y])=>new T.Vector2(x,y))
   const arrow=this.arrows=new T.InstancedMesh(new T.LatheGeometry(profile,12),new T.MeshBasicMaterial({toneMapped:false,transparent:true,opacity:.96,depthTest:false,depthWrite:false}),g.count)
   arrow.instanceMatrix.setUsage(T.DynamicDrawUsage);arrow.frustumCulled=false;arrow.renderOrder=10
   this.group.add(arrow)
  }
  this.group.add(this.symbols)
 }
 dispose(){
  this.cloud?.dispose();this.arrows?.dispose();this.volume?.tiles.dispose()
  this.plain.map?.dispose()
  for(const m of [this.plain,this.paint,this.wire])m.dispose()
 }
 update(f:FieldFrame,mode:string){
  const g=this.grid,v=g.glyphs?.find(v=>'glyph:'+v.key===mode)
  const magnitude=v&&!v.axes?new Float64Array(g.count):undefined
  if(magnitude&&v){
   const a=f.vectors![v.key]
   for(let i=0;i<g.count;i++)magnitude[i]=Math.hypot(a[3*i],a[3*i+1],a[3*i+2])
  }
  const m:Scalar|undefined=magnitude&&v?{key:v.key,label:v.label+'幅值',unit:v.unit??''}:
   g.scalars.find(m=>'field:'+m.key===mode)??(v?g.scalars[0]:undefined)
  this.group.visible=g.volume?!!m||!!v:(!g.overlay&&g.type!=='probes')||!!m||!!v||!!g.overlay&&mode==='mesh'
  this.legend=undefined
  if(!this.group.visible)return
  if(this.tank){
   this.tank.update(f,mode)
   if(mode==='path')this.legend=this.tank.optics.legend
   if(this.tank.water.visible||mode==='wet'){
    if(this.cloud)this.cloud.visible=false
    if(this.shaded)this.shaded.visible=false
    if(this.edges)this.edges.visible=false
    this.symbols.visible=false
    return
   }
  }
  this.xyz.set(f.x);this.xyz.needsUpdate=true
  const c=new T.Color(this.tank?0x53c8f0:0xebeef3),matrix=new T.Matrix4()
  if(m){
   const values=magnitude??f.scalars[m.key]
   const [lo,hi]=gridRange(m,values),pal=magnitude?['#5d85ed','#31caff','#51f8da','#caff66','#fff9b3']:ramp(m),colors=pal.map(t=>new T.Color(t))
   this.legend={label:m.label,unit:m.unit,lo:lo*(m.factor??1),hi:hi*(m.factor??1),colors:pal}
   const width=hi-lo
   for(let i=0;i<g.count;i++){
    colorAt(colors,width?((values[i]-lo)/width):(m.signed?.5:magnitude?.6:0),c)
    this.rgb.setXYZ(i,c.r,c.g,c.b)
    this.cloud?.setColorAt(i,c)
   }
   this.rgb.needsUpdate=true
  }
  this.volume?.paint(f,this.rgb,!!v)
  if(this.cloud){
   this.cloud.visible=!(this.arrows&&v)
   for(let i=0;i<g.count;i++){
    const hide=m?.domain&&(i<m.domain[0]||i>=m.domain[1])
    this.cloud.setMatrixAt(i,hide?matrix.makeScale(0,0,0):matrix.makeTranslation(f.x[3*i],f.x[3*i+1],f.x[3*i+2]))
    if(!m)this.cloud.setColorAt(i,c)
   }
   this.cloud.instanceMatrix.needsUpdate=true;this.cloud.instanceColor!.needsUpdate=true
   this.cloud.boundingSphere=null;this.cloud.boundingBox=null
  }
  if(this.shaded&&this.edges){
   if(g.skin&&!m&&mode!=='wire'){
    this.geom.computeVertexNormals()
   }
   this.shaded.material=m?this.paint:this.plain
   this.plain.transparent=mode==='xray'||mode==='mesh'
   this.plain.opacity=mode==='mesh'?.1:mode==='xray'?.27:1;this.plain.depthWrite=!this.plain.transparent
   this.shaded.visible=mode!=='wire'
   this.geom.computeBoundingSphere();this.geom.computeBoundingBox()
   this.edges.visible=mode==='mesh'||mode==='wire'
   this.edges.geometry.boundingBox=null;this.edges.geometry.boundingSphere=null
   for(const {mesh,edges} of this.panels.values()){
    mesh.material=this.shaded.material;mesh.visible=this.shaded.visible;edges.visible=this.edges.visible
    // Shared attributes span multiple disjoint parts. Bounds for selection
    // and ray rejection must refer to this part's indices alone.
    const g=mesh.geometry,box=g.boundingBox??new T.Box3(),p=new T.Vector3()
    box.makeEmpty()
    for(const idx of g.index!.array)box.expandByPoint(p.fromBufferAttribute(this.xyz,idx))
    g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(g.boundingSphere??new T.Sphere())
   }
  }
  if(this.arrows){
   const arrows=this.arrows
   arrows.visible=!!(magnitude&&v)
   if(magnitude&&v){
    let maxFlow=0
    if(this.volume)for(const m of magnitude)maxFlow=Math.max(maxFlow,m)
    const up=new T.Vector3(0,1,0),q=new T.Quaternion(),p=new T.Vector3(),d=new T.Vector3(),r=new T.Vector3()
    const a=f.vectors![v.key]
    let n=0
    for(let i=0;i<g.count;i++){
     if(this.volume&&!this.volume.included(i))continue
     const scale=this.volume?this.volume.spec.size[0]*.51/Math.max(1,this.volume.spec.dims[0]/12):this.span
     const length=this.volume&&maxFlow?scale*(this.volume.slice?.24:.14)*(magnitude[i]/maxFlow)**.25:scale*.16*Math.tanh(v.scale*magnitude[i])
     if(length<this.span*.00001)continue
     p.fromArray(f.x,3*i);this.volume?.place(p,i);d.fromArray(a,3*i).normalize()
     q.setFromUnitVectors(up,d)
     const thickness=this.volume?.slice?Math.min(1.5*length,scale*.226):clamp(length,scale*.055,scale*.112)
     matrix.compose(p,q,r.set(thickness,length,thickness))
     arrows.setMatrixAt(n,matrix);arrows.setColorAt(n++,c.fromBufferAttribute(this.rgb,i))
    }
    arrows.count=n;arrows.instanceMatrix.needsUpdate=true
    if(arrows.instanceColor)arrows.instanceColor.needsUpdate=true
   }
  }
  this.symbols.visible=!!v&&(!this.arrows||!!v.axes)
  if(v&&this.symbols.visible){
   const data=f.vectors![v.key],p=new T.Vector3(),d=p.clone(),head=p.clone(),wing=p.clone(),z=p.clone(),side=p.clone()
   let count=0
   const line=(a:T.Vector3,b:T.Vector3)=>{this.glyphs.setXYZ(count++,a.x,a.y,a.z);this.glyphs.setXYZ(count++,b.x,b.y,b.z)}
   const stride=Math.max(1,Math.ceil(g.count/400))
   for(let i=0;i<g.count;i+=stride){
    p.fromArray(f.x,3*i);d.fromArray(data,3*i)
    const length=d.length()
    if(length<1e-12)continue
    d.multiplyScalar((v.axes?v.scale:this.span*.08*Math.tanh(v.scale*length))/length)
    head.copy(p).add(d)
    if(v.axes){line(head,p.sub(d));continue}
    line(p,head)
    side.set(0,1,0)
    if(Math.abs(d.y)>.95*d.length())side.set(1,0,0)
    wing.crossVectors(d,side).normalize().multiplyScalar(.11*d.length())
    z.copy(head).addScaledVector(d,-.24);line(head,z.add(wing));line(head,z.addScaledVector(wing,-2))
   }
   this.glyphs.needsUpdate=true;this.symbols.geometry.setDrawRange(0,count)
  }
 }
}
