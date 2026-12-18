import {writeFileSync} from 'node:fs'
import {materials,units,isotropic} from '../src/materials/database.ts'

const lines=['# 材料数据库','','运行 `npm.cmd run materials` 从 [源文件](src/materials/database.ts) 生成。全量数据见 [JSON](data/materials.json)。来源于厂商、公开工程表和手册。查阅日期 2026-12-17 至 18。典型值、特征值、最低值与实测值不可混用。不同形态的同名材料不共享未经验证的本构参数。','',
'## 符号与缺失值','',
'ρ 为密度，E 为弹性模量，ν 为泊松比，G 为剪切模量，K 为体积模量。yield、uts、compression、mor 分别为屈服、抗拉、抗压、弯曲断裂强度。failureStrain 为工程断裂伸长比。cp、k、alpha 为比热、导热率和线膨胀系数。Kic、Gc、rate、loss 等字段按证据选填，不用强度直接反推。方向分量 E1 和 Xt 仅指主纤维方向。','',
'不完整参数保持未定义。调用 property 请求不存在的标量会报错。各向同性弹性若同时给出 E、ν，计算 G=E/[2(1+ν)] 与 K=E/[3(1−2ν)]，下表标注为推导量。不能从单向拉伸数据补齐横向模量、层间断裂能或速率敏感性。','',
'| 代号 | 材料和牌号 | 物性与单位 | 条件与资料 |','|---|---|---|---|']
for(const m of materials){
 const data=Object.entries(m).filter(([k])=>k in units).map(([k,v])=>k+' '+(Array.isArray(v)?v.map(x=>x.toFixed(1)).join('–'):Number(Number(v).toPrecision(7)))+' '+units[k])
 if(m.directional)for(const [key,v] of Object.entries(m.directional))data.push(key+' '+v)
 if(m.E&&m.nu!==undefined&&m.model==='isotropic'){
  const {G,K}=isotropic(m.E,m.nu)
  data.push('推导 G '+(G/1e9).toFixed(3)+' GPa','推导 K '+(K/1e9).toFixed(3)+' GPa')
 }
 lines.push('| '+[m.id,m.name+'<br>'+m.grade,data.join('<br>'),m.condition+' [资料]('+m.source+')'].join(' | ')+' |')
}
lines.push('','## 数据审查','',
 '已将 g/cm³、MPa、GPa、psi、kJ/(kg·K)、mPa·s 换算至 SI。土体采用标准重力下的湿容重换算体密度范围。橡胶预设选择密度单位可核查的 EPDM 表。空气与液体只对应所列温度、盐度与压力，当前不作跨状态外推。高分子长期蠕变、强化玻璃残余应力层以及土体含水率耦合仍缺。')
lines.push('','水槽沿用 [Smits 表 C.3](https://courses.washington.edu/me431/handouts/Smits_text_part1.pdf#page=309) 的 20 °C 淡水密度 998.2 kg/m³ 与运动黏度 1.004×10⁻⁶ m²/s，与上述另一张表舍入精度略有差别。水槽默认关闭毛细项。独立球滴考题取给定 0.072 N/m。实际温度关系见 [IAPWS 2014](https://iapws.org/public/documents/CH-L9/Surf-H2O-2014.pdf)。')
lines.push('',...["## 外部工程的质量来源","","外观颜色不推断材质。没有声明密度或质量的普通几何默认以 2,700 kg/m³ 试算，可编辑。该数只是缺省假设，不能作为牌号证据。MJCF 的未指定几何密度按其语义取 1,000 kg/m³。URDF 声明连杆惯量时不再叠加零件质量。M-475 样机的克重分配、驱动额定值和关节摩擦均为设计输入，尚未进行实机标定。细则见 [工程模型](ENGINEERING.md)。"])
lines.push('', '## 光路用材料', '', '多界面光路假定 [SCHOTT BOROFLOAT 33](https://www.schott.com/en-us/products/borofloat/technical-details) 光学板，589.3 nm 下 n = 1.47133。普通和钢化浮法玻璃的力学表独立保留，不混用强度数据。水的折射率按 [IAPWS R9-97](https://iapws.org/technical-guidance/release/Rindex) 计算，米槽取名义 20 °C、998.2 kg/m³，毛细槽采用该帧计算条件。纯水吸收取 [Lohrenz 等，表 3](https://seabass.gsfc.nasa.gov/archive/USM/lohrenz/documents/Cruise_report_Pelican_AprMay2006.pdf#page=10) 的 650、550、450 nm 三点，依次为 0.340、0.0565、0.00922 m⁻¹。板厚、表面光洁度和空气折射率 1 为设计近似。尚未测量具体槽体。')
lines.push('', '## 干砂与离床示踪', '', '干砂压密、抗剪和轮宽换算见[单轮协议](data/sand/README.md)。外场床层参数为文献先验。颗粒相采用矿物密度 2,650 kg/m³ 的常用量级，参考 [Verruijt，第 3 章](https://www-mdp.eng.cam.ac.uk/web/library/enginfo/textbooks_dvd_only/soilmechs/SoilMechBook.pdf#page=21)。孔隙率 0.40、粒径 90 / 190 / 410 μm、质量份额 12 / 53 / 35% 和首次释放效率都是敏感性输入。缺少现场取样、筛分、含水量与车轮扬砂实测。')
writeFileSync('MATERIAL_DATABASE.md',lines.join('\n')+'\n')
writeFileSync('data/materials.json',JSON.stringify({units,materials},null,2)+'\n')
