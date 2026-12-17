import type {Frame,Lab} from '../experiments/lab.ts'
import {frameDepth,type CameraFrame} from '../sensors/camera.ts'
import {lidarPoint,rayPose,sampleTime,type Sweep} from '../sensors/lidar.ts'
import {type EchoFrame} from '../sensors/sonar.ts'
import {bedColor,scaleBed} from '../view/bathymetry.ts'
import {lastEcho,lastSensors} from '../sensors/export.ts'
import type {SensorConfig} from '../sensors/rig.ts'
import {type Probe,type ColorBy,type ScanFlags,ramp,normalized,scanValue} from '../view/range.ts'
import type {Viewport} from '../view/viewport.ts'
import {el,icon,btn} from './layout.ts'

type Layer='rgb'|'depth'|'truth'|'error'|'confidence'|'right'
type Stream='optic'|'spin'|'echo'
const layers:Record<Layer,string>={rgb:'彩色',depth:'深度',truth:'真值',error:'绝对误差',confidence:'置信度',right:'右目'}
const mode=(id:string)=>el<HTMLSelectElement>(id)
const set=(id:string,value:string)=>{const n=el(id);if(n.textContent!==value)n.textContent=value}
const px=(n:number)=>String(n).padStart(3,'0')
const clock=(t:number)=>t.toFixed(4)+' s'
const fmt=(d:number)=>d?d.toFixed(4)+' m':'—'
function paint(stream:Stream,width:number,height:number,draw:(rgba:Uint8ClampedArray,i:number)=>void){
 const canvas=el<HTMLCanvasElement>(stream)
 canvas.width=width;canvas.height=height
 const ctx=canvas.getContext('2d')!,image=ctx.createImageData(width,height)
 for(let i=0;i<width*height;i++){
  image.data[i*4+3]=255
  draw(image.data,i)
 }
 ctx.putImageData(image,0,0)
}
function colorbar(id:string,text:string){
 const bar=el(id)
 bar.hidden=!text
 set(id+'End',text)
}
function inspection(f:CameraFrame,k:SensorConfig,layer:Layer){
 const {width,height}=k.camera.intrinsics
 const color=layer==='rgb'||layer==='right',limit=k.camera.matcher?1000:20
 colorbar('opticScale',color?'':layer==='error'?limit+' mm':layer==='confidence'?'1':k.camera.range.far+' m · 对数')
 paint('optic',width,height,(a,i)=>{
  if(color){
   const c=layer==='right'?f.right!:f.rgb
   for(let j=0;j<3;j++)a[4*i+j]=c[3*i+j]
  }else{
   const z=layer==='truth'?f.truth[i]:f.depth[i]
   if(!z)return
   if(layer==='error'&&!f.truth[i]){a[4*i]=255;a[4*i+1]=87;a[4*i+2]=113;return}
   const t=layer==='error'?1000*Math.abs(z-f.truth[i])/limit:layer==='confidence'?f.confidence[i]/255:Math.log1p(z)/Math.log1p(k.camera.range.far)
   ramp(t,a,4*i)
  }
 })
}
function panorama(s:Sweep,k:SensorConfig,by:ColorBy){
 const n=k.laser.angles.length
 paint('spin',k.laser.columns,n,(a,i)=>{
  const j=(i%k.laser.columns)*n+n-1-Math.floor(i/k.laser.columns)
  if(s.range[j])ramp(normalized(scanValue(s,j,by),by,k.laser.range.far),a,4*i)
 })
 colorbar('spinScale',by==='range'?k.laser.range.far+' m · 对数':by==='error'?'22 mm':'1 · 对数')
}
function bottom(f:EchoFrame,k:SensorConfig,error:boolean,max:number){
 const mode=error?'sonar:error':'sonar:depth'
 const l=scaleBed(mode,max),s=k.sonar!
 const colors=l.colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)))
 paint('echo',s.columns,s.rows,(rgba,i)=>{
  const j=(s.rows-1-Math.floor(i/s.columns))*s.columns+i%s.columns
  if(!f.time[j])return
  const a=Math.max(0,Math.min(1,bedColor(f,j,mode,l)))*(colors.length-1)
  const b=Math.min(colors.length-2,Math.floor(a))
  for(let c=0;c<3;c++)rgba[4*i+c]=colors[b][c]+(a-b)*(colors[b+1][c]-colors[b][c])
 })
 const scale=el('echoScale')
 scale.querySelector('i')!.style.background='linear-gradient(90deg,'+l.colors.join(',')+')'
 scale.firstChild!.textContent=String(l.lo);colorbar('echoScale',l.hi+' '+l.unit)
}
function cursor(stream:Stream,x:number,y:number){
 const node=el(stream+'Cursor')
 node.hidden=false
 node.style.left=(100*(x+.5)/el<HTMLCanvasElement>(stream).width)+'%'
 node.style.top=(100*(y+.5)/el<HTMLCanvasElement>(stream).height)+'%'
}
const scale=(name:string)=>'<div class="spectrum" id="'+name+'Scale" hidden>0<i></i><span id="'+name+'ScaleEnd"></span></div>'
const surface=(name:string,label:string)=>'<div class="sensorMap"><canvas tabindex="0" role="img" id="'+name+'" aria-label="'+label+'" title="点击定位，也可用方向键逐点检查"></canvas><div id="'+name+'Cursor" hidden></div><span id="'+name+'No">等待数据</span></div>'

export class SensorDesk{
 private view:Viewport
 private flags:ScanFlags={cloud:true,deskew:true,color:'range',history:2}
 private focus?:{stream:Stream;x:number;y:number}
 private image?:CameraFrame
 private scan?:Sweep
 private bath?:EchoFrame
 private bathView=false
 private bathError=false
 private depth=1
 private k?:SensorConfig
 private refresh:()=>void
 private seek:(tick:number)=>void
 private tick=0;private dt=0
 private layer:Layer='rgb'
 constructor(view:Viewport,refresh:()=>void,seek:(tick:number)=>void){
  this.view=view;this.refresh=refresh;this.seek=seek
  el('sensing').innerHTML=`
   <h2>传感器 <b id="sensorTag"></b>${btn('hideSensors','ChevronRight','收起感知面板')}</h2>
   <div class="scroll scopes">
    <div id="senseSelector" class="scopeTabs" hidden><button id="showEcho">水下测绘</button><button id="showLight">水上感知</button></div>
    <section id="echoPane" hidden>
     <div class="scopeHead"><span>${icon('Waves')} <strong>前视多波束</strong></span><time id="echoTime"></time></div>
     <div id="hydroScale"><span>左舷</span><span>前方 +72°</span><span>右舷</span></div>
     ${surface('echo','海床测高扇面 · 上方为前视波束')}${scale('echo')}
     <div class="scopeSummary"><span id="echoFormat"></span><span id="echoQuality"></span></div>
     <div class="scopeHead"><span>${icon('ScanLine')} <strong>测深记录</strong></span><time id="echoLag"></time></div>
     <div class="threeValues"><div>反算声速<strong id="measuredC"></strong></div><div>测高 RMSE<strong id="pingError"></strong></div><div>累计点数<strong id="measuredN"></strong></div></div>
     <div id="beamActions" class="pointControls">
      <button id="depthBeam">水深</button><button id="errorBeam">高程差</button>
      <button id="recordBeam" title="推进至下一次测深回波预计抵达时刻">${icon('Scan',13)}下一帧</button>
     </div>
    </section>
    <section id="lightPane">
    <div class="scopeHead"><span>${icon('Frame')} <strong id="cameraName"></strong></span><time id="opticTime"></time></div>
    <div id="sensorLayers" class="scopeTabs"></div>
    ${surface('optic','相机像素与深度')}${scale('optic')}
    <div class="scopeSummary"><span id="opticFormat"></span><span id="opticQuality"></span></div>
    <div class="scopeHead"><span>${icon('ScanLine')} <strong id="laserName"></strong></span><time id="spinTime"></time></div>
    ${surface('spin','激光扫描 · 正前方居中')}${scale('spin')}
    <div class="scopeSummary"><span id="spinFormat"></span><span id="spinQuality"></span></div>
    <div class="pointControls">
     <label class="select"><select id="paintLaser" aria-label="点云着色"><option value="range">量程</option><option value="intensity">强度</option><option value="error">误差</option></select>${icon('ChevronDown',13)}</label>
     <label class="select"><select id="pastLaser" aria-label="累积扫描圈数">${[1,2,3,4,5,6].map(n=>'<option value="'+n+'" '+(n===2?'selected':'')+'>'+n+' 圈</option>').join('')}</select>${icon('ChevronDown',13)}</label>
     ${btn('cloud','Box','显示三维点云','点云')}${btn('deskew','Waypoints','按各列发射时的仿真真值姿态校正点云运动畸变','真值校正')}
    </div>
    <button id="recordSpin" class="accent">${icon('ScanLine')}采集首圈</button>
    </section>
    <div id="sampleHelp">${icon('Crosshair')} 点选图像或扫描图，检查单次测量</div>
    <section id="probe" hidden><div class="scopeHead"><span id="probeTarget"></span>${btn('noProbe','X','清除测量点')}</div>
     <div class="threeValues"><div>测量值<strong id="actual"></strong></div><div>真值<strong id="ideal"></strong></div><div>误差<strong id="delta"></strong></div></div>
     <output id="probeData"></output>
    </section>
   </div>`
  const probe=el('probe'),scopes=el('sensing').querySelector('.scopes')!
  const wide=matchMedia('(min-width:900px) and (min-height:580px)')
  const dock=()=>{(wide.matches?el('workspace'):scopes).append(probe)}
  dock()
  wide.addEventListener('change',dock)
  el('hideSensors').onclick=()=>el('hideTree').click()
  for(const key of ['cloud','deskew'] as const){
   const n=el(key)
   const sync=()=>{n.classList.toggle('active',this.flags[key]);n.setAttribute('aria-pressed',String(this.flags[key]))}
   sync();n.onclick=()=>{this.flags[key]=!this.flags[key];sync();refresh()}
  }
  mode('paintLaser').onchange=()=>{this.flags.color=mode('paintLaser').value as ColorBy;this.scan=undefined;refresh()}
  mode('pastLaser').onchange=()=>{this.flags.history=Number(mode('pastLaser').value);refresh()}
  el('recordSpin').onclick=()=>{
   const k=this.k!.laser
   const end=this.tick*this.dt-k.latency
   this.seek(Math.ceil((k.latency+(Math.max(0,Math.floor(end*k.hz+1e-8))+1)/k.hz)/this.dt-1e-8))
  }
  el('showEcho').onclick=()=>{this.bathView=true;this.swap();refresh()}
  el('showLight').onclick=()=>{this.bathView=false;this.swap();refresh()}
  for(const id of ['depthBeam','errorBeam']){
   el(id).onclick=()=>{
    mode('mode').value=id==='depthBeam'?'sonar:depth':'sonar:error'
    mode('mode').dispatchEvent(new Event('change'))
   }
  }
  el('recordBeam').onclick=()=>{
   const s=this.k!.sonar!
   const emitted=Math.max(0,Math.floor((this.tick*this.dt-s.latency-2*s.maximum/s.c)*s.hz+1e-6))
   const time=(emitted+1)/s.hz+s.latency+2.1*s.maximum/s.c
   this.seek(Math.ceil(time/this.dt+1e-7))
  }
  el('noProbe').onclick=()=>{this.focus=undefined;refresh()}
  for(const stream of ['optic','spin','echo'] as const){
   const surface=el<HTMLCanvasElement>(stream)
   const select=(x:number,y:number)=>{
    if(stream==='optic'?!this.image||this.layer==='right':stream==='echo'?!this.bath:!this.scan)return
    const show=!this.focus
    this.focus={stream,x:Math.max(0,Math.min(surface.width-1,Math.floor(x))),y:Math.max(0,Math.min(surface.height-1,Math.floor(y)))}
    refresh()
    if(show&&!wide.matches)probe.scrollIntoView({block:'nearest'})
   }
   surface.onclick=e=>select(e.offsetX/surface.clientWidth*surface.width,e.offsetY/surface.clientHeight*surface.height)
   surface.onkeydown=e=>{
    const d:Record<string,[number,number]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}
    const offset=d[e.code]
    if(offset){
     e.preventDefault();e.stopPropagation()
     const p=this.focus?.stream===stream?this.focus:{x:surface.width/2,y:surface.height/2}
     select(p.x+offset[0],p.y+offset[1])
    }
   }
  }
 }
 private swap(){
  this.focus=undefined
  const wet=this.bathView
  el('senseSelector').hidden=!this.k?.sonar
  el('lightPane').hidden=wet;el('echoPane').hidden=!wet
  for(const [key,ready] of [['showEcho',wet],['showLight',!wet]] as const){
   el(key).classList.toggle('active',ready)
   el(key).setAttribute('aria-pressed',String(ready))
  }
  if(this.k)set('sensorTag',wet?'MBES':this.k.camera.matcher?'STEREO':'RGB-D')
  el('sensing').querySelector('.scopes')!.scrollTop=0
 }
 private choose(layer:Layer){
  this.layer=layer
  if(layer==='right'&&this.focus?.stream==='optic')this.focus=undefined
  el('optic').classList.toggle('noProbe',layer==='right')
  this.image=undefined
  for(const b of el('sensorLayers').querySelectorAll('button')){
   b.classList.toggle('active',b.dataset.layer===layer)
   b.setAttribute('aria-pressed',String(b.dataset.layer===layer))
  }
 }
 bind(lab:Lab){
  this.k=lab.rig.sensors?.config
  this.image=this.scan=this.focus=this.bath=undefined
  for(const id of ['expImage','expRight','expDepth','expTruth','expCloud','expSensor'])el(id).hidden=!this.k||id==='expRight'&&!this.k.camera.matcher
  el('expMap').hidden=!this.k?.mapSpacing
  el('expEcho').hidden=!this.k?.sonar
  this.bathView=!!this.k?.sonar;this.depth=lab.p.depth
  this.swap()
  if(!this.k)return
  el('sensing').querySelector('.scopes')!.scrollTop=0
  this.dt=lab.dt
  const c=this.k.camera,s=this.k.laser
  const visible=Object.keys(layers).filter(k=>c.matcher||k!=='right') as Layer[]
  el('sensorLayers').innerHTML=visible.map(k=>'<button data-layer="'+k+'">'+layers[k]+'</button>').join('')
  for(const n of el('sensorLayers').querySelectorAll('button'))n.onclick=()=>{this.choose(n.dataset.layer as Layer);this.refresh()}
  this.choose(visible.includes(this.layer)?this.layer:'rgb')
  if(this.k.sonar)set('echoFormat',this.k.sonar.rows+' × '+this.k.sonar.columns+' · '+this.k.sonar.hz+' Hz')
  set('cameraName',c.matcher?'双目相机 · '+c.matcher.directions+' 路':'深度相机')
  set('laserName',s.angles.length+' 线'+(s.sector?'扇扫雷达':'激光雷达'))
  for(const option of mode('pastLaser').options)option.textContent=option.value+(s.sector?' 帧':' 圈')
  mode('pastLaser').setAttribute('aria-label',s.sector?'累积扇扫帧数':'累积扫描圈数')
  set('opticFormat',c.intrinsics.width+' × '+c.intrinsics.height+' · '+c.hz+' Hz')
  set('spinFormat',s.columns+' × '+s.angles.length+' · '+s.hz+' Hz')
  const o=el<HTMLCanvasElement>('optic'),l=el<HTMLCanvasElement>('spin')
  o.width=c.intrinsics.width;o.height=c.intrinsics.height;l.width=s.columns;l.height=s.angles.length
 }
 private probe(s:Sweep|undefined,f:CameraFrame|undefined):Probe|undefined{
  const k=this.k!,u=this.focus
  el('opticCursor').hidden=el('spinCursor').hidden=el('echoCursor').hidden=true
  const active=!!u&&!!(u.stream==='optic'?f:u.stream==='echo'?this.bath:s)
  el('probe').hidden=!active
  el('sampleHelp').hidden=active
  if(!u||!active)return
  let id:number,t:number,p:number,a:number,b:number,label:string,extra:string,hit:Probe|undefined
  const {x,y,stream}=u
  if(stream==='echo'&&this.bath&&k.sonar){
   const w=this.bath,g=k.sonar,row=g.rows-y-1
   p=x+row*g.columns;id=0;t=w.start
   a=w.time[p]?-w.point[3*p+1]:0;b=-w.truth[3*p+1]
   if(w.time[p])hit={origin:w.position,point:[w.point[p*3],w.point[p*3+1],w.point[p*3+2]]}
   label='静水面测深 · '+((g.aft+(g.front-g.aft)*row/(g.rows-1))*180/Math.PI).toFixed(0)+'° / '+((2*x/(g.columns-1)-1)*g.halfBeam*180/Math.PI).toFixed(0)+'°'
   extra='往返 '+(w.time[p]?(w.time[p]*1e3).toFixed(3)+' ms · '+w.range[p].toFixed(3)+' m':'无回波')
  }else if(stream==='optic'&&f){
   p=x+y*k.camera.intrinsics.width;id=f.objects[p];t=f.start
   a=f.depth[p];b=f.truth[p]
   const truth=this.layer==='truth'
   const point=frameDepth(f,k.camera.intrinsics,p,!truth)
   if(point)hit={origin:f.pose.p,point}
   label='像素 '+px(x)+' / '+px(y)
   extra='轴向 · 置信度 '+(f.confidence[p]/255).toFixed(2)+(f.disparity?' · 视差 '+f.disparity[p].toFixed(2)+' px':'')
  }else if(s){
   const n=k.laser.angles.length,h=n-1-y
   p=x*n+h;id=s.objects[p];t=sampleTime(s,k.laser,p)
   a=s.range[p];b=s.truth[p]
   const point=lidarPoint(s,k.laser,p,false,this.flags.deskew)
   if(point)hit={origin:rayPose(s,this.flags.deskew?x:k.laser.columns-1).p,point}
   label='列 '+px(x)+' / 线 '+h
   extra='量程 · 强度 '+s.intensity[p].toPrecision(3)
  }else return
  cursor(stream,x,y)
  set('probeTarget',stream==='echo'?label:(id?k.objects[id]:'无参考表面')+' · '+label)
  set('actual',fmt(a));set('ideal',fmt(b));set('delta',a&&b?((a-b)*1000).toFixed(1)+' mm':'—')
  set('probeData',clock(t)+' · '+extra)
  return hit
 }
 update(frames:Frame[],index:number){
  const scan=this.view.scan,k=this.k
  if(!scan||!k)return
  if(el('workspace').dataset.space!=='sense'){scan.root.visible=false;return}
  const f=frames[index],{image,sweep}=lastSensors(frames,index),v=f.values
  this.tick=f.tick
  if(k.sonar){
   const e=lastEcho(frames,index),err=this.view.mode==='sonar:error'
   if(e&&(this.bath!==e||this.bathError!==err))bottom(e,k,err,this.depth)
   this.bath=e;this.bathError=err
   el('echo').style.visibility=e?'visible':'hidden'
   el('echoNo').hidden=!!e;el('echoScale').hidden=!e
   el('depthBeam').classList.toggle('active',this.view.mode==='sonar:depth')
   el('errorBeam').classList.toggle('active',err)
   set('echoTime',e?'#'+px(e.id)+'   '+clock(e.start):'等待发射')
   set('echoQuality',e?e.valid+' / '+e.time.length+' 束':'')
   set('echoLag',e?(v.stale?'过期或无效 · ':'')+((f.time-e.start)*1000).toFixed(0)+' ms':'—')
   set('measuredC',v.cUsed.toFixed(1)+' m/s')
   set('measuredN',String(v.soundings))
   set('pingError',v.beams?v.pingRMSE.toFixed(2)+' mm':'—')
  }
  if(image&&this.image!==image)inspection(image,k,this.layer)
  if(sweep&&this.scan!==sweep)panorama(sweep,k,this.flags.color)
  this.image=image;this.scan=sweep
  for(const [id,packet] of [['optic',image],['spin',sweep]] as const){
   el(id).style.visibility=packet?'visible':'hidden'
   el(id+'No').hidden=!!packet
   if(!packet)colorbar(id+'Scale','')
   set(id+'Time',packet?'#'+px(packet.id)+'   '+clock(packet.end):'等待采样')
  }
  el('recordSpin').hidden=!!sweep
  if(!sweep)set('recordSpin',k.laser.sector?'采集扇扫帧':v.laserDrops?'采集下一圈':'采集首圈')
  if(!sweep)set('spinNo',k.laser.sector?'等待扇扫帧':v.laserDrops?'整圈丢失 · 等待下圈':'等待首圈扫描')
  if(!image)set('opticNo',v.cameraDrops?'图像丢失 · 等待新帧':'等待相机帧')
  set('opticQuality',!image?'':this.layer==='right'?'测深基于左目':v.depthCoverage.toFixed(1)+'% · '+(v.depthValid?v.depthMAE.toFixed(1)+' mm':'—'))
  set('spinQuality',!sweep?'':v.laserHits+' 点 · '+(v.laserHits?v.laserMAE.toFixed(1)+' mm':'—'))
  el('spinQuality').title='有效点数与量程平均绝对误差'
  el('opticQuality').title='有几何参考的像素中测量有效的比例与平均绝对误差。无参考误测 '+v.depthPhantom+' 点'
  if(!this.focus){
   const msg=this.bathView?'点选波束，检查水深、传播时间和斜距':!!image&&!!k.camera.matcher&&this.layer==='error'?'红色为无参考误测 · '+v.depthPhantom+' 点 · '+v.depthPhantomRate.toFixed(1)+'%':'点选图像或扫描图，检查单次测量'
   const node=el('sampleHelp')
   if(node.dataset.msg!==msg){node.innerHTML=icon('Crosshair')+' '+msg;node.dataset.msg=msg}
  }
  scan.show(this.bathView?{...this.flags,cloud:false}:this.flags,sweep,this.bathView?undefined:image,frames,index,this.probe(sweep,image))
 }
}
