import {fleetMap} from '../hydro/fleet-wake.ts'
import {tracePosition} from '../hydro/fleet-record.ts'
import * as T from 'three'
import {fixtureMaterial,ScanOverlay} from './range.ts'
import {Bathymetry,surveyBed} from './bathymetry.ts'
import {ElevationView} from './elevation.ts'
import {Guidance} from './guidance.ts'
import {fieldCamera,isFieldAngle,type FieldAngle} from './field-camera.ts'
import {boresight,isEye,stereoPose,stereoRig,type Eye} from './boresight.ts'
import {inspectionPoints,detailTarget,type TrackingDetail} from './robot-closeup.ts'
import {Footing} from './sites/footing.ts'
import {apron} from './sites/apron.ts'
import {worksite} from './sites/worksites.ts'
import {operationSite} from './sites/operation.ts'
import {desert} from './sites/desert.ts'
import {Lofted} from './sites/lofted.ts'
import {Dunes} from './sites/dunes.ts'
import {TireDisplay} from './tread.ts'
import {rasterScale,type DisplaySize} from './resolution.ts'
import {SiteShade} from './sites/shade.ts'
import {archipelago} from './sites/archipelago.ts'
import {harbour} from './sites/harbour.ts'
import {Daylight} from './sky-light.ts'
import {jetView,type SurfaceWash} from '../hydro/wash.ts'
function flightTag(id:string){
 const c=document.createElement('canvas');c.width=144;c.height=76
 const ctx=c.getContext('2d')!
 ctx.fillStyle='#08252b';ctx.beginPath();ctx.roundRect(4,3,136,60,15);ctx.fill()
 ctx.fillStyle='#caff67';ctx.font='bold 44px monospace';ctx.textAlign='center'
 ctx.fillText('A'+id.slice(-2),72,49)
 ctx.beginPath();ctx.moveTo(62,63);ctx.lineTo(82,63);ctx.lineTo(72,75);ctx.fill()
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
 const tag=new T.Sprite(new T.SpriteMaterial({map,depthWrite:false,toneMapped:false}))
 tag.scale.set(1.17,.62,1);tag.center.set(.5,-.34)
 tag.layers.set(7) // Only the main camera sees flight IDs, never the water reflection.
 tag.userData.guide=true;return tag
}
import {OceanView} from './ocean.ts'
import {coastalSamples} from './shore-grid.ts'
import {bearing} from './bearing.ts'
import {buildTerrain} from './terrain.ts'
import {Instances} from './instances.ts'
import {Film} from './film.ts'
import {FieldView} from './fields.ts'
import {theme,monochrome,spectral} from '../ui/themes.ts'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {illuminate,floorGrid,dropBench} from './studio.ts'
import {mesh,primitive,finish,testBall,dispose} from './resources.ts'
import type {ExposurePoint} from '../experiments/shutter.ts'
import type {Lab,Frame} from '../experiments/lab.ts'
import type {V} from '../math/linear.ts'
import {skinGeometry,CadBank,CadView,mechanismMotion,gearModel,linkModel} from './cad.ts'

export type Mode=`sonar:${string}`|`map:${string}`|'navigation'|'solid'|'wire'|'collision'|'velocity'|'acceleration'|'contact'|'com'|'xray'|'mesh'|'pure'|'jet'|'wash'|'wake-level'|'wake-jet'|'ruts'|'grains'|'path'|'particles'|'wet'|`field:${string}`|`glyph:${string}`
export class Viewport{
 scene=new T.Scene();camera=new T.PerspectiveCamera(34,1,.001,200)
 bounds={width:0,height:0,right:0}
 film:Film;renderer:T.WebGLRenderer;controls:OrbitControls;host:HTMLElement
 daylight=new Daylight(()=>this.dirty=true)
 lights:ReturnType<typeof illuminate>;world=new T.Group()
 objects=new Map<string,T.Group>()
 instances?:Instances
 tires?:TireDisplay
 useInstances=true
 displaySize:DisplaySize='balanced'
 cad=new Map<string,CadView>();motion?: (f:ExposurePoint)=>void
 explode=0;cut=false;section=false;sectionPlane=new T.Plane();hiddenParts=new Set<string>()
 shells=new Map<string,T.Group>();colliders=new Map<string,T.Group>()
 paths=new Map<string,T.Line>()
 vectors=new Map<string,T.ArrowHelper>()
 helpers=new Map<string,T.AxesHelper>()
 azimuth?:ReturnType<typeof bearing>;annotations=true
 scan?:ScanOverlay;sonar?:Bathymetry;guidance?:Guidance;elevation?:ElevationView
 terrain?:(depth?:Float32Array,film?:number)=>void
 field?:FieldView;ocean?:OceanView
 stage=new T.Group()
 details:TrackingDetail[]=[];detail=-1
 axesGuide?:T.Group;showAxesGuide=false
 stereo?:ReturnType<typeof stereoRig>;reticle=document.createElement('div')
 updateMission?:(frame:Frame)=>void
 fieldAngle?:FieldAngle|Eye;footing?:Footing;scanVisible=false
 surveyGrid?:T.Group;exterior?:T.Group;dunes?:Dunes;siteShade?:SiteShade
 loft?:Lofted;onGrain?:(sample:NonNullable<ReturnType<Lofted['probe']>>)=>void
 onRut?:(probe:ReturnType<Dunes['probe']>)=>void
 mode:Mode='solid';follow=false;traces=true;grid=true;followOffset=new T.Vector3()
 onFleetMap?:(value:number,mode:Mode)=>void
 onWake?:(probe:ReturnType<SurfaceWash['probe']>)=>void
 jetFocus?:{target:T.Vector3;eye:T.Vector3;body:T.Vector3}
 volumeFocus?:{target:T.Vector3;eye:T.Vector3;body:T.Vector3}
 lab!:Lab;primary='';span=1;eye:V=[1,1,1];look:V=[0,0,0]
 selected='';part='';onPick?:(id:string,part?:string)=>void;onMeasure?:(length:number)=>void;onWaterPath?:(length:number,approximate:boolean)=>void;onCell?:(index:number)=>void
 boxHelper=new T.Box3Helper(new T.Box3(),0x6feed7)
 focusing=false;onFocusPlane?:(depth:number)=>void
 measuring=false;startActual?:T.Vector3;start?:T.Vector3;measureLine?:T.Line
 ray=new T.Raycaster();pointer=new T.Vector2();dirty=true;lastFrame?:Frame
 axesCanvas:HTMLCanvasElement;contactArrows:T.ArrowHelper[]=[]
 constructor(host:HTMLElement,axes:HTMLCanvasElement){
  this.host=host;this.axesCanvas=axes
  this.camera.layers.enable(7)
  this.renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'})
  this.renderer.shadowMap.enabled=true
  this.renderer.shadowMap.type=T.PCFShadowMap;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.04
  this.renderer.outputColorSpace=T.SRGBColorSpace
  this.renderer.domElement.className='viewport'
  host.prepend(this.renderer.domElement)
  this.reticle.className='eyeView';this.reticle.hidden=true;host.append(this.reticle)
  this.film=new Film(this.renderer)
  this.renderer.domElement.addEventListener('webglcontextrestored',()=>{this.film.release();this.siteShade?.invalidate();this.dirty=true})
  this.controls=new OrbitControls(this.camera,this.renderer.domElement)
  this.controls.enableDamping=true;this.controls.dampingFactor=.15;this.controls.maxPolarAngle=Math.PI*.498
  // A single click is a field probe. Wait for an actual drag before
  // releasing the tracking camera or changing the projection.
  let x=0,y=0,probing=false
  const canvas=this.renderer.domElement
  const release=()=>{
   if(!this.fieldAngle)return
   if(this.fieldAngle==='pilot'||isEye(this.fieldAngle))this.orient('home')
   else{
    const fleet=this.lab.def.id==='fleet'
    const factor=Math.tan(this.camera.fov*Math.PI/360)/Math.tan(34*Math.PI/360)
    this.leaveFieldCamera()
    if(fleet)this.camera.position.sub(this.controls.target).multiplyScalar(factor).add(this.controls.target)
   }
  }
  canvas.addEventListener('pointerdown',e=>{
   x=e.clientX;y=e.clientY
   probing=e.isPrimary&&e.button===0&&this.lab?.def.id==='fleet'
  },true)
  canvas.addEventListener('pointermove',e=>{
   if(probing&&Math.hypot(x-e.clientX,y-e.clientY)>=4){probing=false;release()}
  },true)
  canvas.addEventListener('pointercancel',()=>{probing=false})
  this.controls.addEventListener('start',()=>{if(!probing)release()})
  this.controls.addEventListener('change',()=>{this.dirty=true})
  this.lights=illuminate(this.scene,this.renderer)
  this.scene.add(this.world,this.boxHelper);this.boxHelper.visible=false
  new ResizeObserver(()=>this.resize()).observe(host)
  this.resize()
  canvas.addEventListener('pointerup',e=>{
    probing=false
    if(Math.hypot(x-e.clientX,y-e.clientY)<4&&e.button===0)this.pick(e)
  })
 }
 get site(){
  const active=this.grid&&(this.mode==='solid'||jetView(this.mode)||fleetMap(this.mode))&&!this.section&&!this.cut&&!this.explode&&this.host.parentElement?.dataset.space!=='cad'
  return active?this.lab?.rig.site:undefined
 }
 relight(){
  this.lights(this.look,this.span,this.daylight,this.site)
  this.ocean?.dispose();this.ocean=undefined
  this.dunes?.dispose();this.dunes=undefined
  this.siteShade?.dispose();this.siteShade=undefined
  dispose(this.stage);this.stage=new T.Group();this.world.add(this.stage)
  this.footing=undefined;this.updateMission=undefined
  this.terrain=undefined;this.surveyGrid=undefined;this.exterior=undefined;this.loft=undefined
  if(this.lab.rig.site){
   const root=this.exterior=new T.Group()
   const redraw=()=>{this.dirty=true}
   this.stage.add(root)
   if(this.lab.rig.mission)this.updateMission=operationSite(root,this.lab,redraw)
   if(this.lab.rig.site==='apron'){
    root.userData.body='gates'
    apron(root,redraw)
   }
   if(this.lab.rig.site==='viaduct'||this.lab.rig.site==='plant'){
    worksite(root,this.stage,this.lab.rig.terrain!,redraw,this.lab.rig.site==='viaduct')
    if(this.lab.rig.terrain!.deck)this.footing=new Footing(this.stage)
   }
   if(this.lab.rig.site==='dunes'){
    root.userData.body='survey'
    desert(root,this.lab.rig.terrain!,redraw)
    this.dunes=new Dunes(this.stage,this.lab.rig.terrain!,redraw)
    this.siteShade=new SiteShade({x:29,z:-2,length:84,width:32,height:46,pixels:4096})
    this.dunes.receive(this.siteShade)
    if(this.lab.rig.grains)this.loft=new Lofted(this.stage)
   }
   if(this.lab.rig.site==='harbour'){
    root.userData.body='moorings'
    if(this.lab.def.id!=='fleet')harbour(root,redraw,this.lab.p.depth)
    else if(this.lab.p.chart)this.updateMission=archipelago(root,this.lab.p.chart,this.lab.rig.ocean!.spec.length/coastalSamples,redraw,()=>!this.fieldAngle||this.fieldAngle==='wide')
   }
  }
  if(this.lab.rig.ocean){
   const bed=new T.Group()
   bed.position.y=-this.lab.rig.ocean.spec.depth;this.stage.add(bed)
   const {plane}=floorGrid(bed,this.span)
   plane.userData.seabedWidth=this.span*32
   if(this.lab.rig.site){
    const m=plane.material as T.MeshStandardMaterial
    m.map?.dispose();m.map=null;m.roughness=1;m.metalness=0
    m.color.setHex(0x817d62);m.envMapIntensity=.76
   }
   this.ocean=new OceanView(this.stage,this.lab.rig.ocean,!!this.lab.rig.site,this.lab.def.id==='fleet'?this.lab.p.chart:undefined)
  }else if(this.lab.rig.terrain){
   if(!this.dunes&&!this.lab.rig.terrain.trail&&!this.lab.rig.terrain.deck)this.terrain=buildTerrain(this.stage,this.lab.rig.terrain)
  }
  else if(this.lab.rig.site==='apron'){
   const axes=this.surveyGrid=new T.Group()
   this.stage.add(axes);floorGrid(axes,Math.max(this.span,3))
  }
  else if(this.lab.def.id!=='incline')floorGrid(this.stage,this.span)
  if(this.lab.def.id==='drop')dropBench(this.stage,this.lab.p.h,this.lab.p.r,this.span)
  this.stage.visible=this.grid
  this.azimuth=bearing(this.stage,this.lab)
  for(const cad of this.cad.values())cad.recolor()
  for(const [id,path] of this.paths)(path.material as T.LineBasicMaterial).color.set(id===this.primary?theme().chart:theme().compare)
  ;(this.boxHelper.material as T.LineBasicMaterial).color.set(theme().accent)
  if(this.lastFrame&&this.ocean)this.ocean.update(this.lastFrame,this.mode,!!this.explode,!!this.objects.get('ship')?.visible)
  this.dirty=true
 }
 resize(){
  const w=this.host.clientWidth,h=this.host.clientHeight
  if(!w||!h)return
  const ratio=rasterScale(this.displaySize,w,h,devicePixelRatio,this.renderer.capabilities.maxTextureSize)
  if(ratio!==this.renderer.getPixelRatio())this.renderer.setPixelRatio(ratio)
  if(this.renderer.domElement.clientWidth!==w||this.renderer.domElement.clientHeight!==h||this.renderer.domElement.width!==Math.floor(w*this.renderer.getPixelRatio())||this.renderer.domElement.height!==Math.floor(h*this.renderer.getPixelRatio()))this.renderer.setSize(w,h,false)
  const root=this.host.parentElement!,space=root.dataset.space
  const full=root.classList.contains('full'),panel=!full&&!root.classList.contains('folded')&&w>640
  const right=panel?document.getElementById('right')!.getBoundingClientRect().left:w
  this.bounds={width:w,height:h,right}
  const left=full||w<680?0:space==='sim'?Math.min(w*.18,284):Math.min(w*.09,150)
  const legend=document.getElementById('legend')
  const top=full?0:Math.max(50,document.querySelector('header')!.clientHeight)+((fleetMap(this.mode)||jetView(this.mode)||this.mode==='ruts'||this.mode==='grains'||this.mode.startsWith('sonar:')||this.mode.startsWith('map:')||this.mode==='navigation'||this.mode==='wet'||this.mode==='path'||this.mode.startsWith('glyph:')||this.mode.startsWith('field:'))&&legend&&w>=880?62:0)
  const bottom=full?h:document.querySelector('.viewbar')!.getBoundingClientRect().top
  const width=right-left,room=bottom-top
  const cx=(left+right)/2,cy=(top+bottom)/2
  this.camera.aspect=w/h
  this.camera.zoom=full?Math.min(1,w/h):Math.max(.12,Math.min(1.12,(room/h)*1.34,width/(h*1.22)))
  // Keep the whole calibrated image rectangle visible. The area
  // outside the guide is context for the operator.
  this.reticle.hidden=true
  if(this.stereo&&isEye(this.fieldAngle)&&this.lastFrame){
   const ratio=this.stereo.aspect
   const fh=Math.max(1,Math.min((width-32)/ratio,room-38)),fw=fh*ratio
   this.camera.zoom=fh/h
   this.reticle.hidden=false
   const leftEye=this.fieldAngle==='leftEye'
   this.reticle.dataset.side=leftEye?'left':'right'
   this.reticle.textContent=(leftEye?'L  左目':'R  右目')+'   /   装配预览   '+this.lastFrame.values.eyePitch.toFixed(1)+'°    ·    V 换眼   1 返回'
   Object.assign(this.reticle.style,{width:fw+'px',height:fh+'px',left:(cx-fw/2)+'px',top:(cy-fh/2)+'px'})
  }
  this.camera.setViewOffset(w,h,w*.5-cx,h*.5-cy,w,h)
  this.camera.updateProjectionMatrix();this.dirty=true
 }
 load(lab:Lab){
  const sameModel=this.lab?.def.id===lab.def.id
  const prevDetail=sameModel?this.detail:-1
  if(!sameModel)this.showAxesGuide=false
  this.axesGuide=undefined
  const previous=sameModel&&this.lab?.rig.site===lab.rig.site?this.fieldAngle:undefined
  this.leaveFieldCamera();this.stereo=undefined
  this.scanVisible=!!lab.rig.terrain?.deck&&lab.p.edgeAt<5
  this.volumeFocus=undefined;this.jetFocus=undefined
  this.focusing=false;this.film.exposure.focus=0
  this.film.exposurePose=undefined;this.film.preparing=false;this.film.exposure.shutter=0
  this.tires?.dispose();this.tires=undefined
  this.instances?.dispose();this.instances=undefined
  this.field?.dispose();dispose(this.world);this.world=new T.Group();this.scene.add(this.world)
  this.contactArrows=[];this.helpers.clear();this.objects.clear();this.shells.clear();this.colliders.clear();this.paths.clear();this.vectors.clear()
  this.lab=lab;this.primary=lab.rig.primary.id;this.selected='';this.part='';this.section=false;this.renderer.localClippingEnabled=false;this.lastFrame=undefined
  this.details=inspectionPoints(lab);this.detail=-1
  this.cad.clear();this.hiddenParts.clear();this.explode=0;this.cut=false;this.motion=mechanismMotion(this.world,lab.def.id)
  this.measureLine=undefined;this.start=undefined
  const {eye,look,span,followOffset}=lab.def.camera(lab.p)
  this.followOffset.set(...(followOffset??[0,0,0]))
  this.eye=eye;this.look=look;this.span=span;this.lights(look,span)
  this.camera.near=Math.max(1e-5,span*.0004);this.camera.far=lab.rig.site?Math.max(175,span*60):span*60;this.camera.updateProjectionMatrix()
  this.controls.minDistance=span*.025;this.controls.maxDistance=lab.rig.site?Math.max(46,span*8):span*(lab.def.id==='aerial'?20:8)
  this.relight()
  const bank=new CadBank()
  bank.fixedFinishes=((!!lab.p.outfit||lab.def.platform==='ugv')&&(lab.def.platform??lab.def.id)==='ugv')||this.details.length>0
  for(const v of lab.rig.visuals){
   if(v.style==='ground')continue
   const b=lab.w.get(v.id),g=new T.Group(),shell=new T.Group(),coll=new T.Group()
   g.name=v.id;g.userData.body=v.id;g.visible=!v.hidden;this.world.add(g);g.add(shell,coll)
   this.objects.set(v.id,g);this.shells.set(v.id,shell);this.colliders.set(v.id,coll)
   if(lab.def.id==='fleet'&&v.id.startsWith('air'))shell.add(flightTag(v.id))
   const assembly=lab.rig.assemblies?.[v.id]
   const custom=assembly||v.style==='installation'||['gear','pinion','link'].includes(v.style??'')
   if(assembly){
    const cad=new CadView(shell,assembly,bank)
    cad.cacheRest=!!lab.rig.site&&!lab.rig.grid?.skin&&!lab.rig.grid?.panels
    this.cad.set(v.id,cad)
    for(const entry of cad.entries){
     const m=entry.mesh.material as T.Material
     m.clippingPlanes=[this.sectionPlane]
     m.clipShadows=true
    }
   }
   else if(v.style==='gear'||v.style==='pinion')gearModel(shell,v.style==='gear'?30:20,v.color)
   else if(v.style==='link')linkModel(shell,v.color)
   for(const c of b.colliders){
    if(c.shape.kind==='plane')continue
    if(!custom){
     const m=mesh(shell,primitive(c.shape),v.id==='shelf'||v.id==='slope'?surveyBed():v.style==='ball'?testBall(v.color):lab.rig.sensors?fixtureMaterial(v.color,v.style):finish(v.color),c.offset)
     m.quaternion.set(...c.q)
    }
    const cmesh=mesh(coll,c.refinement?skinGeometry(c.refinement):primitive(c.shape,false),new T.MeshBasicMaterial({color:0x62eddb,wireframe:true,transparent:true,opacity:.7}),c.offset)
    cmesh.userData.tag=c.tag
    cmesh.quaternion.set(...c.q);cmesh.castShadow=false
   }
   const helper=new T.AxesHelper(span*.09);g.add(helper);this.helpers.set(v.id,helper)
   const arrow=new T.ArrowHelper(new T.Vector3(0,1,0),new T.Vector3(),1,0x61efc9);this.vectors.set(v.id,arrow);this.world.add(arrow)
   if(b.mass>0||lab.rig.bodyFrames&&assembly){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(642*3),3).setUsage(T.DynamicDrawUsage))
    const line=new T.Line(geometry,new T.LineBasicMaterial({color:v.id===this.primary?theme().chart:theme().compare,transparent:true,opacity:.68}))
    line.frustumCulled=false;this.paths.set(v.id,line);this.world.add(line)
   }
  }
  if(this.details.length){
   const id=this.details[0].link
   this.axesGuide=boresight(this.objects.get(id)!,this.cad.get(id)!.model)
   this.stereo=stereoRig(lab,id)
  }
  if(this.cad.size&&!lab.def.project){
   const members=[...this.cad.values()].flatMap(g=>g.entries.map(e=>e.mesh))
   const anchor=this.objects.get(this.primary)?.position??new T.Vector3()
   this.instances=new Instances(this.world,members,anchor,Math.min(25,4*this.span),!!lab.rig.site&&this.renderer.extensions.has('WEBGL_multi_draw'))
   if(this.ocean)this.instances.reflectionY=0
  }
  if((lab.def.platform??lab.def.id)==='ugv'&&(lab.p.outfit||lab.def.platform==='ugv')&&lab.rig.terrain?.sand){
   this.tires=new TireDisplay(lab.rig.terrain,lab.p.tread,this.cad)
  }
  const grid=lab.rig.grid
  this.field=grid?new FieldView(grid,grid.owner?this.shells.get(grid.owner)!:this.world,this.span):undefined
  if(this.field?.grid.skin||this.field?.grid.panels)for(const m of [this.field.paint,this.field.plain,this.field.wire])m.clippingPlanes=[this.sectionPlane]
  this.guidance=lab.def.id==='aerial'&&lab.rig.field?new Guidance(this.world,lab.rig.field()):undefined
  const spacing=lab.rig.sensors?.config.mapSpacing
  const sonar=lab.rig.sensors?.config.sonar
  this.sonar=sonar?new Bathymetry(this.world,sonar,lab.p.depth):undefined
  this.elevation=spacing?new ElevationView(this.world,spacing,lab.def.id==='stair'):undefined
  this.scan=lab.rig.sensors?new ScanOverlay(this.world,lab.rig.sensors.config):undefined
  this.stage.visible=this.grid;this.orient('home');this.lastFrame=lab.frame()
  this.setMode(this.mode);this.update(this.lastFrame,[],0)
  if(previous&&this.mode==='solid')this.orient(previous)
  else if(prevDetail>=0&&prevDetail<this.details.length){this.detail=prevDetail-1;this.nextDetail()}
 }
 setMode(mode:Mode){
  if(this.fieldAngle&&mode!=='solid'&&mode!=='pure'&&!fleetMap(mode))this.orient('home')
  const showPack=!!this.field?.grid.overlay&&!!this.field.volume&&(mode.startsWith('field:')||mode.startsWith('glyph:'))
  if(!showPack&&this.volumeFocus)this.inspectVolume(false)
  this.mode=mode
  if(this.lastFrame&&(this.lab.rig.wash||this.dunes)&&(jetView(mode)||mode==='ruts')!==!!this.jetFocus){
   const body=new T.Vector3(...this.lastFrame.bodies[this.primary].p)
   if(jetView(mode)||mode==='ruts'){
    this.jetFocus={target:this.controls.target.clone(),eye:this.camera.position.clone(),body}
    this.orient('top')
   }else if(this.jetFocus){
    const b=this.jetFocus,off=this.follow?body.sub(b.body):new T.Vector3()
    this.camera.position.copy(b.eye).add(off);this.controls.target.copy(b.target).add(off)
    this.controls.update();this.jetFocus=undefined
   }
  }
  for(const [id,g] of this.shells){
   g.visible=mode!=='collision'
   this.colliders.get(id)!.visible=mode==='collision'
   this.helpers.get(id)!.visible=mode==='com'
   g.traverse(o=>{if(o instanceof T.Mesh){
    const m=o.material as T.MeshStandardMaterial
    if(!('originalOpacity' in m.userData)){m.userData.originalOpacity=m.opacity;m.userData.originalTransparent=m.transparent;m.userData.originalWrite=m.depthWrite}
    const packContext=showPack&&!!o.userData.part
    const alpha=mode==='xray'||packContext||m.userData.originalTransparent
     if(m.transparent!==alpha)m.needsUpdate=true
     m.wireframe=mode==='wire';m.transparent=alpha
    m.opacity=packContext?.105:mode==='xray'?.3:m.userData.originalOpacity
    m.depthWrite=packContext||mode==='xray'?false:m.userData.originalWrite
   }})
  }
  this.dirty=true
 }
 volumeCenter(f:Frame){
  const b=f.bodies[this.primary]
  return new T.Vector3(...this.field!.volume!.spec.center).applyQuaternion(new T.Quaternion(...b.q)).add(new T.Vector3(...b.p))
 }
 inspectVolume(active:boolean){
  const f=this.lastFrame,u=this.field?.volume
  if(!f||!u||active===!!this.volumeFocus)return
  const body=new T.Vector3(...f.bodies[this.primary].p)
  if(active){
   this.volumeFocus={target:this.controls.target.clone(),eye:this.camera.position.clone(),body}
   this.orient('home')
  }else if(this.volumeFocus){
   const b=this.volumeFocus,off=this.follow?body.sub(b.body):new T.Vector3()
   this.camera.position.copy(b.eye).add(off);this.controls.target.copy(b.target).add(off)
   this.controls.update();this.volumeFocus=undefined
  }
  this.dirty=true
 }
 nextDetail(){
  if(!this.details.length||!this.lastFrame)return
  this.leaveFieldCamera()
  this.detail=(this.detail+1)%this.details.length
  const d=this.details[this.detail]
  this.controls.maxPolarAngle=Math.PI*(this.detail===0?.61:.498)
  this.follow=true
  this.controls.target.set(...detailTarget(this.lastFrame,d))
  this.camera.position.copy(this.controls.target).add(new T.Vector3(...d.offset))
  this.controls.update();this.dirty=true
  return d.title+'　'+(this.detail+1)+' / '+this.details.length
 }
 trackingCenter(f:Frame){
  if(this.detail>=0)return new T.Vector3(...detailTarget(f,this.details[this.detail]))
  const b=f.bodies[this.primary],p=new T.Vector3(...b.p)
  if(!this.jetFocus)return p.add(this.followOffset)
  const d=new T.Vector3(-1,0,0).applyQuaternion(new T.Quaternion(...b.q))
  d.y=0;p.y=0
  return p.addScaledVector(d.normalize(),this.dunes?.94:1.81)
 }
 leaveFieldCamera(){
  if(!this.fieldAngle)return
  const wasEye=isEye(this.fieldAngle)
  this.fieldAngle=undefined
  if(wasEye)this.resize()
  this.camera.up.set(0,1,0);this.camera.fov=34;this.camera.updateProjectionMatrix()
  this.dirty=true
 }
 setFollow(active:boolean){
  if(this.fieldAngle==='pilot'||isEye(this.fieldAngle))this.orient('home')
  else this.leaveFieldCamera()
  this.follow=active
 }
 private fieldPose(f:Frame){
  if(!this.fieldAngle)return
  const lens=isEye(this.fieldAngle)?stereoPose(this.stereo!,f,this.fieldAngle):fieldCamera(this.lab,f,this.fieldAngle),c=this.camera
  this.controls.target.set(...lens.look)
  c.position.set(...lens.eye);c.up.set(...lens.up);c.lookAt(this.controls.target)
  if(c.fov!==lens.fov){c.fov=lens.fov;c.updateProjectionMatrix()}
  c.updateMatrixWorld()
  this.dirty=true
 }
 orient(view:string){
  this.detail=-1;this.controls.maxPolarAngle=Math.PI*.498
  if(this.stereo&&this.lastFrame&&isEye(view)){
   this.fieldAngle=view;this.follow=true
   this.resize();this.fieldPose(this.lastFrame)
   return
  }
  if(isEye(this.fieldAngle))this.leaveFieldCamera()
  if(this.lab.rig.site&&this.lastFrame&&isFieldAngle(view)&&(view!=='surf'||(this.lab.def.id==='fleet'&&this.lab.p.chart))&&!this.jetFocus){
   this.fieldAngle=view;this.follow=view!=='wide'
   this.fieldPose(this.lastFrame)
   return
  }
  if(this.fieldAngle==='wide'&&view==='home')this.follow=!!this.lab.def.follow
  this.leaveFieldCamera()
  const target=new T.Vector3(...this.look),eye=new T.Vector3(...this.eye)
  let dist=eye.distanceTo(target)
  if(this.lab.def.follow&&this.lastFrame&&view!=='pad'){
   const point=this.trackingCenter(this.lastFrame)
   eye.add(point.clone().sub(target));target.copy(point)
  }
  if(this.volumeFocus&&this.lastFrame&&this.field?.volume){
   target.copy(this.volumeCenter(this.lastFrame));dist=2.05*Math.max(...this.field.volume.spec.size)
   eye.set(-.26,.9,1).normalize().multiplyScalar(dist).add(target)
  }
  if(this.jetFocus){dist=this.dunes?4:9.3;if(view==='home')view='top'}
  if(view==='pad'&&this.guidance){target.set(0,.86,0);eye.set(5.4,11.68,9.65)}
  if(view==='top')eye.copy(target).add(new T.Vector3(0,dist,.00001))
  if(view==='front')eye.copy(target).add(new T.Vector3(0,.0001,dist))
  if(view==='side')eye.copy(target).add(new T.Vector3(dist,.0001,0))
  if(view==='focus'&&!this.volumeFocus&&this.objects.has(this.selected||this.primary)){
   const box=new T.Box3().setFromObject(this.selectedObject()??this.shells.get(this.primary)!)
   if(!box.isEmpty()){
    box.getCenter(target)
    eye.copy(this.camera.position).sub(this.controls.target).normalize().multiplyScalar(box.getSize(new T.Vector3()).length()*1.6).add(target)
   }
  }
  this.controls.target.copy(target);this.camera.position.copy(eye);this.controls.update();this.dirty=true
 }
 selectedObject(){
  const panel=this.field?.panels.get(this.part)
  if(panel?.root.visible&&this.field?.group.visible)return panel.mesh
  if(this.field?.grid.skin?.part===this.part&&this.field?.group.visible&&this.field.shaded?.visible)return this.field.shaded
  return (this.part?this.cad.get(this.selected)?.entries.find(e=>e.part.name===this.part)?.mesh:undefined)??this.shells.get(this.selected)
 }
 select(id:string,part=''){this.selected=id;this.part=part;this.dirty=true}
 visible(id:string,show:boolean){
  if(id==='floor'){this.grid=show;this.stage.visible=show}
  else if(this.objects.has(id))this.objects.get(id)!.visible=show
  this.dirty=true
 }
 pick(e:PointerEvent){
  const rect=this.renderer.domElement.getBoundingClientRect()
  this.pointer.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2)
  this.ray.setFromCamera(this.pointer,this.camera)
  const group=this.mode==='collision'?this.colliders:this.shells
  const objects=[...group.values()].filter(o=>o.parent!.visible)
  if(this.measuring&&this.stage.visible)objects.push(this.stage)
  const volume=this.field?.volume
  const hits=this.ray.intersectObjects(objects,true)
  const through=!!volume&&this.field?.group.visible&&this.field?.grid.overlay&&volume.tiles.visible&&this.mode!=='collision'
  const tank=this.field?.tank
  const inspectWater=!!tank?.water.visible&&!!this.field?.group.visible&&(this.mode==='path'||this.measuring||this.focusing||e.altKey)
  const hit=(inspectWater?hits.find(h=>h.object===tank!.water):undefined)??(through?hits.find(h=>h.object===volume.tiles):undefined)??hits.find(h=>{
   if(!(h.object instanceof T.Mesh)||this.section&&h.object.userData.part&&this.sectionPlane.distanceToPoint(h.point)<0)return false
   for(let t:T.Object3D|null=h.object;t;t=t.parent)if(!t.visible)return false
   return h.object!==this.field?.arrows
  })
  if(!this.measuring&&this.mode==='grains'&&this.stage.visible&&this.loft){
   const p=this.loft.probe(this.pointer,this.camera,hit?.distance??Infinity)
   if(p){this.onGrain?.(p);return}
  }
  if(!this.measuring&&this.mode==='ruts'&&!hit&&this.stage.visible&&this.dunes){
   const h=this.ray.intersectObject(this.dunes.ground,true)[0]
   if(h)this.onRut?.(this.dunes.probe(h.point))
   return
  }
  if(!this.measuring&&fleetMap(this.mode)&&!hit&&this.stage.visible&&this.ocean?.response){
   const h=this.ray.intersectObject(this.ocean.surface.mesh,false)[0]
   if(h?.face&&h.barycoord){
    const {a,b,c}=h.face,{x,y,z}=h.barycoord,d=this.ocean.response.foam
    this.onFleetMap?.(x*d[a]+y*d[b]+z*d[c],this.mode)
   }
   return
  }
  if(!this.measuring&&jetView(this.mode)&&!hit&&this.stage.visible&&this.ocean?.open){
   const h=this.ray.intersectObject(this.ocean.surface.mesh,false)[0]
   this.onWake?.(h?this.ocean.open.sheet.probe(h.point.x,h.point.z):undefined)
   return
  }
  if(!this.measuring&&this.mode==='path'&&tank){
   if(hit?.object===tank.water)this.onWaterPath?.(tank.optics.probe(hit,this.ray.ray.direction),!tank.net.spec.plic)
   else this.onWaterPath?.(0,!tank.net.spec.plic)
   return
  }
  if(this.focusing||(e.altKey&&this.canExpose&&!this.measuring)){
   this.focusing=false
   if(hit&&this.canExpose){
    const depth=-hit.point.clone().applyMatrix4(this.camera.matrixWorldInverse).z
    this.film.exposure.focus=depth;this.film.exposure.quality='camera'
    this.onFocusPlane?.(depth);this.dirty=true
   }else this.onFocusPlane?.(0)
   return
  }
  if(this.measuring&&hit){
   const physical=volume?.physical(hit)??hit.point
   if(!this.start){this.start=hit.point;this.startActual=physical;if(this.measureLine)dispose(this.measureLine)}
   else{
    this.measureLine=new T.Line(new T.BufferGeometry().setFromPoints([this.start,hit.point]),new T.LineBasicMaterial({color:theme().mark,depthTest:false}))
    this.measureLine.renderOrder=12;this.world.add(this.measureLine);this.onMeasure?.(physical.distanceTo(this.startActual!));this.start=undefined
   }
   this.dirty=true;return
  }
  if(volume&&hit&&hit.object===volume.tiles&&hit.instanceId!==undefined){
   this.onCell?.(volume.indices[hit.instanceId]);return
  }
  let o:T.Object3D|null=hit?.object??null
  while(o&&!o.userData.body)o=o.parent
  this.onPick?.(o?.userData.body??'',hit?.object.userData.part)
 }
 update(f:Frame,history:Frame[],index:number,chosenContact?:number){
  this.motion?.(f);this.terrain?.(f.depth,f.values.film)
  this.azimuth?.(f,!this.site&&this.annotations&&this.mode==='solid'&&!this.explode&&this.host.parentElement?.dataset.space==='sim'&&!this.host.parentElement?.classList.contains('full'))
  if(!this.ocean?.response)this.ocean?.update(f,this.mode,!!this.explode||this.cut||this.section,!!this.objects.get('ship')?.visible)
  this.elevation?.update(f,history,index,this.mode)
  this.sonar?.update(f,history,index,this.mode,this.traces)
  this.guidance?.update(f,history,index,this.mode==='navigation',this.traces)
  if(f.field)this.field?.update(f.field,this.mode)
  this.renderer.localClippingEnabled=this.section
  if(this.section){
   const base=f.bodies[this.primary]
   this.sectionPlane.setFromNormalAndCoplanarPoint(new T.Vector3(0,0,-1).applyQuaternion(new T.Quaternion(...base.q)),new T.Vector3(...base.p))
  }
  for(const [id,s] of this.cad)s.update(this.explode,this.hiddenParts,this.cut,this.lab.rig.motion?.(id,f.extra))
  this.tires?.update(f,!!this.explode)
  if(this.field?.grid.panels){
   this.field.group.visible=!this.explode
   let visible=0
   for(const e of this.cad.get(this.field.grid.owner!)!.entries){
    const panel=this.field.panels.get(e.part.name)
    if(!panel)continue
    panel.root.visible=e.mesh.visible
    if(e.mesh.visible)visible++
    if(!this.explode)e.mesh.visible=false
   }
   if(!visible||this.explode)this.field.legend=undefined
  }
  if(this.field?.grid.skin){
   const {skin,owner}=this.field.grid
   const e=this.cad.get(owner!)?.entries.find(x=>x.part.name===skin.part)
   this.field.group.visible=!!e?.mesh.visible&&!this.explode
   if(this.field.group.visible&&e?.part.stock.kind==='tube'){
    // Keep the original tube inside the support. From its end on,
    // geometry comes from the deformed beam sections.
    e.mesh.scale.y=skin.clampLength/e.part.stock.length
    e.mesh.translateY((skin.clampLength-e.part.stock.length)/2)
   }else this.field.legend=undefined
  }
  if(this.field?.volume&&this.field.group.visible){
   const g=this.field.grid
   for(const e of this.cad.get(g.owner!)?.entries??[]){
    if(!g.overlay||this.volumeFocus||e.part.name==='电池与供电 · 4S 3300 mAh')e.mesh.visible=false
   }
  }
  for(const [id,g] of this.objects){
   const b=f.bodies[id]
   if(!b)continue
   g.position.set(...b.p);g.quaternion.set(...b.q)
   const d=this.lab.rig.frameOffset?.(id,f.extra)
   if(d){
    this.shells.get(id)!.position.set(...d)
    const coll=this.colliders.get(id)!
    coll.position.set(...d)
    if(id==='ship'&&this.ocean&&this.mode==='collision'){
     const center=this.ocean.ocean.center
     for(const m of coll.children){
      const tag=m.userData.tag
      const i=tag.startsWith('左')?0:1,cell=this.ocean.ocean.cells[3*i+2]
      if(tag===cell.colliders[0].tag){
       const s=f.extra['s'+i]
       m.scale.x=s;m.position.x=(1-s)*cell.min-center[0]
      }else if(tag.endsWith('平衡舵')){
       const a=f.extra.rudder
       m.rotation.y=a
       m.position.set(-.727-.024*Math.cos(a)-center[0],-.029-center[1],(i?.258:-.258)+.024*Math.sin(a)-center[2])
      }
     }
    }
   }
   const v=this.mode==='velocity'?b.v:b.a,mag=Math.hypot(...v),a=this.vectors.get(id)!
   a.visible=g.visible&&(this.mode==='acceleration'||this.mode==='velocity')&&mag>1e-6
   if(a.visible){
    a.position.copy(g.position);a.setDirection(new T.Vector3(...v).normalize())
    a.setLength(this.span*.23*Math.tanh(mag*.3));a.setColor(this.mode==='velocity'?0x60efc6:0xffaa61)
   }
   const line=this.paths.get(id)
   if(line){
    line.visible=g.visible&&!this.volumeFocus&&this.traces&&index>0&&(!this.cad.size||id===(this.selected||this.primary))
    if(line.visible){
     const step=Math.max(1,Math.ceil(index/640)),points=line.geometry.getAttribute('position')
     let count=0
     const tcp=id===this.primary&&this.lab.rig.engineering?.design.tool
     const record=(frame:Frame)=>{
      const s=tracePosition(frame,id)
      if(tcp)points.setXYZ(count++,frame.extra.tcpX,frame.extra.tcpY,frame.extra.tcpZ)
      else if(s)points.setXYZ(count++,...s)
     }
     for(let i=0;i<index;i+=step)record(history[i])
     record(f);points.needsUpdate=true;line.geometry.setDrawRange(0,count)
    }
   }
  }
  for(const a of this.contactArrows)a.visible=false
  if(this.mode==='contact'&&f.events.length){
   const peak=f.events.reduce((m,e)=>Math.max(m,e.jn),1e-15)
   // Do not allocate a separate Three.js object for every substep in
   // dense jobs. Keep the selected row and the strongest impulses.
   let rows=f.events.map((e,i)=>({e,i}))
   if(rows.length>128)rows=rows.sort((a,b)=>+(b.i===chosenContact)- +(a.i===chosenContact)||b.e.jn-a.e.jn).slice(0,128)
   rows.forEach(({e,i},k)=>{
    let a=this.contactArrows[k]
    if(!a){
     a=new T.ArrowHelper();this.world.add(a);this.contactArrows.push(a)
     for(const obj of [a.line,a.cone]){
      for(const m of Array.isArray(obj.material)?obj.material:[obj.material]){m.depthTest=false;m.depthWrite=false}
      obj.renderOrder=12
     }
    }
    a.visible=true;a.position.set(...e.x);a.setDirection(new T.Vector3(...e.n))
    a.setColor(new T.Color(i===chosenContact?theme().chart:theme().compare))
    a.setLength(this.span*.15*e.jn/peak)
   })
  }
  if(this.fieldAngle)this.fieldPose(f)
  else if(this.follow||this.volumeFocus){
   const target=this.volumeFocus?this.volumeCenter(f):this.trackingCenter(f)
   this.camera.position.add(target.clone().sub(this.controls.target));this.controls.target.copy(target)
  }
  this.lastFrame=f;this.dirty=true
 }
 // Called synchronously only between begin/end of one sample. The live
 // frame, constraints, annotations, ruler and controls are never advanced.
 poseForLight(shot:ExposurePoint){
  this.motion?.(shot)
  for(const [id,g] of this.objects){
   const b=shot.bodies[id]
   if(!b)continue
   g.position.set(...b.p);g.quaternion.set(...b.q)
   this.cad.get(id)?.update(this.explode,this.hiddenParts,this.cut,this.lab.rig.motion?.(id,shot.extra))
   g.updateMatrixWorld(true)
  }
 }
 get canExpose(){return (this.mode==='solid'||this.mode==='pure')&&!this.field?.legend}
 draw(playing=false){
  if(!this.fieldAngle)this.controls.update()
  const dist=this.controls.getDistance(),solid=this.canExpose
  if(!this.dirty){
   this.film.present(this.scene,this.camera,{playing,solid,span:this.span,distance:dist,changed:false})
   return false
  }
  this.dirty=false
  const near=isEye(this.fieldAngle)?.002:this.fieldAngle==='pilot'?.008:Math.max(1e-6,Math.min(this.span*.017,dist*.011))
  if(near!==this.camera.near){this.camera.near=near;this.camera.updateProjectionMatrix()}
  const site=this.site
  if(this.lastFrame&&(this.lab.rig.terrain||this.ocean||this.guidance||this.lab.rig.site)){
   const focus=dist>this.span*3?this.controls.target.toArray() as V:this.lastFrame.bodies[this.primary].p
   this.lights(focus,Math.max(this.span,dist*.4),this.daylight,site)
  }
  if(this.axesGuide)this.axesGuide.visible=this.showAxesGuide&&this.mode!=='collision'&&!this.explode&&!this.cut&&!this.section&&this.fieldAngle!=='pilot'&&!isEye(this.fieldAngle)
  if(this.lastFrame)this.updateMission?.(this.lastFrame)
  if(this.footing&&this.lastFrame)this.footing.update(this.lastFrame,this.scanVisible&&!!site,this.lab.rig.terrain!.deck!.half)
  if(this.surveyGrid)this.surveyGrid.visible=!site
  if(this.exterior){
   const owner=this.exterior.userData.body
   this.exterior.visible=!!site&&(!owner||this.objects.get(owner)?.visible!==false)
   this.siteShade?.update(this.renderer,this.exterior,this.daylight.sun,!!site)
  }
  if(this.dunes&&this.lastFrame?.tracks&&this.grid){
   const f=this.lastFrame
   this.dunes.sky.set(f,id=>{
    const g=this.objects.get(id),b=f.bodies[id],model=this.cad.get(id)?.model
    if(!b||!model||!g?.visible||this.explode||this.mode==='collision')return
    return new T.Vector3(...b.p).sub(new T.Vector3(...model.props.center).applyQuaternion(new T.Quaternion(...b.q)))
   })
   this.dunes.update(f.tracks!,this.controls.target.toArray() as V,this.mode==='ruts')
  }
  if(this.loft){
   const inspect=this.mode==='grains',c=this.renderer.domElement
   this.loft.present(inspect||site?this.lastFrame?.grains:undefined,inspect,this.daylight,c.clientWidth,c.clientHeight)
  }
  if(this.ocean?.response&&this.lastFrame){
   const target=this.controls.target,ship=this.lastFrame.bodies.ship.p
   const shore=this.fieldAngle==='surf'||(!this.fieldAngle&&Math.hypot(target.x-ship[0],target.z-ship[2])>8)
   this.ocean.update(this.lastFrame,this.mode,!!this.explode||this.cut||this.section,!!this.objects.get('ship')?.visible,
    shore?target.toArray() as V:undefined)
  }
  this.ocean?.display(site&&(this.camera.position.y>.025||jetView(this.mode))?this.daylight:undefined)
  // Studio haze adapts to the camera's scale, independently of simulated
  // visibility in the optical transport model.
  if(!site&&this.scene.fog instanceof T.FogExp2)this.scene.fog.density=(spectral()?.175:.145)/Math.max(this.span,dist*.82)
  this.guidance?.scaleLabels(this.camera,this.annotations&&dist>2.5,this.bounds.height)
  const g=this.selectedObject()
  this.boxHelper.visible=!!g&&g.visible&&!!this.objects.get(this.selected)?.visible&&this.mode!=='collision'
  if(g&&this.boxHelper.visible)this.boxHelper.box.setFromObject(g).expandByScalar((this.part?.0015:.006)*this.span)
  const render=()=>this.film.present(this.scene,this.camera,{playing,solid,span:this.span,distance:dist,changed:true})
  if(playing&&solid&&this.useInstances&&this.instances&&!this.explode&&!this.cut&&!this.section)this.instances.present(render)
  else render()
  this.drawAxes()
  return true
 }
 drawAxes(){
  const c=this.axesCanvas.getContext('2d')!;c.clearRect(0,0,160,160)
  const axes=[[1,0,0],[0,1,0],[0,0,1]].map(([x,y,z],i)=>({v:new T.Vector3(x,y,z).applyQuaternion(this.camera.quaternion.clone().invert()),i})).sort((a,b)=>a.v.z-b.v.z)
  for(const {v,i} of axes){
   const x=80+v.x*52,y=80-v.y*52
   c.strokeStyle=c.fillStyle=(monochrome()?['#f5f5f5','#d2d2d2','#acacac']:['#fb8775','#8ee0a7','#78b4ff'])[i];c.lineWidth=3
   c.beginPath();c.moveTo(80,80);c.lineTo(x,y);c.stroke()
   c.beginPath();c.arc(x,y,15,0,Math.PI*2);c.fill()
   c.fillStyle=monochrome()?'#111':'#112031';c.textAlign='center';c.textBaseline='middle';c.font='bold 20px Arial';c.fillText('XYZ'[i],x,y+1)
  }
 }
}
