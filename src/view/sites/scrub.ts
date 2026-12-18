import * as T from 'three'
import {type V,sub,cross,add,plus,unit,Y,scale} from '../../math/linear.ts'
import {type TerrainSpec,terrainHeight} from '../../environment/terrain.ts'
import {relief} from '../../environment/relief.ts'
import {noiseSource} from './construction.ts'

type Samples={p:V;size:V;color:number;heading:number}[]

/** Shared clumps and small inclusions. All transforms are world fixed and
 * also available to the independent renderer. Large rocks live in the
 * dynamics scene and are deliberately excluded here. */
function instances(parent:T.Object3D,name:string,g:T.BufferGeometry,s:Samples,mat:T.Material){
 const o=new T.InstancedMesh(g,mat,s.length)
 const quat=new T.Quaternion(),a=new T.Vector3(),b=new T.Vector3(),m=new T.Matrix4(),tint=new T.Color()
 for(const [i,{p,size,color,heading}] of s.entries()){
  m.compose(a.set(...p),quat.setFromAxisAngle(T.Object3D.DEFAULT_UP,heading),b.set(...size))
  o.setMatrixAt(i,m);o.setColorAt(i,tint.setHex(color))
 }
 o.name=name;o.castShadow=o.receiveShadow=true
 parent.add(o)
}

function flake(k:number){
 const g=new T.IcosahedronGeometry(1,k%2),p=g.getAttribute('position'),c:number[]=[]
 for(let j=0;j<p.count;j++){
  const x=p.getX(j),y=p.getY(j),z=p.getZ(j)
  const r=1+.46*relief(1+x+y,z-y,201+k)
  p.setXYZ(j,r*x+y*.32,Math.min(.68,r*y),z*r)
  const h=.78+.21*y
  c.push(h,h,h*.95)
 }
 g.computeVertexNormals()
 g.setAttribute('color',new T.Float32BufferAttribute(c,3))
 return g
}

/** Woody fork, paired narrow leaves and dry seed heads. Construct every
 * surface twice with opposite normals, or once with a two-sided finish. */
function bush(rng:()=>number){
 const p:number[]=[],c:number[]=[],idx:number[]=[]
 const vertex=(v:V,rgb:V)=>{p.push(...v);c.push(...rgb)}
 const direction=(a:number,y:number):V=>[Math.cos(a),y,Math.sin(a)]
 function stalk(a:V,b:V,r:number){
  const d=unit(sub(b,a)),e=unit(cross(d,Y)),f=cross(d,e)
  const k=p.length/3
  for(let i=0;i<3;i++){
   const angle=Math.PI*2*i/3,s=plus(scale(e,Math.cos(angle)),f,Math.sin(angle))
   vertex(plus(a,s,r),[.12,.061,.028]);vertex(plus(b,s,r*.53),[.36,.23,.11])
   const j=k+i*2,h=k+(i+1)%3*2
   idx.push(j,h,j+1,j+1,h,h+1)
  }
 }
 function blade(x:V,a:number,len:number,y:number,f:number){
  const q=direction(a,y),side=scale(direction(a+1.57,0),.17*len)
  const b=plus(x,q,.42*len),tip=plus(x,q,len),k=p.length/3
  const L:V=[.43*f,.5*f,.23*f]
  vertex(x,scale(L,.55))
  vertex(plus(b,side,-1),L)
  vertex(plus(b,Y,len*.061),scale(L,.84))
  vertex(add(b,side),L)
  vertex(tip,[.78*f,.79*f,.45*f])
  idx.push(k,k+1,k+2,k+1,k+4,k+2,k,k+2,k+3,k+2,k+4,k+3)
 }
 const phase=2*Math.PI*rng()
 for(let i=0;i<9;i++){
  const a=phase+2.39996*i,len=.35+.56*rng(),y=.42+1.48*rng()
  const foot=scale(direction(a,0),.05),joint=plus(foot,direction(a,y),len*.41)
  stalk(foot,joint,.026)
  for(const side of [-1,1]){
   const angle=a+side*(.18+.53*rng())
   const end=plus(joint,direction(angle, .33+.85*rng()),len*(.47+.23*rng()))
   stalk(joint,end,.014)
   const branch=sub(end,joint)
   for(let j=0;j<6;j++){
    const base=plus(joint,branch,.18+j*.154)
    const b=angle+(j%2===0?-1:1)*(.32+rng())
    blade(base,b,.11+.094*rng(),.24+1.4*rng(),.78+.55*rng())
   }
   if(rng()<.24){
    const bud=plus(end,Y,.104)
    stalk(end,bud,.009)
    const k=p.length/3
    vertex(plus(bud,Y,-.05),[.9,.63,.39])
    vertex(plus(bud,direction(angle,0),.023),[.91,.76,.47])
    vertex(plus(bud,Y,.034),[.96,.79,.56])
    vertex(plus(bud,direction(angle,0),-.023),[.88,.7,.43])
    idx.push(k,k+1,k+2,k,k+2,k+3)
   }
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('color',new T.Float32BufferAttribute(c,3))
 g.setIndex(idx);g.computeVertexNormals()
 return g
}

export function scrub(parent:T.Object3D,t:TerrainSpec){
 const rng=noiseSource(226),height=(x:number,z:number)=>terrainHeight(t,x,z)
 const herb=new T.MeshStandardMaterial({vertexColors:true,roughness:.93,side:T.DoubleSide})
 const earth=new T.MeshStandardMaterial({vertexColors:true,roughness:1})
 const choose=(colors:number[])=>colors[Math.floor(rng()*colors.length)]
 const slate=[0x866c57,0xac8568,0x946e55,0xf1c99a,0xbca988]
 for(let k=0;k<4;k++){
  const s:Samples=[]
  for(let i=0;i<198;i++){
   const x=rng()*65-6,z=(i%2?-1:1)*(.68+rng()**1.4*2.83)
   const r=.005+.046*rng()**3
   s.push({p:[x,height(x,z)-r*.23,z],size:[r*1.38,r*.93,r*.96],color:choose(slate),heading:rng()*6.28})
  }
  instances(parent,'砂岩碎屑',flake(k),s,earth)
 }
 const green=[0xd3be91,0xa1ac76,0xc8ad83,0xc3a472,0x99a880]
 for(let k=0;k<4;k++){
  const s:Samples=[],g=bush(rng)
  for(let i=0;i<35;i++){
   const x=rng()*70-9,z=(i%2?-1:1)*(1.06+rng()**1.48*5.44)
   const r=.066+.27*rng()**1.42
   s.push({p:[x,height(x,z)-.083*r-.012,z],size:[r,r*(.81+.6*rng()),r],color:choose(green),heading:rng()*6.28})
   if(i%4===0){
    const u=x-.37,v=z+Math.sign(z)*.18
    s.push({p:[u,height(u,v)-.062*r-.012,v],size:[r*.58,r*.63,r*.58],color:choose(green),heading:rng()*6.28})
   }
  }
  instances(parent,'旱生灌木',g,s,herb)
 }
}
