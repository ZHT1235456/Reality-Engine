import * as T from 'three'

type Member={object:T.Mesh;rig:RigPose}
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
 private poses:RigPose[]=[]
 private hidden:T.Mesh[]=[]
 private local=new T.Matrix4()
 private anchor:T.Vector3
 private radius:number
 /** Reflector oblique clipping can reject individual underwater objects.
  * Keep their original bounds visible to the renderer for that pass. */
 reflectionY?:number
 constructor(world:T.Group,meshes:T.Mesh[],anchor:T.Vector3,radius:number){
  this.anchor=anchor;this.radius=radius
  const families=new Map<string,T.Mesh[]>(),groups=new Map<T.Object3D,RigPose>()
  for(const mesh of meshes){
   if(Array.isArray(mesh.material)||mesh.material.transparent||mesh.children.length)continue
   const id=[mesh.geometry.id,mesh.material.id,mesh.castShadow,mesh.receiveShadow,mesh.renderOrder].join('/')
   const group=families.get(id)
   if(group)group.push(mesh)
   else families.set(id,[mesh])
  }
  for(const group of families.values()){
   if(group.length<2)continue
   const source=group[0]
   const batch=new T.InstancedMesh(source.geometry,source.material,group.length)
   batch.castShadow=source.castShadow;batch.receiveShadow=source.receiveShadow
   batch.renderOrder=source.renderOrder;batch.frustumCulled=false
   batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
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
    return {object,rig}
   })
   this.clusters.push({members,batch})
  }
  this.poses=[...groups.values()]
  this.root.visible=false
  if(this.clusters.length)world.add(this.root)
 }
 /** Local translation reduces 32-bit error on long runs. */
 present(render:()=>void){
  if(!this.clusters.length){render();return}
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
   for(const {members,batch} of this.clusters){
    let n=0
    for(const {object:o,rig} of members){
     if(!rig.show||!o.visible||o.geometry!==batch.geometry||o.material!==batch.material||Array.isArray(o.material)||o.material.transparent)continue
     if(o.matrixAutoUpdate)o.updateMatrix()
     m.multiplyMatrices(rig.local,o.matrix)
     const v=m.elements
     if(!(Math.abs(v[12])<=this.radius&&Math.abs(v[13])<=this.radius&&Math.abs(v[14])<=this.radius)||!instanceSafe(m))continue
     if(this.reflectionY!==undefined){
      if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere()
      const p=o.geometry.boundingSphere!.center
      if(p.x*v[1]+p.y*v[5]+p.z*v[9]+v[13]+a.y<this.reflectionY)continue
     }
     batch.setMatrixAt(n++,m)
     this.hidden.push(o);o.visible=false
    }
    batch.count=n;batch.visible=n>0
    if(n)batch.instanceMatrix.needsUpdate=true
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
  this.root.removeFromParent()
  for(const g of this.clusters)g.batch.dispose()
  this.root.clear()
 }
}
