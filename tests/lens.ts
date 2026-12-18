import * as T from 'three'
import {experiment} from './harness.ts'
import {lensSample,aimSample,focalLength} from '../src/view/lens.ts'
import {smoothFacets} from '../src/view/machining.ts'
import {flangeSkin} from '../src/models/flange.ts'
import {skinGeometry} from '../src/view/cad.ts'

export function testLens(){
 experiment(9,'静帧积累 · 采样中心与圆孔径二阶矩',check=>{
  let drift=0,outside=0,xx=0,yy=0,xy=0
  const n=16384,sum=[0,0,0,0]
  for(let k=0;k<n;k++){
   const {x,y,u,v}=lensSample(k)
   outside=Math.max(outside,Math.abs(x)-.5,Math.abs(y)-.5,Math.hypot(u,v)-1)
   xx+=u*u/n;yy+=v*v/n;xy+=u*v/n
   ;[x,y,u,v].forEach((s,i)=>{sum[i]+=s})
   if(k%2===1)drift=Math.max(drift,...sum.map(Math.abs))
  }
  check('越界量',outside,0)
  check('成对采样中心偏差',drift,0)
  check('均匀圆盘像差矩',Math.max(Math.abs(xx-.25),Math.abs(yy-.25),Math.abs(xy)),.0003)
  return {n,xx,yy,xy}
 })
 experiment(9,'薄透镜 · 主点偏置、焦平面重投影与弥散圆',check=>{
  let plane=0,circle=0,unit=0,changed=0,n=0
  for(const [w,h] of [[1920,1080],[709,1180],[3840,2160]])for(const zoom of [.61,1.12,2])for(const focus of [.045,.28,18]){
   const src=new T.PerspectiveCamera(34,w/h,.0002,400),out=new T.PerspectiveCamera()
   src.position.set(3.1,.4,-2);src.lookAt(-5,3,.9)
   src.zoom=zoom
   src.setViewOffset(w,h,139.6,54,w,h);src.updateMatrixWorld()
   const frozen=JSON.stringify(src.toJSON()),p=src.projectionMatrix.elements
   const f=focalLength(src,focus),fStop=1.8
   const dist=f*focus/(focus-f)
   unit=Math.max(unit,Math.abs(dist-.012*p[5]))
   for(let k=0;k<64;k++){
    aimSample(src,out,k,w,h,focus,fStop)
    const {x,y,u,v}=lensSample(k)
    for(const z of [focus,.53*focus,2.78*focus]){
     const world=new T.Vector3(.17*z,.032*z,-z).applyMatrix4(src.matrixWorld)
     const delta=world.clone().project(out).sub(world.project(src))
     const blur=Math.hypot(delta.x*w/2+x,delta.y*h/2+y)
     const defocused=f*z/(z-f)
     const expected=Math.hypot(u,v)*(.5*f/fStop)*Math.abs((defocused-dist)/defocused)*(h/.024)
     if(z===focus)plane=Math.max(plane,blur)
     circle=Math.max(circle,Math.abs(blur-expected))
     n++
    }
   }
   if(JSON.stringify(src.toJSON())!==frozen)changed++
  }
  check('焦平面偏差',plane,1e-7,'px')
  check('弥散半径与几何光学差值',circle,1e-7,'px')
  check('像距逆解',unit,1e-13,'m')
  check('拾取相机被修改',changed,0)
  return {n,plane,circle}
 })
 experiment(9,'F-116 · 车削面法线与碰撞几何隔离',check=>{
  let total=0,offset=0,flat=0,radial=0,unit=0
  for(const s of [0,1,2].map(flangeSkin)){
   const g=skinGeometry(s),copy=g.getAttribute('position').array.slice(),original=g.getAttribute('normal')
   smoothFacets(s,g)
   const p=g.getAttribute('position'),n=g.getAttribute('normal')
   for(let k=0;k<p.count;k++){
    const point=new T.Vector3().fromBufferAttribute(p,k),v=new T.Vector3().fromBufferAttribute(n,k)
    unit=Math.max(unit,Math.abs(v.length()-1))
    if(Math.abs(original.getY(k))>.99999)flat=Math.max(flat,Math.abs(v.y-original.getY(k)))
    if(Math.hypot(point.x,point.z)>.05799&&Math.abs(original.getY(k))<.01){
     radial=Math.max(radial,v.distanceTo(point.setY(0).normalize()));total++
    }
   }
   for(let j=0;j<copy.length;j++)offset=Math.max(offset,Math.abs(p.array[j]-copy[j]))
  }
  check('车削面样本不足',Math.max(0,500-total),0)
  check('顶点位移',offset,0,'m')
  check('垂直切边串色',flat,0)
  check('单位法向量长度残差',unit,1e-7)
  check('外圆径向差值',radial,5e-5)
  return {total}
 })
}
