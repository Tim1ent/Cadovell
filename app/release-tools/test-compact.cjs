const path=require('node:path'),fs=require('node:fs')
const {install,present,hash}=require('../shell/engines.cjs')
const {execFileSync}=require('node:child_process')
async function check(){
 const dir=path.resolve(__dirname,'../stage/compact-dist/win-unpacked')
 const profile=fs.mkdtempSync(path.resolve(__dirname,'../stage/compact-qa-'))
 const library=path.join(profile,'Library')
 const manifest=require('../stage/compact-app/engines.json')
 const folder=path.join(dir,'resources/engines')
 if(fs.readdirSync(folder).join()!==manifest.packs[0].name)throw Error('Extra or missing payload')
 await install({manifest,folder,library,progress:console.log})
 const base=path.join(library,'.local/engines-v2')
 if(!present(base))throw Error('Incomplete installation')
 for(const f of ['model.pt','models/tifa/model.pt']){
  if(await hash(path.join(base,'lyric2ttml-src/models/tifa',f))!==manifest.modelDigest)throw Error('Model mismatch')
 }
 console.log('PASS offline installation',profile)
 execFileSync(process.execPath,['shell/smoke.mjs',path.join(dir,'Cadovell.exe')],{cwd:path.resolve(__dirname,'..'),stdio:'inherit',env:{...process.env,CADOVELL_QA_HOME:profile}})
}
check().catch(e=>{console.error(e);process.exitCode=1})
