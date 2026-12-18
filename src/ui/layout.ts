import {Aperture,SunMedium,Camera,ScanEye,FolderInput,FileBox,Undo2,Redo2,ScanSearch,Import,BatteryCharging,Activity,Axis3d,Box,Boxes,ChartNoAxesCombined,ChevronDown,CircleHelp,Crosshair,Download,Eye,EyeOff,FolderOpen,Focus,Frame,Grid3x3,Layers3,ListTree,Magnet,Maximize2,Minimize2,Mouse,Move3d,Orbit,PanelLeft,PanelRight,Pause,Play,Plus,RefreshCcw,RotateCcw,Route,Ruler,Save,ScanLine,Settings2,SkipForward,SlidersHorizontal,SquareStack,Timer,TriangleRight,Upload,Wind,X,ChartSpline,View,Waypoints,Drone,Car,Ship,PersonStanding,Dog,Waves,FlaskConical,Scan,Clock3,Minus,Palette,LayoutGrid,Ellipsis,Tags,ArrowUpRight,ChevronRight,ChevronUp,Unplug,PlugZap,Power,ArrowDownToLine,ArrowUpFromLine,Search,MousePointer2} from 'lucide'

const icons={Aperture,SunMedium,Camera,ScanEye,FolderInput,FileBox,Undo2,Redo2,ScanSearch,Import,BatteryCharging,Activity,Axis3d,Box,Boxes,ChartNoAxesCombined,ChevronDown,CircleHelp,Crosshair,Download,Eye,EyeOff,FolderOpen,Focus,Frame,Grid3x3,Layers3,ListTree,Magnet,Maximize2,Minimize2,Mouse,Move3d,Orbit,PanelLeft,PanelRight,Pause,Play,Plus,RefreshCcw,RotateCcw,Route,Ruler,Save,ScanLine,Settings2,SkipForward,SlidersHorizontal,SquareStack,Timer,TriangleRight,Upload,Wind,X,ChartSpline,View,Waypoints,Drone,Car,Ship,PersonStanding,Dog,Waves,FlaskConical,Scan,Clock3,Minus,Palette,LayoutGrid,Ellipsis,Tags,ArrowUpRight,ChevronRight,ChevronUp,Unplug,PlugZap,Power,ArrowDownToLine,ArrowUpFromLine,Search,MousePointer2}
export type Icon=keyof typeof icons
export function icon(name:Icon,size=16){
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+icons[name].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>'
}
export const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
export const btn=(id:string,i:Icon,title:string,label='',cl='')=>'<button id="'+id+'" class="'+cl+'" aria-label="'+title+'" title="'+title+'">'+icon(i,17)+label+'</button>'
export const sceneIcons:Record<string,Icon>={clearance:'Crosshair',workcell:'Boxes',shoal:'Ship',trail:'Dog',stair:'PersonStanding',absorber:'Waves',spin:'Activity',thermal:'BatteryCharging',endurance:'Drone',aerial:'Drone',survey:'ScanLine',drop:'Orbit',elastic:'Magnet',projectile:'Route',stack:'Boxes',incline:'TriangleRight',wall:'ScanLine',rotor:'Axis3d',uav:'Drone',takeoff:'Move3d',prop:'Wind',landing:'Drone',shell:'Layers3',mpm:'Grid3x3',beam:'Activity',solid:'Boxes',fracture:'ScanLine',ugv:'Car',usv:'Ship',humanoid:'PersonStanding',quadruped:'Dog',wetting:'Waves',capwave:'Waves',fluid:'Waves',vof:'Waves',gate:'Waves',hertz:'Scan',pendulum:'Orbit',double:'Waypoints',gears:'Settings2',spring:'Activity'}
export function layout(){
 el('app').innerHTML=`
 <header>
  <div class="brand"><div class="logo"></div><strong>Reality<span> Engine</span></strong><em></em>
   <button id="leftPanel" aria-label="切换实验库" aria-haspopup="dialog" title="实验库 · Ctrl K">${icon('LayoutGrid',16)}<span>实验库</span><kbd>⌃ K</kbd></button>
  </div>
  <nav class="spaces" aria-label="工作区">
   ${btn('simSpace','Orbit','仿真视图','仿真','active')}${btn('cadSpace','Boxes','装配视图','装配')}${btn('senseSpace','ScanLine','感知视图','感知')}${btn('dataSpace','ChartSpline','分析视图','分析')}
  </nav>
  <div class="actions">
   ${btn('engineering','FolderInput','工程模型 · 导入与编辑','','editorLink')}
   <div class="dropdown">${btn('palette','Palette','界面配色')}<div class="popup" id="themes" hidden></div></div>
   <div class="dropdown">${btn('more','Ellipsis','文件与帮助')}<div class="popup" id="files" hidden>
   ${btn('editProject','FileBox','导入与编辑模型','工程模型')}${btn('load','FolderOpen','读取存档','读取存档')}${btn('save','Save','保存进度到本机','保存进度')}${btn('frMenu','Activity','性能测量与导出','性能测量')}${btn('thermalReport','ChartSpline','电芯实测对照','电芯实测对照')}${btn('benchReport','Activity','振动与推力对照','振动与推力对照')}${btn('waterReportAction','Waves','水槽与溃流对照','水槽与溃流对照')}${btn('sailingReport','Ship','实航与测深对照','实航与测深对照')}${btn('walkingReport','Waypoints','步态与定位对照','步态与定位对照')}${btn('help','CircleHelp','快捷键与说明','快捷键与说明')}
   </div></div>
   <div class="dropdown">${btn('export','ArrowUpRight','导出实验数据','导出','outline')}<div id="exports" class="popup" hidden></div></div>
  </div>
 </header>
 <main id="workspace" data-space="sim">
   <section id="stage" aria-label="三维实验区"><div id="markers"></div></section>
   <div class="caption">
    <div class="eyebrow"><span id="sceneIndex"></span><i></i><span id="category"></span><button id="operationEntry" hidden></button><button id="recoveryEntry" title="五平台协作 · 南湾泵站抢排">${icon('Waves',14)}长程任务${icon('ArrowUpRight',12)}</button></div>
    <div id="platform" aria-hidden="true"></div><h1 id="title"></h1><div id="desc"></div>
   </div>
   <section id="missionDeck" hidden aria-label="任务执行"></section>
   <section id="telemetry" aria-label="关键测量"></section>
   <div class="viewbar">
    <label class="select mode">${icon('Layers3')}<select id="mode" aria-label="可视化模式">
     <option value="solid">实体着色</option><option value="wire">线框</option><option value="collision">碰撞几何</option><option value="xray">透视装配</option><option value="com">质心与体轴</option><option value="velocity">速度矢量</option><option value="acceleration">加速度</option><option value="contact">接触冲量</option></select>${icon('ChevronDown',13)}</label>
    <div class="toolgroup">
     ${btn('grid','Grid3x3','基准网格','','active')}${btn('traces','Route','实测轨迹','','active')}${btn('labels','Tags','部件标注','','active')}${btn('impulse','MousePointer2','拖拽施加冲量 · I')}${btn('ruler','Ruler','两点测量')}${btn('follow','Crosshair','跟踪主体')}${btn('focus','Focus','聚焦所选 · F')}
     <div class="dropdown">${btn('orient','View','相机视角')}<div id="views" class="popup" hidden></div></div>
     <div class="dropdown">${btn('lens','Aperture','镜头与成像')}<section id="optics" class="popup" aria-label="镜头与成像" hidden></section></div>
     ${btn('full','Maximize2','专注视图')}
    </div>
   </div>
   <div id="legend" hidden><span></span><div><b></b><i></i><b></b></div></div>
   <section id="volumeTools" hidden aria-label="热场切片">
    <div><label class="select"><select id="volumeSlice" aria-label="查看热场切片"></select>${icon('ChevronDown',12)}</label>
    ${btn('volumeFocus','Focus','仅观察机内电芯','近观')}${btn('volumeSplit','Layers3','切换分层与原位','分层','active')}${btn('volumePeak','Crosshair','定位最热网格','热点')}</div>
    <output id="volumePoint" hidden></output>
   </section>
   <div id="component" hidden></div>
   <button id="rightPanel" title="切换工具面板" aria-label="切换属性面板">${icon('PanelRight',18)}</button>
   <aside id="right">
    <section id="impactDesk" class="sideview" aria-label="冲击事件检查"></section>
    <section id="tuning" class="sideview">
     <h2>实验参数 ${btn('defaults','RefreshCcw','恢复场景默认参数')}${btn('hideTuning','ChevronRight','收起实验参数')}</h2>
     <div class="scroll controls"><button id="engineeringSummary" hidden></button><div id="conditions" hidden></div><section id="waterTools" hidden aria-label="水槽界面与测量"></section><div id="parameters"></div>
      <div class="solver"><span>求解频率</span><label class="select"><select id="hz" aria-label="求解频率"></select>${icon('ChevronDown',12)}</label></div>
     </div>
     <div id="supportLoads" hidden></div>
     <button id="expandParams" aria-expanded="false"></button>
    </section>
    <section id="assembly" class="sideview tree">
     <h2>场景与装配<b id="nbody"></b>${btn('hideTree','ChevronRight','收起装配面板')}</h2>
     <div id="objects" class="scroll"></div>
    </section>
    <section id="sensing" class="sideview"></section>
    <section id="measurements" class="sideview">
     <h2>测量通道<b id="nchannels"></b>${btn('hideMetrics','ChevronRight','收起测量面板')}</h2>
     <div id="values" class="scroll"></div>
    </section>
   </aside>
   <div id="details" hidden></div>
   <div id="commands"></div>
   <canvas id="axes" width="160" height="160"></canvas>
   <section id="analysis">
    <div class="chartTitle">
     <label class="select"><select id="signal" aria-label="选择测量曲线"></select>${icon('ChevronDown',12)}</label>
     <span id="signalVal"></span><span id="spectralInfo" hidden></span>
     ${btn('frequency','Activity','切换时域曲线和 Welch 功率谱','频谱')}
     ${btn('peakView','Focus','放大主峰附近的频带')}
     ${btn('downloadSpectrum','Download','导出频谱和窗口信息 · CSV')}
     ${btn('pin','ChartNoAxesCombined','固定当前结果，再运行一次即可对比','对比')}
     ${btn('hideAnalysis','ChevronDown','收起曲线')}
    </div>
    <div class="plot"><canvas id="chart"></canvas><div id="tooltip" hidden></div></div>
   </section>
   <section id="timeline">
    <div class="transport">
     ${btn('reset','RotateCcw','重置实验 · R')}${btn('play','Play','运行或暂停 · 空格','','accent')}${btn('step','SkipForward','单步 · →')}
    </div>
    <div class="timedata"><span id="state"></span><strong id="clock">0.0000 s</strong></div>
    <button id="recover" hidden title="查看停止原因，导出记录或从当前帧重新计算">${icon('Route',16)}<span>恢复求解</span></button>
    <div class="scrub"><canvas id="rulerTrack"></canvas><input id="seek" type="range" aria-label="实验回放" min="0" max="1" value="0" step="1"><span id="end"></span><span id="seekTip" hidden></span></div>
    <label class="select speed"><select aria-label="播放速度" id="speed"><option>0.005×</option><option>0.01×</option><option>0.05×</option><option>0.1×</option><option>0.25×</option><option>0.5×</option><option selected>1×</option><option>2×</option><option>4×</option><option>16×</option><option>64×</option><option>128×</option></select>${icon('ChevronDown',13)}</label>
    ${btn('chartToggle','ChartSpline','查看实时曲线')}
   </section>
   <div id="msg" role="status" hidden></div>
 </main>
 <footer>
  <div class="solverStatus"><span class="led"></span><span id="engine">初始化</span><i></i><span id="rate"></span></div>
  <div id="readout"></div>
  <button id="runDialog" aria-label="性能测量" title="性能测量" aria-haspopup="dialog"><span id="perf"></span><span id="frTag" hidden></span>${icon('Activity',15)}</button>
 </footer>
 <dialog id="browser" aria-labelledby="libraryTitle">
  <div class="dialogHeader"><h2 id="libraryTitle">实验库 <b id="nexp"></b></h2>${btn('closeLibrary','X','关闭实验库')}</div>
  <label class="find">${icon('Search',19)}<input id="findScene" type="search" placeholder="搜索实验、模型或物理现象" aria-label="搜索实验"><kbd>Esc</kbd></label>
  <div id="library" class="scroll"></div>
 </dialog>
 <dialog id="dialog"><div class="dialogHeader"><h2 id="dialogTitle"></h2>${btn('close','X','关闭')}</div><div id="content" class="scroll"></div></dialog>
 <dialog id="projectDialog" aria-label="工程模型工作区"></dialog>
 <input type="file" accept=".json" id="file" hidden>
 `
}
