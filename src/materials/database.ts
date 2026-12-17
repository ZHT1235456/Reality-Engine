/** Typical or specified values, not allowables. Do not infer missing experimental data. */
export interface Material{
 id:string;name:string;grade:string;condition:string;source:string;model:'isotropic'|'orthotropic'|'fluid'|'porous'|'elastomer'|'granular'
 rho?:number;rhoRange?:[number,number];E?:number;nu?:number;G?:number;bulk?:number
 yield?:number;uts?:number;compression?:number;failureStrain?:number;Kic?:number;Gc?:number
 viscosity?:number;loss?:number;k?:number;cp?:number;alpha?:number
 rate?:Record<string,number>;directional?:Record<string,number>
 mor?:number;compressionModulus?:number;flexuralModulus?:number;hardnessA?:number
}
export const units:Record<string,string>={
 rho:'kg/m³',rhoRange:'kg/m³',E:'Pa',G:'Pa',bulk:'Pa',nu:'1',yield:'Pa',uts:'Pa',compression:'Pa',failureStrain:'1',
 Kic:'Pa√m',Gc:'J/m²',viscosity:'Pa·s',loss:'1',k:'W/(m·K)',cp:'J/(kg·K)',alpha:'1/K',mor:'Pa',compressionModulus:'Pa',flexuralModulus:'Pa',hardnessA:'Shore A'
}
const glass='https://www.pilkington.com/-/media/pilkingtonredesign/downloads/usa/architectural/technical-bulletins/ats-129---properties-of-soda-lime-silica-float-glass.pdf'
const soil='https://www.govinfo.gov/content/pkg/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909/pdf/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909.pdf#page=52'
const pcf=16.01846337
export const materials:Material[]=[
 {id:'ss304',name:'不锈钢',grade:'UNS S30400',condition:'退火棒材，MatWeb。强度取退火态，未采用冷作数据。',source:'https://matweb.com/search/DataSheet.aspx?MatGUID=072da6c8d36c4c519a87c9b082c58cd3',model:'isotropic',rho:8000,E:193e9,yield:235e6,uts:640e6},
 {id:'structuralSteel',name:'结构钢',grade:'型钢与板材名义值',condition:'Bauforumstahl 产品环境声明，工程基准。试件具体牌号不明，不据此给出强度。',source:'https://steelconstruction.info/upload/Wiki-Files/6/64/Bauforumstahl_EPD_2018.pdf#page=3',model:'isotropic',rho:7850,E:210e9},
 {id:'c1020',name:'碳钢',grade:'AISI 1020',condition:'冷轧，导热率为表中一般钢典型值。',source:'https://matweb.com/search/datasheet_print.aspx?matguid=10b74ebc27344380ab16b1b69f1cffbb',model:'isotropic',rho:7870,E:186e9,nu:.29,uts:420e6,yield:350e6,k:51.9},
 {id:'al6061',name:'铝合金',grade:'6061-T6 / T651',condition:'AA 典型值，ν 为资料估算。导热率约 25 °C，线膨胀系数为 20–100 °C 平均值，伸长率对应 1/16 in 试样。KIC 为 TL 取向。',source:'https://asm.matweb.com/search/SpecificMaterial.asp?bassnum=MA6061T6',model:'isotropic',rho:2700,E:68.9e9,nu:.33,uts:310e6,yield:276e6,k:167,cp:896,alpha:23.6e-6,failureStrain:.12,Kic:29e6},
 {id:'ti64',name:'钛合金',grade:'Ti-6Al-4V ELI R56401',condition:'Allegheny Ludlum 室温退火，0.2% 屈服。',source:'https://asm.matweb.com/search/SpecificMaterial.asp?bassnum=NLTIT05E',model:'isotropic',rho:4430,yield:759e6,uts:828e6},
 {id:'cfrp',name:'碳纤维复合材料',grade:'Sika CarboDur S',condition:'2025-09 v08.01 板材。沿纤维 ASTM D3039 均值。不能直接代表编织层或管材。',source:'https://zaf.sika.com/content/dam/dms/za01/0/sika_carbodur_s.pdf#page=2',model:'orthotropic',rho:1600,directional:{E1_Pa:165e9,Xt_Pa:3100e6}},
 {id:'gfrp',name:'玻璃纤维复合材料',grade:'APCM DA 409U / S2',condition:'单向预浸料。拉伸 ASTM D3039，弯曲 ASTM D790。',source:'https://apm.matweb.com/search/datasheet.aspx?MatGUID=ea5ccbb829a0465295c1fa9d7c9dd568',model:'orthotropic',directional:{Xt_Pa:1250e6},flexuralModulus:28.3e9,mor:772e6},
 ...[false,true].map(t=>({id:t?'tempered':'float',name:t?'钢化玻璃':'普通玻璃',grade:'Pilkington ATS-129',condition:(t?'全钢化':'退火')+'钠钙硅浮法玻璃，MOR 为在役表面 60 s 载荷平均值，不含切割边。热参数约 24 °C。',source:glass,model:'isotropic' as const,rho:2500,E:72e9,nu:.22,mor:t?165e6:41e6,k:.937,cp:880})),
 {id:'pom',name:'工程塑料',grade:'Delrin 150 NC010',condition:'POM 均聚物，ISO 1183 密度，ISO 527-1/-2 拉伸。',source:'https://www.matweb.com/search/datasheet.aspx?ckck=1&matguid=04dbd80b79f549ac9ff81af06b02efe2',model:'isotropic',rho:1420,E:3.1e9,nu:.37,yield:73e6},
 {id:'rubber',name:'橡胶',grade:'Parker E3750 EPDM',condition:'厂商典型值。密度 DIN EN ISO 1183-1，拉伸 DIN 53504 S2，硬度 DIN ISO 48-4。',source:'https://www.parker.com/content/dam/Parker-com/Literature/Praedifa/Compound_Data_Sheets/EMG_PTD_Compound-Data-Sheet_EPDM_E3750_DE.pdf',model:'elastomer',rho:1150,hardnessA:67,uts:12.4e6,failureStrain:2.8},
 {id:'silicone',name:'硅胶',grade:'Smooth-On Ecoflex 00-30',condition:'厂商标称。强度原单位 200 psi。100% 定伸应力不能作为小应变杨氏模量。',source:'https://www.smooth-on.com/products/ecoflex-00-30/',model:'elastomer',rho:1070,uts:200*6894.757293,failureStrain:9},
 {id:'foam',name:'泡沫材料',grade:'Divinycell PN80',condition:'闭孔芯材名义值，ASTM D1621 压缩与 ISO 1922 剪切。',source:'https://www.diabgroup.com/media/dyblo00w/diab-divinycell-pn-march-2023-rev14-si.pdf',model:'porous',rho:80,compression:1e6,compressionModulus:80e6,G:20e6},
 {id:'fir',name:'木材',grade:'Douglas fir',condition:'气干平均值，木纹方向与含水率敏感。',source:'https://www.wood-database.com/douglas-fir/',model:'orthotropic',rho:510,directional:{E1_Pa:12.17e9},mor:86.2e6,compression:47.9e6},
 {id:'concrete',name:'混凝土',grade:'C30/37',condition:'EN 1992-1-1 表值。28 日圆柱特征抗压与平均抗拉，割线模量按 22(fcm/10)^0.3 GPa 计算，fcm=38 MPa。',source:'https://eurocodeapplied.com/design/en1992/concrete-design-properties',model:'isotropic',E:22e9*3.8**.3,compression:30e6,uts:2.90e6},
 {id:'clay',name:'土壤',grade:'软至中等黏土',condition:'典型湿容重 100–115 lbf/ft³，地下水位以上，标准重力换算体密度区间。',source:soil,model:'granular',rhoRange:[100*pcf,115*pcf]},
 {id:'sand',name:'沙粒',grade:'级配不良砂',condition:'典型湿容重 105–115 lbf/ft³，地下水位以上，换算为散体密度范围，不代表单粒密度。',source:soil,model:'granular',rhoRange:[105*pcf,115*pcf]},
 {id:'water',name:'水',grade:'H₂O',condition:'OECD NEA CSNI/R(2011)5 附表 A2，20 °C。',source:'https://one.oecd.org/document/NEA/CSNI/R%282011%295/en/pdf#page=70',model:'fluid',rho:998.3,k:.5996,viscosity:.001002,cp:4182},
 {id:'seawater',name:'海水',grade:'35 g/kg',condition:'20 °C、常压。二手汇总数据，需独立标定。',source:'https://mechcodex.com/reference/seawater-properties',model:'fluid',rho:1024.9,viscosity:.001077,k:.602,cp:3999},
 {id:'air',name:'空气',grade:'标准海平面大气',condition:'NASA 标准大气表，288.15 K。',source:'https://ntrs.nasa.gov/api/citations/20060053240/downloads/20060053240.pdf#page=32',model:'fluid',rho:1.225,viscosity:1.789e-5}
]
export function material(id:string){
 const m=materials.find(m=>m.id===id)
 if(!m)throw Error('Unknown material '+id)
 return m
}
export function property(id:string,k:keyof Material){
 const v=material(id)[k]
 if(typeof v!=='number')throw Error('Missing measured property '+id+'.'+k)
 return v
}
export function isotropic(E:number,nu:number){
 if(!(E>0&&nu>-1&&nu<.5))throw Error('Invalid elastic parameters')
 const G=E/(2*(1+nu)),K=E/(3*(1-2*nu))
 return {G,K,lambda:K-2*G/3}
}
