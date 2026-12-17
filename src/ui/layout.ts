import {Activity,Axis3d,Box,Boxes,ChartNoAxesCombined,ChevronDown,CircleHelp,Crosshair,Download,Eye,EyeOff,FolderOpen,Focus,Frame,Grid3x3,Layers3,ListTree,Magnet,Maximize2,Minimize2,Mouse,Move3d,Orbit,PanelLeft,PanelRight,Pause,Play,Plus,RefreshCcw,RotateCcw,Route,Ruler,Save,ScanLine,Settings2,SkipForward,SlidersHorizontal,SquareStack,Timer,TriangleRight,Upload,Wind,X,ChartSpline,View,Waypoints,Drone,Car,Ship,PersonStanding,Dog,Waves,FlaskConical,Scan,Clock3,Minus,Palette} from 'lucide'

const icons={Activity,Axis3d,Box,Boxes,ChartNoAxesCombined,ChevronDown,CircleHelp,Crosshair,Download,Eye,EyeOff,FolderOpen,Focus,Frame,Grid3x3,Layers3,ListTree,Magnet,Maximize2,Minimize2,Mouse,Move3d,Orbit,PanelLeft,PanelRight,Pause,Play,Plus,RefreshCcw,RotateCcw,Route,Ruler,Save,ScanLine,Settings2,SkipForward,SlidersHorizontal,SquareStack,Timer,TriangleRight,Upload,Wind,X,ChartSpline,View,Waypoints,Drone,Car,Ship,PersonStanding,Dog,Waves,FlaskConical,Scan,Clock3,Minus,Palette}
export type Icon=keyof typeof icons
export function icon(name:Icon,size=16){
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+icons[name].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>'
}
export const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
export const btn=(id:string,i:Icon,title:string,label='',cl='')=>'<button id="'+id+'" class="'+cl+'" aria-label="'+title+'" title="'+title+'">'+icon(i,17)+label+'</button>'
export const sceneIcons:Record<string,Icon>={drop:'Orbit',elastic:'Magnet',projectile:'Route',stack:'Boxes',incline:'TriangleRight',wall:'ScanLine',rotor:'Axis3d',uav:'Drone',takeoff:'Move3d',prop:'Wind',landing:'Drone',shell:'Layers3',mpm:'Grid3x3',beam:'Activity',solid:'Boxes',fracture:'ScanLine',ugv:'Car',usv:'Ship',humanoid:'PersonStanding',quadruped:'Dog',fluid:'Waves',hertz:'Scan',pendulum:'Orbit',double:'Waypoints',gears:'Settings2',spring:'Activity'}
export function layout(){
 el('app').innerHTML=`
 <header>
  <div class="brand"><div class="logo"></div><strong>Reality<span>Engine</span></strong><i></i><small>物理实验室</small></div>
  <div class="transport">${btn('reset','RotateCcw','重置实验 · R')}${btn('play','Play','运行或暂停 · 空格','运行','accent')}${btn('step','SkipForward','单步 · →')}<i></i>
   <label class="select speed"><select aria-label="播放速度" id="speed"><option>0.005×</option><option>0.01×</option><option>0.05×</option><option>0.1×</option><option>0.25×</option><option>0.5×</option><option selected>1×</option><option>2×</option><option>4×</option></select>${icon('ChevronDown',13)}</label>
  </div>
  <div class="actions"><div class="dropdown">${btn('palette','Palette','界面配色')}<div class="popup" id="themes" hidden></div></div>${btn('help','CircleHelp','快捷键与说明')}${btn('load','FolderOpen','读取存档')}${btn('save','Save','保存进度到本机')}<div class="dropdown">${btn('export','Download','导出实验数据','导出','outline')}<div id="exports" class="popup" hidden></div></div></div>
 </header>
 <main id="workspace">
  <aside id="left">
   <div class="section grow"><h2>${icon('FlaskConical')}实验库 <b id="nexp"></b></h2><div id="library" class="scroll"></div></div>
   <div class="section tree"><h2>${icon('ListTree')}场景层级<b id="nbody"></b></h2><div id="objects" class="scroll"></div></div>
  </aside>
  <article>
   <section id="stage">
    <div class="viewbar">
     ${btn('leftPanel','PanelLeft','切换实验库')}
     <label class="select mode">${icon('Layers3')}<select id="mode" aria-label="可视化模式">
      <option value="solid">实体着色</option><option value="wire">线框</option><option value="collision">碰撞几何</option><option value="xray">透视装配</option><option value="com">质心与体轴</option><option value="velocity">速度矢量</option><option value="acceleration">加速度</option><option value="contact">接触冲量</option></select>${icon('ChevronDown',12)}</label>
     <span></span>
     <div class="toolgroup">${btn('grid','Grid3x3','基准网格','','active')}${btn('traces','Route','实测轨迹','','active')}${btn('ruler','Ruler','两点测量')}${btn('follow','Crosshair','跟踪主体')}${btn('focus','Focus','聚焦所选 · F')}</div>
     <div class="dropdown">${btn('orient','View','相机视角')}<div id="views" class="popup" hidden></div></div>
     ${btn('full','Maximize2','专注视图')}${btn('rightPanel','PanelRight','切换属性面板')}
    </div>
    <div class="caption"><span id="state"></span><h1 id="title"></h1><div id="desc"></div></div>
    <canvas id="axes" width="160" height="160"></canvas>
    <div id="legend" hidden><span></span><div><b></b><i></i><b></b></div></div><div id="readout"></div><div id="component" hidden></div><div id="commands"></div>
    <div id="msg" role="status" hidden></div>
   </section>
   <section id="timeline">
    <div class="timebar">${icon('Clock3',15)}<strong id="clock">0.0000 s</strong><input id="seek" type="range" aria-label="实验回放" min="0" max="1" value="0" step="1"><span id="end"></span></div>
    <div class="chartTitle">${icon('ChartSpline',17)}<strong>实时曲线</strong>
     <label class="select"><select id="signal" aria-label="选择测量曲线"></select>${icon('ChevronDown',12)}</label>
     <span id="signalVal"></span>
     ${btn('pin','ChartNoAxesCombined','固定当前结果，再运行一次即可对比','对比')}
    </div>
    <div class="plot"><canvas id="chart"></canvas><div id="tooltip" hidden></div></div>
   </section>
  </article>
  <aside id="right" class="scroll">
   <div class="section"><h2>${icon('SlidersHorizontal')}实验参数${btn('defaults','RefreshCcw','恢复场景默认参数')}</h2><div id="parameters"></div>
    <div class="solver"><span>求解频率</span><label class="select"><select id="hz" aria-label="求解频率"></select>${icon('ChevronDown',12)}</label></div>
   </div>
   <div class="section"><h2>${icon('Activity')}实时测量<span class="led"></span></h2><div id="values"></div></div>
   <div id="details" hidden class="section"></div>
  </aside>
 </main>
 <footer><div><span class="led"></span><span id="engine">初始化</span><i></i><span id="rate"></span></div>
 <div class="tips">${icon('Mouse',14)}左键旋转 · 右键平移 · 滚轮缩放</div>
 <div id="perf"></div></footer>
 <dialog id="dialog"><div class="dialogHeader"><h2 id="dialogTitle"></h2>${btn('close','X','关闭')}</div><div id="content"></div></dialog>
 <input type="file" accept=".json" id="file" hidden>
 `
}
