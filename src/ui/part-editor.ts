import {type ProjectHistory,angles,shape} from '../exchange/history.ts'
import {type Motion,type Entity,type Link,rpy} from '../exchange/model.ts'
import {type V,scale,zero} from '../math/linear.ts'
import {materials} from '../materials/database.ts'
import {icon} from './layout.ts'

export const esc=(s:unknown)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export const fmt=(v:number,k=6)=>String(Number(v.toPrecision(k)))
const deg=Math.PI/180
const mm=(v:V)=>scale(v,1000).map(x=>fmt(x,5)).join(' × ')
const kinds={box:'箱体',sphere:'球体',cylinder:'圆柱',capsule:'胶囊体',mesh:'三角网格'}
const joints={hinge:'转动关节',slider:'移动关节',fixed:'固连',ball:'球铰'}
const massNames={declared:'文件声明',visual:'外观实体',collision:'碰撞实体',envelope:'包围盒',missing:'缺失'}
const ids=<T extends object>(v:T)=>Object.keys(v) as (keyof T)[]
export function info(book:ProjectHistory){
 const d=book.design,r=book.compiled.report
 const source=(text:string)=>'<p>'+esc(text)+'</p>'
 const lines=(items:string[])=>items.map(source).join('')
 return '<div class="paper"><b>质量与几何</b><dl>'+
  '<dt>总体尺寸 / mm</dt><dd>'+mm(r.bounds.hi.map((v,i)=>v-r.bounds.lo[i]) as V)+'</dd>'+
  '<dt>可见网格顶点</dt><dd>'+r.points.toLocaleString()+'</dd><dt>输入三角面</dt><dd>'+r.triangles.toLocaleString()+'</dd>'+
  '<dt>缺省密度</dt><dd>'+book.current.density+' kg/m³</dd></dl></div>'+
  (r.warnings.length?'<div class="paper caution"><b>需留意 · '+r.warnings.length+'</b>'+lines(r.warnings.slice(0,30))+(r.warnings.length>30?source('其余请查看各连杆详情'):'')+'</div>':'')+
  d.links.map((b,i)=>{
   const link=r.links[i],m=link.props
   return '<details class="paper" '+(book.choice.link===i?'open':'')+'><summary>'+esc(b.name)+'<small>'+massNames[link.origin]+'</small></summary>'+
    (m.mass?'<dl><dt>质量</dt><dd>'+fmt(m.mass)+' kg</dd><dt>局部质心 / mm</dt><dd>'+mm(m.center)+'</dd></dl><p>质心惯量 / kg·m²</p>'+
    '<div class="tensor">'+m.inertia.map(v=>'<span>'+fmt(Math.abs(v)<1e-20?0:v,4)+'</span>').join('')+'</div>':'')+
    link.parts.map(p=>{
     const c=p.checks
     return '<div class="diagnosis"><strong>'+esc(p.name)+'</strong> <small>'+(p.source==='collision'?'碰撞':'外观')+'</small>'+
      source([p.mass!==undefined?fmt(p.mass*1000)+' g':'',p.area?fmt(p.area*1e4)+' cm²':'',p.volume?fmt(p.volume*1e6)+' cm³':'',p.proxy].filter(Boolean).join('   /   '))+
      (c?source(c.boundary+' 开放棱 · '+c.nonmanifold+' 非流形 · '+c.cavities+' 内腔 · '+c.flips+' 翻面 · '+c.removed+' 退化面 · '+c.merged+' 焊点 · '+fmt(c.tolerance*1e6,3)+' μm'):'')+
      (p.warning?source(p.warning):'')+'</div>'
    }).join('')+'</details>'
  }).join('')+
  (d.notes.length?'<div class="paper"><b>读取说明</b>'+lines(d.notes)+'</div>':'')+
  (d.provenance?.length?'<div class="paper"><b>原始文件 · SHA-256</b>'+d.provenance.map(f=>'<p>'+esc(f.file)+' · '+f.bytes.toLocaleString()+' B</p><code>'+esc(f.sha256??'不可用')+'</code>').join('')+'</div>':'')
}

type FormAction=(f:()=>void,reset?:boolean)=>void
export function editPart(host:HTMLElement,book:ProjectHistory,tab:'part'|'joint',apply:FormAction){
 const {design:d,part:e,choice:s,link:b}=book,j=b.joint
 const fields=new Map<string,(v:string)=>void>()
 const row=(key:string,label:string,control:string)=>'<label class="designField" for="design-'+key+'"><span>'+label+'</span>'+control+'</label>'
 function number(key:string,label:string,value:number,unit:string,write:(n:number)=>void){
  fields.set(key,x=>{if(!x.trim()||!Number.isFinite(+x))throw Error('请输入有限数值');write(+x)})
  return row(key,label,'<div><input type="number" step="any" id="design-'+key+'" value="'+fmt(value,10)+'"><small>'+unit+'</small></div>')
 }
 function select(key:string,label:string,n:number,options:string[],write:(index:number)=>void){
  fields.set(key,x=>write(+x))
  return row(key,label,'<div><select id="design-'+key+'">'+options.map((s,k)=>'<option value="'+k+'" '+(k===n?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select>'+icon('ChevronDown',12)+'</div>')
 }
 function input(key:string,label:string,value:string,write:(x:string)=>void,color=false){
  fields.set(key,write)
  return row(key,label,'<div><input type="'+(color?'color':'text')+'" id="design-'+key+'" value="'+esc(value)+'" maxlength="120"></div>')
 }
 function vec(key:string,label:string,p:V,k:number,write:(v:V)=>void){
  return '<div class="vec"><span>'+label+'</span><div>'+p.map((x,i)=>{
   const tag=key+i,title=label+' '+'XYZ'[i]
   fields.set(tag,y=>{
    if(!y.trim()||!Number.isFinite(+y))throw Error('请输入有限坐标')
    const next=[...p] as V;next[i]=+y/k;write(next)
   })
   return '<label><small>'+'XYZ'[i]+'</small><input id="design-'+tag+'" type="number" step="any" aria-label="'+title+'" value="'+fmt(x*k,9)+'"></label>'
  }).join('')+'</div></div>'
 }
 const where=(p:Pick<Entity,'p'|'q'>,f:(v:Partial<Link&Entity>)=>void)=>vec('pos','相对位置 / mm',p.p,1000,v=>f({p:v}))+vec('angle','横滚 · 俯仰 · 偏航 / °',angles(p.q),1/deg,v=>f({q:rpy(v)}))
 const link=select('link','连杆',s.link,d.links.map(a=>a.name),n=>book.select(n))
 const header=(label:string)=>'<h3>'+label+'</h3>'
 const note=(value:string)=>'<p>'+esc(value)+'</p>'
 const tool=d.tool?.link===s.link
 const addBar=(name:string,types:string[],id:string)=>'<div class="appendPart"><select aria-label="'+name+'类型" id="design-'+id+'">'+types.map(t=>'<option>'+t+'</option>').join('')+'</select><button id="'+id+'">'+icon('Plus',14)+name+'</button></div>'
 let html=link
 if(tab==='joint'){
  html+=input('label','名称',b.name,x=>book.amend({name:x}))+where(b,z=>book.amend(z))
  if(b.parent>=0){
   const spec=j??{name:'joint '+s.link,type:'fixed' as const,axis:[1,0,0] as V,anchor:zero()}
   const save=(p:Partial<Motion>)=>book.amend({joint:{...spec,...p}})
   const jtypes=ids(joints),sl=spec.type==='slider',k=sl?1000:1/deg
   html+=header('连接至 '+esc(d.links[b.parent].name))+
    select('jointType','类型',jtypes.indexOf(spec.type),Object.values(joints),n=>book.amend({joint:{type:jtypes[n],name:spec.name,axis:spec.axis,anchor:spec.anchor}}))+
    vec('anchor','局部锚点 / mm',spec.anchor,1000,v=>save({anchor:v}))
   if(spec.type==='hinge'||sl){
    const u=sl?'mm':'°'
    html+=vec('axis','关节轴',spec.axis,1,v=>save({axis:v}))+select('bounded','限位',+!!spec.limits,['自由','有界'],v=>save({limits:v?sl?[-.01,.01]:[-Math.PI/2,Math.PI/2]:undefined}))
    if(spec.limits)html+=number('low','下限',spec.limits[0]*k,u,x=>save({limits:[x/k,spec.limits![1]]}))+number('high','上限',spec.limits[1]*k,u,x=>save({limits:[spec.limits![0],x/k]}))
    html+=number('effort','出力上限',spec.effort??5,sl?'N':'N·m',v=>save({effort:v}))+number('speed','速度上限',(spec.speed??(sl?.25:1.6))*k,u+'/s',v=>save({speed:v/k}))+
      number('drag','黏性阻尼',spec.damping??0,sl?'N·s/m':'N·m·s/rad',v=>save({damping:v}))+number('friction','干摩擦',spec.friction??0,sl?'N':'N·m',v=>save({friction:v}))+
      number('spring','弹簧刚度',spec.stiffness??0,sl?'N/m':'N·m/rad',v=>save({stiffness:v}))+number('rest','弹簧零位',(spec.rest??0)*k,u,v=>save({rest:v/k}))
   }
  }else html+=select('fixed','基座',+d.defaultFixed,['可释放','默认固定'],n=>book.replace({...d,defaultFixed:!!n}))
  html+=header('工具点与子连杆')+select('tcp','设为末端',+tool,['关闭','启用'],x=>book.replace({...d,tool:x?{link:s.link,point:zero()}:undefined}))
  if(tool)html+=vec('tcp','工具点局部坐标 / mm',d.tool!.point,1000,point=>book.replace({...d,tool:{link:s.link,point}}))
  html+=addBar('添加子连杆',Object.values(joints),'appendLink')
  if(b.inertia)html+=header('声明惯量')+note('正在使用文件给出的连杆惯性，修改几何不会重分配质量。')+'<button id="deriveInertia">改用几何积分</button>'
 }else{
  html+=select('side','几何组',+(s.side==='collision'),['外观','碰撞'],k=>book.select(s.link,k?'collision':'visual'))
  const parts=b[s.side]??[]
  if(e){
   const edit=(changes:Partial<Entity>)=>book.modify(changes)
   const g=e.geometry
   html+=select('index','部件',s.index,parts.map((item,i)=>String(i+1).padStart(2,'0')+' · '+item.name),k=>book.select(s.link,s.side,k))
   html+=header(kinds[g.kind])+input('part','名称',e.name,name=>edit({name}))+where(e,edit)
   if(g.kind==='box')html+=vec('size','实体尺寸 / mm',g.size,1000,size=>edit({geometry:{kind:'box',size}}))
   else if(g.kind!=='mesh'){
    html+=number('radius','半径',1000*g.r,'mm',r=>edit({geometry:{...g,r:r/1000}}))
    if(g.kind!=='sphere')html+=number('length','直段长度',1000*g.length,'mm',v=>edit({geometry:{...g,length:v/1000}}))
   }else html+=note(g.skin.faces.length.toLocaleString()+' 个三角面。顶点编辑需返回建模软件。')
   const r=book.compiled.report.links[s.link]
   const massSide=d.format==='RE'||d.format==='MJCF'||!b.collision?.length?'visual':'collision'
   html+=header('质量分配')
   if(b.inertia)html+=note('连杆使用整体惯量。要按部件计算，请在连接页改用几何积分。')
   else if(massSide!==s.side)html+=note('本连杆按'+(massSide==='visual'?'外观':'碰撞')+'几何积分，此处只调整形状。')
   else{
    const db=materials.filter(v=>v.rho!==undefined&&v.model!=='fluid')
    html+=select('massType','依据',e.mass===undefined?0:1,['材料密度','指定克重'],n=>edit({mass:n?e.mass??.01:undefined}))
    if(e.mass!==undefined)html+=number('mass','分配质量',e.mass*1000,'g',v=>edit({mass:v*.001}))
    else{
     const ix=db.findIndex(v=>e.material===v.name&&e.density===v.rho)
     html+=select('material','材料',ix+1,['自定义',...db.map(v=>v.name+' · '+v.grade)],k=>edit({material:db[k-1]?.name,density:db[k-1]?.rho??e.density}))
     html+=number('density','密度',e.density??book.current.density,'kg/m³',v=>edit({density:v,material:undefined}))
     if(ix>=0)html+=note(db[ix].condition)
    }
   }
   if(r.props.mass)html+=note('连杆质量 '+fmt(r.props.mass)+' kg · '+massNames[r.origin])
   if(s.side==='visual')html+=header('表面')+input('color','基色','#'+e.color.toString(16).padStart(6,'0'),s=>edit({color:parseInt(s.slice(1),16)}),true)+
    number('metal','金属度',e.metal??.48,'0 – 1',v=>edit({metal:v}))+number('roughness','粗糙度',e.roughness??.34,'0 – 1',v=>edit({roughness:v}))
   html+='<button id="removePart">移除此部件</button>'
  }else html+=note('本组为空。可添加基础几何。')
  html+=addBar('添加几何',Object.values(kinds).slice(0,4),'appendShape')
 }
 const y=host.scrollTop
 host.innerHTML=html
 host.scrollTop=y
 for(const [id,write] of fields){
  const input=host.querySelector<HTMLInputElement>('#design-'+id)!
  input.onchange=()=>apply(()=>write(input.value))
 }
 const bind=(key:string,fn:()=>void)=>{
  const button=host.querySelector('button#'+key) as HTMLButtonElement|null
  if(button)button.onclick=()=>apply(fn)
 }
 const size=book.compiled.report.span*.15
 const selected=(id:string)=>host.querySelector<HTMLSelectElement>('#design-'+id)!.selectedIndex
 bind('appendLink',()=>book.addLink(ids(joints)[selected('appendLink')],size))
 bind('appendShape',()=>book.add(shape((['box','sphere','cylinder','capsule'] as const)[selected('appendShape')],size),[0,size/2,0]))
 bind('removePart',()=>book.remove())
 bind('deriveInertia',()=>book.amend({inertia:undefined}))
}
