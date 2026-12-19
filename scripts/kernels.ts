/** Build a deterministic, offline, import-free solver image for both the
 * browser worker and node. No Cargo invocation is needed for normal npm use. */
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
const only=process.argv.find(a=>a.startsWith('--only='))?.slice(7)
if(only&&!['particles','surface','swell','surf'].includes(only))throw Error('Unknown kernel '+only)
for(const {crate,name,modules,api} of [
 {crate:'surf',name:'surf',modules:['lib','flux','reconstruct','spray','raster'],api:['advance','capacity','raster_create','raster_field','raster']},
 {crate:'swell',name:'swell',modules:['lib','transform'],api:['transform','project']},
 {crate:'particles',name:'particle',modules:['interpolate','lib','pairs'],api:['transfer','sample','midpoint','redistribute']},
 {crate:'surface',name:'surface',modules:['density','lib','mesh'],api:['prepare','evaluate','finish']}
]){
if(only&&only!==crate)continue
const dir=resolve('kernels',crate)
const files=['Cargo.lock','Cargo.toml',...modules.map(m=>'src/'+m+'.rs')]
const input=createHash('sha256')
for(const file of files)input.update(file).update('\0').update(readFileSync(resolve(dir,file),'utf8').replaceAll('\r\n','\n')).update('\0')
const source=input.digest('hex')
const out='src/native/'+name+'-image.ts'
const hash=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
function validate(data:Uint8Array<ArrayBuffer>){
 const mod=new WebAssembly.Module(data)
 assert.deepEqual(WebAssembly.Module.imports(mod),[])
 const exports=new Set(WebAssembly.Module.exports(mod).map(e=>e.name))
 for(const key of ['create','field',...api,'memory'])assert.ok(exports.has(key))
 console.log(hash(data),data.length,'bytes, standalone wasm32 SIMD')
}
if(process.argv.includes('--check')){
 const {image,compilerInput,digest}=await import('../'+out)
 assert.equal(compilerInput,source,'Native source changed. Run npm run kernels.')
 const bytes=Buffer.from(image,'base64')
 assert.equal(hash(bytes),digest)
 validate(bytes)
}else{
 const target=resolve(dir,'target')
 const build=spawnSync('cargo',['build','--release','--target','wasm32-unknown-unknown','--offline','--locked'],{
  cwd:dir,stdio:'inherit',windowsHide:true,
  env:{...process.env,CARGO_TARGET_DIR:target,CARGO_ENCODED_RUSTFLAGS:'-Ctarget-feature=+simd128\x1f--remap-path-prefix='+dir+'=/'+crate}
 })
 if(build.status!==0)throw build.error??Error('Cargo build failed')
 const bytes=readFileSync(resolve(target,'wasm32-unknown-unknown/release/reality_'+crate+'.wasm'))
 validate(bytes)
 mkdirSync('src/native',{recursive:true})
 const chunks=bytes.toString('base64').match(/.{1,108}/g)!.map(s=>" '"+s+"'").join('+\n')
 writeFileSync(out,"// Generated from kernels/"+crate+" by npm run kernels. Do not edit.\n"+
    "export const compilerInput='"+source+"'\nexport const digest='"+hash(bytes)+"'\nexport const image=\n"+chunks+"\n")
}
}
