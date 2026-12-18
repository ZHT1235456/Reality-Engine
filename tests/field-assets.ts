import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {surfaces} from '../src/view/sites/fabric.ts'
import {radianceFiles,integrateSky} from '../src/view/sky-light.ts'
import {experiment} from './harness.ts'

export function testFieldAssets(){
 experiment(9,'天空积分 · 直射光分离、色度与球面积分守恒',check=>{
  const w=38,h=19,data=new Float32Array(4*w*h).fill(1)
  const i=8,j=6
  const patch=[28,82,47]
  data.set(patch,4*(j*w+i))
  const k=integrateSky(data,w,h)
  const theta=Math.PI*(j+.5)/h,az=2*Math.PI*((i+.5)/w-.5)
  const [x,y,z]=k.direction
  check('主光方向差',Math.hypot(x-Math.sin(theta)*Math.cos(az),y-Math.cos(theta),z-Math.sin(theta)*Math.sin(az)),1e-14)
  const angle=2*Math.PI/w*(Math.cos(Math.PI*j/h)-Math.cos(Math.PI*(j+1)/h))
  const diff=k.radiance.map((r,t)=>Math.abs(r/angle+k.diffuse[4*(j*w+i)+t]-patch[t]))
  check('最大通道积分偏差',Math.max(...diff),2e-6)
  check('其他区域辐亮度被改写',+k.diffuse.some((x,t)=>Math.floor(t/4)!==j*w+i&&x!==1),0)
  return {angularCell_sr:angle,diff}
 })
 experiment(9,'外场资源 · 离线覆盖、来源与文件完整性',check=>{
  const dir='public/sites/'
  const {total,assets}=JSON.parse(readFileSync(dir+'credits.json','utf8')) as {
   total:number;assets:{asset:string;file:string;url:string;bytes:number;sha256:string}[]
  }
  const names=new Set<string>(Object.values(radianceFiles))
  for(const id of Object.values(surfaces))for(const kind of ['diff','arm','nor_gl'])names.add(id+'_'+kind+'_1k.jpg')
  const local=new Set(readdirSync(dir).filter(f=>f!=='credits.json'&&!f.startsWith('.')))
  const invalid:string[]=[]
  let bytes=0
  for(const a of assets){
   if(!local.delete(a.file)||!names.delete(a.file))throw Error('未登记、未使用或重复 '+a.file)
   const source=readFileSync(dir+a.file)
   bytes+=source.byteLength
   if(!a.url.startsWith('https://dl.polyhaven.org/file/ph-assets/')||!a.url.endsWith('/'+a.file)||
      a.bytes!==source.byteLength||createHash('sha256').update(source).digest('hex')!==a.sha256)invalid.push(a.file)
  }
  check('缺少来源或文件',local.size+names.size,0)
  check('与资源清单不符',invalid.length,0)
  check('文件总长偏差',Math.abs(bytes-total),0,'bytes')
  return {files:assets.length,bytes,invalid}
 })
}
