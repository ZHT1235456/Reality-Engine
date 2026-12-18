import {readFileSync} from 'node:fs'
import {zipSync} from 'fflate'
import {experiment,experimentAsync,relative} from './harness.ts'
import {type V,norm,sub,rotate,zero,dot,cross,mv} from '../src/math/linear.ts'
import {boxSkin,requireClosed,type Skin} from '../src/geometry/loft.ts'
import {analyzeSkin,dop26} from '../src/exchange/topology.ts'
import {readEngineering} from '../src/exchange/import.ts'
import {entity,project,pose,rpy,validateProject} from '../src/exchange/model.ts'
import {ProjectHistory,angles} from '../src/exchange/history.ts'
import {compile,placeMass} from '../src/exchange/physical.ts'

function block(size:V,at:V=zero()){
 const b=boxSkin(size,at)
 return {vertices:b.vertices,faces:b.faces.flatMap(f=>[f.slice(0,3),[f[2],f[3],f[0]]])}
}
function composite(...blocks:Skin[]):Skin{
 const vertices:V[]=[],faces:number[][]=[]
 for(const b of blocks){
  const offset=vertices.length
  vertices.push(...b.vertices)
  faces.push(...b.faces.map(f=>f.map(i=>offset+i)))
 }
 return {vertices,faces}
}
const source=(name:string,text:string|Uint8Array)=>({name,bytes:typeof text==='string'?new TextEncoder().encode(text):text})
export async function testExchange(){
 experiment(9,'闭壳积分 · 反向面、内腔、远坐标与退化面',check=>{
  const c:V=[421000,-180000,63000],v:V=[1,2,3]
  const mesh=composite(block(v,c),block([.98,1.98,2.98],c))
  mesh.faces=mesh.faces.map((f,i)=>i%2?[...f].reverse():f)
  mesh.faces.push([0,0,1])
  const a=analyzeSkin(mesh),p=a.properties!
  requireClosed(a.skin)
  const m=.98*1.98*2.98,ix=(6*13-m*(1.98**2+2.98**2))/12
  check('体积相对误差',relative(p.mass,6-m),1e-8)
  check('质心位置误差',norm(sub(p.center,c)),1e-8,'m')
  check('惯量相对误差',relative(p.inertia[0],ix),1e-8)
  check('内腔漏计',Math.abs(a.report.cavities-1),0)
  check('退化面漏计',Math.abs(a.report.removed-1),0)
  check('输入原始壳被修改',Math.abs(mesh.faces.length-25),0)
  return {report:a.report,properties:p}
 })
 experiment(9,'外包几何 · 半空间覆盖与接触代理',check=>{
  const points=Array.from({length:70},(_,k):V=>[.4*Math.cos(2.1*k),Math.sin(6.4*k),.34*Math.cos(k)])
  const h=dop26(points)
  requireClosed(h)
  let worst=0
  for(const f of h.faces){
   const [a,b,c]=f.map(i=>h.vertices[i]),n=cross(sub(b,a),sub(c,a))
   for(const p of points)worst=Math.max(worst,dot(sub(p,a),n)/norm(n))
  }
  check('顶点超出外包几何',worst,1e-9,'m')
  check('面数超限',Math.max(0,h.faces.length-26),0)
  return {faces:h.faces.length,points:h.vertices.length}
 })
 experiment(9,'开放网格拒绝自动质量、显式估算与非流形检查',check=>{
  const b=block([.2,.5,.1]),face=b.faces.pop()!
  const doc=project('open','OBJ','Y',[entity('p',{kind:'mesh',skin:b})])
  const a=compile(doc).report,e=compile(doc,{envelope:true,density:100}).report
  check('开放边计数',Math.abs(a.links[0].parts[0].checks!.boundary-3),0)
  check('未授权质量',a.mass,0)
  check('错误放行',+a.release,0)
  check('显式外包质量',Math.abs(e.mass-1),1e-12,'kg')
  check('估算标记缺失',+(e.links[0].origin!=='envelope'),0)
  const flat=analyzeSkin({...b,faces:[...b.faces,face,face]})
  check('非流形误判为实体',+!!flat.properties,0)
 })
 experiment(9,'胶囊解析质量、旋转惯量与编辑撤销',check=>{
  const r=.12,length=.7,d=project('a','RE','Z',[entity('c',{kind:'capsule',r,length},pose([.2,.1,-1],rpy([.5,.4,.1])))])
  const h=new ProjectHistory(d,500),p=h.compiled.models[0].props
  const v=Math.PI*r*r*length,w=4/3*Math.PI*r**3
  const axis=rotate(d.links[0].visual[0].q,[0,1,0])
  const I=dot(axis,mv(p.inertia,axis))
  check('质量差',relative(p.mass,500*(v+w)),1e-12)
  check('极惯量差',relative(I,500*(.5*v+.4*w)*r*r),1e-12)
  h.modify({mass:1,color:0x457799})
  h.addLink('slider',.1);h.modify({mass:.8});h.undo();h.redo()
  check('编辑与重做',Math.abs(h.compiled.report.mass-1.8),1e-12,'kg')
  h.undo();h.undo();h.undo()
  check('撤销到初值',Math.abs(h.compiled.report.mass-p.mass),1e-12,'kg')
  let rejected=false
  try{h.modify({density:-2})}catch{rejected=true}
  check('错误后状态被破坏',+(!rejected||h.compiled.report.mass!==p.mass),0)
  const q=rpy([1.23,Math.PI/2,-1])
  check('奇异姿态读写误差',norm(sub(rotate(q,axis),rotate(rpy(angles(q)),axis))),1e-7)
 })
 await experimentAsync(9,'OBJ 凹多边形、负索引、本地 MTL 与毫米制',async check=>{
  const file=['mtllib palette.mtl','o F','usemtl Test','v 0 0 0','v 200 0 0','v 200 100 0','v 100 100 0','v 100 200 0','v 0 200 0','f -6 -5 -4 -3 -2 -1'].join('\n')
  const d=await readEngineering([source('sub/part.obj',file),source('sub/palette.mtl','newmtl Test\nKd 0 1 0')],{unit:'mm',up:'Z'})
  const c=compile(d)
  check('三角剖分',Math.abs(c.report.triangles-4),0)
  check('面积差',Math.abs(c.report.links[0].parts[0].area-.03),1e-12,'m²')
  check('错误材质',+(d.links[0].visual[0].color!==0x00ff00),0)
  check('遗漏来源',Math.abs(d.provenance!.length-2),0)
  check('Z 向上转换',Math.abs(c.report.bounds.lo[2]+.2),1e-10,'m')
 })
 await experimentAsync(9,'ASCII STL 与多单位工业文件 · STEP / IGES / STL / BREP',async check=>{
  const text='solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t'
  const d=await readEngineering([source('demo.stl',text)],{unit:'inch'})
  check('英寸换算',Math.abs(compile(d).report.span-.0254*Math.SQRT2),1e-12,'m')
  const home='node_modules/occt-import-js/test/testfiles/'
  for(const file of ['cube-10x10mm/Cube 10x10.stp','cube-10x10mm/Cube 10x10.igs','cube-10x10mm/Cube 10x10.stl','cube-units/cube-m.step','cube-units/cube-mm.step','cube-units/cube-in.step']){
   const p=await readEngineering([{name:file,bytes:readFileSync(home+file)}])
   const c=compile(p)
   check('体积相对差 '+file,relative(c.report.mass,file.startsWith('cube-units/')?2700:.0027),1e-6)
  }
  const b='cax-if-brep/as1_pe_203.brep'
  const brep=await readEngineering([{name:b,bytes:readFileSync(home+b)}])
  check('BREP 实例缺失',Math.abs(compile(brep).report.parts-18),0)
 })
 await experimentAsync(9,'F-116 键槽法兰 STEP · 弦偏差收敛',async check=>{
  const file='public/models/F-116.step'
  const ref=JSON.parse(readFileSync('reports/cad-reference.json','utf8'))[0]
  const rows=[]
  for(const deflection of [.0001,.00001,.000001]){
   const p=await readEngineering([{name:file,bytes:readFileSync(file)}],{deflection})
   const a=compile(p,{density:1}).report,props=a.links[0].props
   rows.push({deflection,n:a.triangles,volume:relative(a.mass,ref.analyticVolume),center:norm(sub(props.center,ref.center)),I:relative(props.inertia[8],ref.inertia[8])})
   check('输入散列 '+deflection,+(p.provenance![0].sha256!==ref.sha256),0)
  }
  check('体积相对差',rows[2].volume,1e-5)
  check('质心偏差',rows[2].center,5e-7,'m')
  check('转轴惯量相对差',rows[2].I,.00004)
  check('体积误差细粗比',rows[2].volume/rows[0].volume,.02)
  return {rows}
 })
 await experimentAsync(9,'glTF 稀疏位置、交错缓冲区、索引与镜像层级',async check=>{
  const data=new Uint8Array(84)
  new Float32Array(data.buffer,0,16).set([0,0,0,-1,1,0,0,-1,0,1,0,-1,0,0,0,-1])
  data.set([0,1,2,3,3],64)
  new Float32Array(data.buffer,72).set([1,1,0])
  const root={asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{children:[1],translation:[.5,0,0]},{mesh:0,scale:[-2,3,1]}],
   meshes:[{primitives:[{attributes:{POSITION:0},indices:1,mode:5}]}],
   accessors:[{type:'VEC3',componentType:5126,bufferView:0,count:4,sparse:{count:1,indices:{componentType:5121,bufferView:2},values:{bufferView:3}}},
    {type:'SCALAR',componentType:5121,bufferView:1,count:4}],
   bufferViews:[{buffer:0,byteLength:64,byteStride:16},{buffer:0,byteOffset:64,byteLength:4},{buffer:0,byteOffset:68,byteLength:1},{buffer:0,byteOffset:72,byteLength:12}],
   buffers:[{byteLength:84,uri:'data%20A.bin'}]}
  const open=()=>readEngineering([source('x.gltf',JSON.stringify(root)),source('data A.bin',data)])
  const x=await open(),p=compile(x)
  check('面积差',Math.abs(p.report.links[0].parts[0].area-6),1e-12,'m²')
  check('镜像后最小坐标',Math.abs(p.report.bounds.lo[0]+1.5),1e-12)
  const g=x.links[0].visual[0].geometry
  if(g.kind!=='mesh')throw Error('缺少三角形')
  for(const [i,f] of g.skin.faces.entries()){
   const [a,b,c]=f.map(j=>g.skin.vertices[j])
   check('三角带绕序 '+i,+(cross(sub(b,a),sub(c,a))[2]<=0),0)
  }
  root.bufferViews[0].byteLength=59
  check('缓冲区越界未拦截',await open().then(()=>1,()=>0),0)
 })
 await experimentAsync(9,'URDF 刚体坐标与非对角质心惯量',async check=>{
  const xml='<robot name="tool"><link name="base"/><link name="p">'+
   '<inertial><origin xyz="0 .1 .2" rpy="0 0 '+Math.PI/2+'"/><mass value="4"/><inertia ixx=".52" iyy=".6" izz=".7" ixy="-.14" ixz="0" iyz="0"/></inertial>'+
   '<visual><geometry><box size="1 1 1"/></geometry></visual><collision><geometry><cylinder radius=".2" length=".3"/></geometry></collision></link>'+
   '<joint name="fold" type="revolute"><origin xyz=".5 0 .4"/><parent link="base"/><child link="p"/><axis xyz="0 0 2"/><limit lower="-1.1" upper="2" effort="34" velocity="1.1"/><dynamics damping=".12" friction=".04"/></joint></robot>'
  const a=await readEngineering([source('t.urdf',xml)]),c=compile(a),link=c.models[1]
  check('赋值惯量优先',Math.abs(c.report.mass-4),0,'kg')
  check('惯性积',Math.abs(link.props.inertia[1]-.14),1e-12)
  check('质心变换',norm(sub(placeMass(link.props,c.frames[1]).center,[.5,.6,-.1])),1e-12)
  const j=a.links[1].joint!
  check('关节轴归一化',Math.abs(norm(j.axis)-1),0)
  check('摩擦',Math.abs(j.friction!-.04),1e-12)
  check('无质量基座释放',+c.report.release,0)
  check('误禁止动态子体',+!c.report.dynamic,0)
  check('碰撞外观重复计入',Math.abs(c.report.contacts-1),0)
 })
 await experimentAsync(9,'MJCF 默认类、fromto 与参考角变换',async check=>{
  const xml='<mujoco model="bracket"><default><geom density="1250"/><default class="leg"><geom type="capsule" size=".04"/><joint damping=".17"/></default></default>'+
   '<worldbody><body name="base" euler="0 0 90"><geom type="box" size=".1 .2 .075"/>'+
   '<body name="boom" pos="0 .2 0" childclass="leg"><joint name="j" axis="1 0 0" pos="0 .025 0" range="-45 75" ref="15"/>'+
   '<geom fromto="0 0 0 0 .26 0"/><geom type="sphere" size=".01" mass="0" contype="0" conaffinity="0"/></body></body></worldbody></mujoco>'
  const a=await readEngineering([source('leg.xml',xml)]),c=compile(a),j=a.links[1].joint!
  check('质量相对差',relative(c.report.mass,1250*(.2*.4*.15+Math.PI*.04**2*(.26+4/3*.04))),1e-12)
  check('端点质心',norm(sub(c.models[1].props.center,[0,.13,0])),1e-12,'m')
  check('位姿',norm(sub(c.frames[1].p,[-.2,0,0])),1e-12,'m')
  check('关节阻尼',Math.abs(j.damping!-.17),1e-12)
  check('参考角平移',Math.abs(j.limits![0]+Math.PI/3),1e-12)
  check('屏蔽外观件',Math.abs(a.links[1].collision!.length-1),0)
  check('箱体、胶囊中段与两端',Math.abs(c.report.contacts-4),0)
 })
 await experimentAsync(9,'工程输入边界 · 非法长度、惯量、文档类型与外部依赖',async check=>{
  const a=project('<script>','RE','Y',[entity('c',{kind:'sphere',r:1})])
  check('名字未转义',+validateProject(a).name.includes('<'),0)
  const tag='<robot name="a"><link name="b"><visual><geometry><sphere radius="1"/></geometry></visual></link></robot>'
  const bad=[
   source('x.xml','<!DOCTYPE robot>'+tag),source('u.xml','<robot><include filename="x"/></robot>'),
   source('g.urdf',tag.replace('<sphere radius="1"/>','<mesh filename="https://example.invalid/a.stl"/>')),
   source('b.mjcf','<mujoco><worldbody><body><joint/><joint/><geom size=".1"/></body></worldbody></mujoco>'),
   source('f.stl','solid t\nfacet normal 0 0 1 outer loop vertex 0 0 0 endloop endfacet\nendsolid'),
   source('f.obj','v 0 0 0\nv 0 1 0\nv 1 1 0\nf 0 2 3'),
   source('f.gltf','{"asset":{"version":"2.0"},"buffers":[{"uri":"file:///a","byteLength":1}]}'),
   source('b.glb',new Uint8Array([71,76,84,70])),source('bad.reality',JSON.stringify({...a,links:[{...a.links[0],inertia:{mass:1,center:zero(),inertia:[1,0,0,0,1,0,0,0,5]}}]})),
   source('bad.zip',zipSync({'../p.urdf':source('',tag).bytes})),
  ]
  const results=await Promise.allSettled(bad.map(f=>readEngineering([f])))
  check('应拒绝却接受',results.filter(r=>r.status==='fulfilled').length,0)
  return {input:bad.map((f,i)=>[f.name,results[i].status])}
 })
}
