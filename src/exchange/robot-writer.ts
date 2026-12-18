/** URDF describes the design, not the post-contact scene. A URDF child
 * frame starts at its joint. An engineering link can pivot elsewhere.
 * F[i] maps coordinates from that link into the exported frame. */
import {zipSync} from 'fflate'
import {type V,Y,Z,conj,fromTo,scale,zero} from '../math/linear.ts'
import {type Pose} from '../geometry/shapes.ts'
import {stockGeometry} from '../view/cad.ts'
import {type Project,type Geometry,type Entity,compose,offset,pose,basis,budgets} from './model.ts'
import {type Compiled,placeMass,displayStock} from './physical.ts'
import {angles} from './history.ts'
import {linearColor,sampleGeometry} from './snapshot.ts'
import {binaryStl} from './writer.ts'

const vector=(v:V)=>v.join(' ')
const origin=(at:Pose)=>'<origin xyz="'+vector(at.p)+'" rpy="'+vector(angles(at.q))+'"/>'
const id=(i:number)=>'L'+i
const utf8=new TextEncoder()
export function robotPackage(d:Project,c:Compiled){
 if(d.links.some((b,i)=>i&&b.parent<0))throw Error('URDF 要求一个根体，请先连接分离的连杆')
 if(d.links.some(b=>b.joint?.type==='ball'))throw Error('URDF 不支持球铰，保留为 .reality 工程')
 if(d.links.some(b=>b.joint?.type==='slider'&&!b.joint.limits))throw Error('请先设置直线轴的行程限位')
 if(d.links.some(b=>b.joint?.stiffness))throw Error('标准 URDF 无法表达关节弹簧，请另存 .reality')
 if(!c.report.dynamic)throw Error('连杆惯量缺失，不能导出动力学机器人')
 const files:Record<string,Uint8Array>={}
 const meshes=new Map<Geometry,string>(),notes=new Set<string>()
 let bytes=0
 function add(file:string,payload:Uint8Array){
  if((bytes+=payload.length)>budgets.total||Object.keys(files).length>=budgets.files)throw Error('超出工程包读取上限，请拆分装配')
  files[file]=payload
 }
 const links=d.links.map((b,i)=>i===0?compose(pose(zero(),conj(basis('Z'))),c.frames[0]):pose(scale(b.joint?.anchor??zero(),-1)))
 const lines=['<?xml version="1.0" encoding="utf-8"?>','<robot name="Reality_Model">']
 let k=0
 function put(e:Entity,F:Pose,role:'visual'|'collision'){
  const g=e.geometry
  let at=compose(F,e),tag:string
  switch(g.kind){
   case 'sphere':tag='<sphere radius="'+g.r+'"/>';break
   case 'box':tag='<box size="'+vector(g.size)+'"/>';break
   case 'cylinder':
    at=compose(at,pose(zero(),fromTo(Z,Y)))
    tag='<cylinder radius="'+g.r+'" length="'+g.length+'"/>';break
   default:{
    const {stock,center}=displayStock(g)
    at=compose(at,pose(center))
    if(!meshes.has(g)){
     const name='meshes/P'+meshes.size+'.stl'
     const data=sampleGeometry(stockGeometry(stock))
     add(name,binaryStl([{...pose(),name,id:name,group:'',data,color:e.color,roughness:0,metal:0}],false))
     meshes.set(g,name)
    }
    tag='<mesh filename="'+meshes.get(g)+'"/>'
    if(g.kind==='capsule')notes.add('胶囊体离散为 STL 网格。再次导入时，胶囊碰撞会改用网格的凸包围体。')
   }
  }
  const name='part_'+k++
  lines.push('    <'+role+' name="'+name+'">','      '+origin(at),'      <geometry>'+tag+'</geometry>')
  if(role==='visual')lines.push('      <material name="C'+k+'"><color rgba="'+linearColor(e.color).join(' ')+' 1"/></material>')
  lines.push('    </'+role+'>')
 }
 for(const [i,b] of d.links.entries()){
  const F=links[i],p=c.models[i].props
  lines.push('  <link name="'+id(i)+'">')
  if(p.mass){
   const {center,inertia:a}=placeMass(p,F)
   lines.push('    <inertial>','      '+origin(pose(center)),'      <mass value="'+p.mass+'"/>',
    '      <inertia ixx="'+a[0]+'" ixy="'+a[1]+'" ixz="'+a[2]+'" iyy="'+a[4]+'" iyz="'+a[5]+'" izz="'+a[8]+'"/>','    </inertial>')
  }else notes.add('未定义质量的根体应保持固定。')
  for(const e of b.visual)put(e,F,'visual')
  for(const e of b.collision??b.visual)put(e,F,'collision')
  lines.push('  </link>')
  if(!i)continue
  const j=b.joint,t=j?.type==='slider'?'prismatic':j?.type==='hinge'?j.limits?'revolute':'continuous':'fixed'
  const child=compose(compose(links[b.parent],b),pose(j?.anchor??zero()))
  lines.push('  <joint name="J'+i+'" type="'+t+'">','    <parent link="'+id(b.parent)+'"/>','    <child link="'+id(i)+'"/>','    '+origin(child))
  if(j&&t!=='fixed'){
   const ends=j.limits?'lower="'+j.limits[0]+'" upper="'+j.limits[1]+'" ':''
   lines.push('    <axis xyz="'+vector(j.axis)+'"/>')
   if(j.limits||j.speed!==undefined||j.effort!==undefined){
    if(j.effort===undefined||j.speed===undefined)notes.add('未标定的 effort 或 velocity 在强制字段中写 0，请为实际执行器补充额定值。')
    lines.push('    <limit '+ends+'effort="'+(j.effort??0)+'" velocity="'+(j.speed??0)+'"/>')
   }
   if(j.damping||j.friction)lines.push('    <dynamics damping="'+(j.damping??0)+'" friction="'+(j.friction??0)+'"/>')
  }
  lines.push('  </joint>')
 }
 lines.push('</robot>','')
 add('robot.urdf',utf8.encode(lines.join('\n')))
 notes.add('输出设计零位、Z 向上、SI 单位。STL 顶点单位为米。每个连杆按质心惯量输出。')
 notes.add('不包含实验室地面、当前关节读数、控制器、接触参数、贴图和程序计算的外包代理。')
 notes.add('标识符使用 ASCII 编号，连杆名和坐标变换见本清单。根体是否固定由目标软件设置。')
 const manifest={version:1,name:d.name,defaultFixed:d.defaultFixed,notes:[...notes],warnings:c.report.warnings,
  links:d.links.map((b,i)=>({id:id(i),name:b.name,joint:b.joint?.name,fromDesign:links[i],inertiaSource:c.report.links[i].origin})),
  tool:d.tool?{link:id(d.tool.link),point:offset(links[d.tool.link],d.tool.point)}:undefined}
 add('mapping.json',utf8.encode(JSON.stringify(manifest,null,2)+'\n'))
 return {files,manifest}
}
export function zipPackage(files:Record<string,Uint8Array>){
 const data=zipSync(files,{level:6,mtime:new Date(2000,0,1)})
 if(data.length>budgets.total)throw Error('工程包超过 96 MiB')
 return data
}
