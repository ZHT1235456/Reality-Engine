import {Assembly,block,tube,type AssemblyModel} from '../geometry/assembly.ts'
import {fittings} from '../models/hardware.ts'
import {outward,plaque,nose} from '../models/finish.ts'
import {fromTo,identity,X,Y} from '../math/linear.ts'

/** Parts within the existing 7.5 kg aggregate. The traction battery and
 * emergency battery are independent. Don't add the enclosure mass twice. */
export function dressPack(model:AssemblyModel){
 const pack=model.parts.find(p=>p.name.endsWith(' · 附加载荷'))
 if(!pack)throw Error('缺少应急电源质量件')
 const group='应急电源 · 51.2 V',shell=0x194553,lid=0x28757a,lime=0x81efc0
 pack.color=shell;pack.finish='paint';pack.basis='aggregate'
 const a=new Assembly().group(group,pack.p)
 const {part,c,cable}=fittings(a),rot=fromTo(Y,X)
 part(group,'密封顶盖',block(.16,.009,.167,.0043),[0,.051,0],lid,'al6061','paint',0)
 part(group,'周边垫圈',block(.159,.004,.168,.0017),[0,.0455,0],c.rubber,'rubber','rubber',0)
 part(group,'端面隔振座',block(.187,.011,.204,.005),[0,-.048,0],c.graphite,'rubber','rubber',0)
 for(const d of [-1,1]){
  for(const s of [-1,1]){
   part(group,'护角 '+d+' '+s,block(.018,.101,.018,.004),[d*.072,.002,s*.076],c.dark,'pom','rubber',0)
   part(group,'盖板紧固 '+d+' '+s,tube(.004,.004,0,6),[d*.071,.057,s*.075],c.silver,'ss304','brushed',0)
   part(group,'挂耳 '+d+' '+s,block(.018,.021,.017,.003),[d*.055,.063,.057*s],c.gun,'al6061','paint',0)
   part(group,'搭扣 '+d+' '+s,block(.015,.042,.009,.003),[d*.054,.029,.086*s],c.silver,'ss304','metal',0)
  }
  part(group,'折叠提手 '+d,block(.118,.012,.014,.005),[0,.072,d*.057],c.dark,'rubber','rubber',0)
  plaque(a,group,'电气规格 '+d,{design:'identity',width:.086,height:.046,title:'DC  51',subtitle:'16 AH   /   819 WH',ink:c.frost,base:c.dark,signal:lime},[0,.009,d*.084],outward(d))
  const color=d<0?0xdd422d:c.dark
  part(group,'线缆接头 '+d,tube(.012,.014,0,10),[.081,.024,.032*d],color,'pom','matte',0,rot)
  cable(group,'输出线 '+d,[[.086,.024,.032*d],[.105,.026,.037*d],[.131,.016,.043*d],[.139,-.025,.056*d],[.143,-.062,.069*d]],.004,color)
 }
 for(let i=0;i<6;i++)part(group,'散热凸筋 '+i,block(.16,.003,.171,.0014),[0,-.039+i*.006,.001],lid,'al6061','paint',0)
 plaque(a,group,'转运编号',{design:'plate',width:.092,height:.073,title:'P 02',subtitle:'POWER POD',ink:c.frost,base:c.graphite,signal:lime},[0,.056,0],identity())
 plaque(a,group,'后侧绝缘警告',{design:'hazard',width:.117,height:.037,signal:0xeac652,base:c.dark},[-.079,.006,0],nose(-1))
 model.groups.push(group);model.parts.push(...a.parts)
}
