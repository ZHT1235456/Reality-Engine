import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Desktop build requires Windows x64')
const cmd=spawnSync(process.execPath,['node_modules/@tauri-apps/cli/tauri.js','build','--no-bundle','--','--locked'],{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:resolve('src-tauri/target')}})
if(cmd.status!==0)process.exit(cmd.status??1)
const dir=resolve('release'),exe='Reality Engine.exe'
mkdirSync(dir,{recursive:true})
const source=resolve('src-tauri/target/release/reality-engine.exe'),dest=resolve(dir,exe)
if(statSync(source).size<1024*1024||readFileSync(source).subarray(0,2).toString()!=='MZ')throw Error('Invalid desktop build')
copyFileSync(source,dest)
const hash=createHash('sha256').update(readFileSync(dest)).digest('hex')
writeFileSync(resolve('reports/desktop.sha256'),hash+'  '+exe+'\n')
console.log(dest,statSync(dest).size,'bytes',hash)
