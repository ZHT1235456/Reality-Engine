import * as T from 'three'
import {terrainHeight,type TerrainSpec} from '../environment/terrain.ts'
import {linearRGB,pigment,srgb} from '../sensors/optics.ts'
import {mesh,texture} from './resources.ts'
import {theme,spectral,themes} from '../ui/themes.ts'

/** World-locked distance marks. They are printed into the albedo rather than placed
 * above the mesh, so a slope, depression or changing rut carries the same markings. */
function asphalt(loose:boolean){
 const vivid=spectral(),ion=theme()===themes.ion
 const map=texture(1024,1024,c=>{
  const a=c.createImageData(1024,1024)
  let seed=255151
  const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296}
  for(let j=0;j<1024;j++)for(let i=0;i<1024;i++){
   const k=4*(j*1024+i),lane=j>=265&&j<=759
   const grit=loose&&lane,scale=Math.min(1,Math.min(j,1023-j)/16)
   const x=(grit?63:lane?50:33)+(rand()-.5)*(grit?37:15)*scale
   a.data[k]=grit?x*1.08:vivid?x*.6:x;a.data[k+1]=vivid?x*(ion?.72:.86):x;a.data[k+2]=grit?x*.9:vivid?x*1.12:x;a.data[k+3]=255
  }
  c.putImageData(a,0,0)
  for(const y of [255,766]){
   const dir=y<512?-1:1
   c.fillStyle=vivid?theme().mark:'#b0b0b0';c.fillRect(0,y,1024,3)
   c.fillStyle=vivid?theme().accent:'#777';c.fillRect(0,y+dir*5,1024,1)
   for(let i=0;i<40;i++){
    c.fillStyle=i%10?'#979797':'#e0e0e0'
    c.fillRect(i*25.6,y,i%10?1.2:2,dir*(i%10===0?23:i%5===0?15:8))
   }
  }
  if(!loose){
   c.fillStyle=vivid?'#809cb2':'#999'
   for(let i=0;i<8;i++)c.fillRect(i*128,511,55,2)
   for(let i=0;i<4;i++)for(const y of [320,704]){
    c.fillStyle='#909090'
    c.fillRect(256*i+128,y-5,1.3,11);c.fillRect(256*i+123,y,11,1.3)
   }
  }
 })
 map.wrapS=T.RepeatWrapping;map.wrapT=T.ClampToEdgeWrapping
 return map
}
/** Hold the same lane paint locations and grain as the optical sensor plane. */
function instrumentTrack(){
 const p={style:'road' as const,rgb:linearRGB(0x38465b),ir:.19}
 const map=texture(512,512,c=>{
  const data=c.createImageData(512,512)
  for(let j=0;j<512;j++)for(let i=0;i<512;i++){
   const m=pigment(p,[2.4*(i+.5)/512,0,4*(.5-(j+.5)/512)],1)
   const pixel=(j*512+i)*4
   for(let k=0;k<3;k++)data.data[pixel+k]=srgb(m.color[k]*m.f)
   data.data[pixel+3]=255
  }
  c.putImageData(data,0,0)
 })
 map.wrapS=T.RepeatWrapping;map.wrapT=T.ClampToEdgeWrapping
 return map
}
function points(values:number[]){
 const result=Array.from(new Set(values.map(v=>Math.round(v*1e8)*1e-8)))
 return result.sort((a,b)=>a-b)
}
export function buildTerrain(parent:T.Group,spec:TerrainSpec){
 const {extent:r,road,soil:s}=spec
 const ax=[-r,-2,0,2,r],az=[-r,-2,-1,0,1,2,r]
 if(spec.stairs){
  const s=spec.stairs
  for(let j=0;j<s.count;j++){
   const x=s.first+j*s.pitch
   ax.push(x-.006,x-.000001,x+.000001,x+.006)
   // Mark the measured tread edge and shade the riser; neither changes collision.
   const high=Math.max(s.rise*(j+1),s.rise*j)
   const band=new T.MeshBasicMaterial({color:theme().mark,transparent:true,opacity:.7,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-2})
   const stripe=mesh(parent,new T.PlaneGeometry(.013,2.02),band,[x+Math.sign(s.rise)*.009,high+.00015,0])
   stripe.rotation.x=-Math.PI/2;stripe.castShadow=stripe.receiveShadow=false
   for(const z of [-.928,.928]){
    const strip=mesh(parent,new T.PlaneGeometry(.023,.12),new T.MeshBasicMaterial({color:theme().accent,toneMapped:false}),[x+Math.sign(s.rise)*.014,high+.00031,z])
    strip.rotation.x=-Math.PI/2;strip.castShadow=strip.receiveShadow=false
   }
  }
 }
 if(spec.stones){
  for(let i=0;i<=300;i++)ax.push(.34+i*.017)
  for(let j=-45;j<=45;j++)az.push(.017*j)
 }
 if(road.height){
  for(let i=-40;i<=40;i++)ax.push(road.location+road.halfWidth*i/40)
  if(road.single)for(let i=-9;i<=9;i++)az.push(.01*i)
 }
 if(s){
  for(let i=-1;i<=2*s.nx-1;i++)ax.push(s.x0+i*.5*s.dx)
  for(let j=-1;j<=2*s.nz-1;j++)az.push(s.z0+j*.5*s.dx)
 }
 const xs=points(ax),zs=points(az),indices:number[]=[],position:number[]=[],uv:number[]=[],n=zs.length
 const mat=new T.MeshStandardMaterial({map:spec.style==='range'?instrumentTrack():asphalt(!!s||!!spec.stones),roughness:.985,metalness:.035,envMapIntensity:.04,side:T.DoubleSide})
 if(spec.style==='lab')mat.color.setHex(theme().grid)
 for(let i=0;i<xs.length;i++)for(let j=0;j<n;j++){
  const x=xs[i],z=zs[j],a=i*n+j
  position.push(x,terrainHeight(spec,x,z),z);uv.push(x/(spec.style==='range'?2.4:4),z/4+.5)
  if(i&&j)indices.push(a-n-1,a-n,a,a-n-1,a,a-1)
 }
 const xyz=new T.Float32BufferAttribute(position,3),g=new T.BufferGeometry()
 g.setAttribute('position',xyz);g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(indices);g.computeVertexNormals()
 const plane=mesh(parent,g,mat)
 plane.castShadow=false
 if(s)xyz.setUsage(T.DynamicDrawUsage)
 let last:Float32Array|undefined
 return (depth?:Float32Array,film=0)=>{
  if(spec.style==='range'){
   const wet=1-Math.exp(-film)
   mat.roughness=.93-.71*wet;mat.envMapIntensity=.04+.33*wet;mat.color.setScalar(1-.44*wet)
  }
  if(!s||!depth||last===depth)return
  last=depth
  for(let i=0;i<xs.length;i++)for(let j=0;j<n;j++)xyz.setY(i*n+j,terrainHeight(spec,xs[i],zs[j],depth))
  xyz.needsUpdate=true;g.computeVertexNormals()
 }
}
