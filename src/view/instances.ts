import * as T from 'three'

type Member={object:T.Mesh;rig:RigPose;shape:T.BufferGeometry}
type Family={members:Member[];batch:T.InstancedMesh|T.BatchedMesh}
function homogeneous(m:T.Mesh){
 return [m.material instanceof T.Material?m.material.id:0,m.castShadow,m.receiveShadow,m.renderOrder].join('/')
}
function geometrySignature(g:T.BufferGeometry){
 return (+!!g.index)+':'+Object.keys(g.attributes).sort().map(k=>{
  const a=g.getAttribute(k)
  return [k,a.array.constructor.name,a.itemSize,a.normalized].join('/')
 }).join(',')
}
function pack(items:T.Mesh[]){
 const source=items[0],geos=new Set(items.map(o=>o.geometry))
 if(geos.size===1)return new T.InstancedMesh(source.geometry,source.material,items.length)
 let verts=0,index=0
 for(const g of geos){
  verts+=g.getAttribute('position').count
  index+=g.index?.count??0
 }
 const b=new T.BatchedMesh(items.length,verts,index,source.material as T.Material)
 const ids=new Map<T.BufferGeometry,number>()
 // Preserve each stock in its own local frame, including UVs and the
 // machining frame. Per-draw culling uses each shape's own bounds.
 for(const g of geos)ids.set(g,b.addGeometry(g))
 for(const item of items)b.addInstance(ids.get(item.geometry)!)
 b.sortObjects=false
 return b
}
type RigPose={parents:T.Object3D[];local:T.Matrix4;show:boolean}
type Cluster={members:Member[];batch:T.InstancedMesh}

/** InstancedMesh applies an inverse-transpose using lengths of the three
 * columns. Sheared or reflected transforms must take the direct path. */
export function instanceSafe(m:T.Matrix4){
 const v=m.elements
 const [a,b,c,,d,e,f,,g,h,i]=v
 const u=a*a+b*b+c*c,w=d*d+e*e+f*f,q=g*g+h*h+i*i
 const ab=a*d+b*e+c*f,bc=d*g+e*h+f*i,ca=g*a+h*b+i*c
 return u>1e-14&&w>1e-14&&q>1e-14&&ab*ab<1e-16*u*w&&bc*bc<1e-16*w*q&&ca*ca<1e-16*q*u&&
  a*(e*i-f*h)+b*(f*g-d*i)+c*(d*h-e*g)>0
}

/** Active only during the synchronous live drawing call. The source mesh
 * hierarchy stays the sole authority for picking, measurements, material
 * changes, export, static film output and assembly inspection. */
export class Instances{
 readonly root=new T.Group()
 readonly clusters:Cluster[]=[]
 readonly families:Family[]=[]
 private multiOn=false
 private prepare?:(()=>void)
 get available(){return !!this.prepare||!!this.families.length}
 get multi(){return this.multiOn}
 set multi(flag:boolean){
  if(flag&&this.prepare){this.prepare();this.prepare=undefined}
  this.multiOn=flag&&this.families.length>0
 }
 get active():Family[]{return this.multi&&this.families.length?this.families:this.clusters}
 private poses:RigPose[]=[]
 private hidden:T.Mesh[]=[]
 private local=new T.Matrix4()
 private anchor:T.Vector3
 private radius:number
 /** Reflector oblique clipping can reject individual underwater objects.
  * Keep their original bounds visible to the renderer for that pass. */
 reflectionY?:number
 constructor(world:T.Group,meshes:T.Mesh[],anchor:T.Vector3,radius:number,multi=false){
  this.anchor=anchor;this.radius=radius
  const joint=new Map<string,T.Mesh[]>()
  const families=new Map<string,T.Mesh[]>(),groups=new Map<T.Object3D,RigPose>()
  for(const mesh of meshes){
   if(Array.isArray(mesh.material)||mesh.material.transparent||mesh.children.length)continue
   const signature=homogeneous(mesh),id=mesh.geometry.id+'/'+signature,g=mesh.geometry
   if(multi&&g.drawRange.start===0&&g.drawRange.count===Infinity&&
    Object.values(g.attributes).every(a=>a instanceof T.BufferAttribute&&a.usage===T.StaticDrawUsage)){
    const key=signature+'@'+geometrySignature(g)
    const group=joint.get(key)
    if(group)group.push(mesh)
    else joint.set(key,[mesh])
   }
   const group=families.get(id)
   if(group)group.push(mesh)
   else families.set(id,[mesh])
  }
  const build=(bank:Map<string,T.Mesh[]>)=>{
   for(const group of bank.values()){
   if(group.length<2)continue
   const source=group[0]
   const batch=pack(group)
   batch.castShadow=source.castShadow;batch.receiveShadow=source.receiveShadow
   batch.renderOrder=source.renderOrder;batch.frustumCulled=false
   if(batch instanceof T.InstancedMesh)batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
   batch.visible=false
   this.root.add(batch)
   const members=group.map(object=>{
    const parent=object.parent!
    let rig=groups.get(parent)
    if(!rig){
     const parents=[]
     for(let node:T.Object3D|null=parent;node!==world;node=node.parent){
      if(!node)throw Error('装配批次的上级节点已移除')
      parents.unshift(node)
     }
     rig={parents,local:new T.Matrix4(),show:false}
     groups.set(parent,rig)
    }
    return {object,rig,shape:object.geometry}
   })
   if(bank===joint)this.families.push({members,batch})
   else if(batch instanceof T.InstancedMesh)this.clusters.push({members,batch})
  }
   this.poses=[...groups.values()]
  }
  build(families)
  if(multi&&[...joint.values()].some(g=>g.length>1))this.prepare=()=>build(joint)
  this.root.visible=false
  if(this.active.length||this.available)world.add(this.root)
 }
 /** Local translation reduces 32-bit error on long runs. */
 present(render:()=>void){
  const active=this.active
  if(!active.length){render();return}
  const a=this.anchor,m=this.local
  try{
   this.root.position.copy(a)
   for(const rig of this.poses){
    rig.local.makeTranslation(-a.x,-a.y,-a.z)
    rig.show=true
    for(const p of rig.parents){
     if(!p.visible){rig.show=false;break}
     if(p.matrixAutoUpdate)p.updateMatrix()
     rig.local.multiply(p.matrix)
    }
   }
   if(this.families.length){
    const skip=active===this.families?this.clusters:this.families
    for(const f of skip)f.batch.visible=false
   }
   for(const {members,batch} of active){
    let n=0
    const combined=batch instanceof T.BatchedMesh
    for(let k=0;k<members.length;k++){
     const {object:o,rig,shape}=members[k]
     if(combined)batch.setVisibleAt(k,false)
     if(!rig.show||!o.visible||o.geometry!==shape||o.material!==batch.material||Array.isArray(o.material)||o.material.transparent)continue
     if(o.matrixAutoUpdate)o.updateMatrix()
     m.multiplyMatrices(rig.local,o.matrix)
     const v=m.elements
     if(!(Math.abs(v[12])<=this.radius&&Math.abs(v[13])<=this.radius&&Math.abs(v[14])<=this.radius)||!instanceSafe(m))continue
     if(!combined&&this.reflectionY!==undefined){
      if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere()
      const p=o.geometry.boundingSphere!.center
      if(p.x*v[1]+p.y*v[5]+p.z*v[9]+v[13]+a.y<this.reflectionY)continue
     }
     if(combined)batch.setVisibleAt(k,true)
     batch.setMatrixAt(combined?k:n,m);n++
     this.hidden.push(o);o.visible=false
    }
    batch.visible=n>0
    if(!combined){batch.count=n;if(n)batch.instanceMatrix.needsUpdate=true}
   }
   this.root.visible=true
   render()
  }finally{
   this.root.visible=false
   for(const mesh of this.hidden)mesh.visible=true
   this.hidden.length=0
  }
 }
 dispose(){
  this.prepare=undefined
  this.root.removeFromParent()
  for(const g of [...this.clusters,...this.families])g.batch.dispose()
  this.root.clear()
 }
}
