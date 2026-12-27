const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {hash}=require('../shell/engines.cjs')
const root=path.resolve(__dirname,'../stage')
const dir=path.join(root,'engines'), src=require('../shell/engines.json'),input=src.packs[0]
const archive=path.join(dir,input.name)
const model='lyric2ttml-src/models/tifa/model.pt', duplicate='lyric2ttml-src/models/tifa/models/tifa/model.pt'
const tar=path.join(process.env.SystemRoot,'System32/tar.exe')
const run=(exe,args,cwd)=>execFileSync(exe,args,{cwd,windowsHide:true,stdio:'inherit'})
async function main(){
 if(await hash(archive)!==input.sha256)throw Error('Invalid engine source')
 const work=fs.mkdtempSync(path.join(root,'compact-'))
 try{
 const from=path.join(work,'source'),to=path.join(work,'check')
 fs.mkdirSync(from);fs.mkdirSync(to)
 run(tar,['-xf',archive,'-C',from],work)
 const digest=await hash(path.join(from,model))
 if(digest!==await hash(path.join(from,duplicate)))throw Error('Models differ')
 const name=input.name.replace(/\.zip$/,'.7z'),file=path.join(dir,name)
 if(!process.argv.includes('--verify-existing')){
 const tmp=path.join(work,name)
 run(process.env.SEVEN_ZIP||'7za.exe',['a',tmp,'.','-x!'+duplicate,'-mx=6','-m0=lzma2','-mf=off','-ms=512m','-mmt=4','-bsp0'],from)
 fs.renameSync(tmp,file)
 }
 run(tar,['-xf',file,'-C',to],work)
 if(fs.existsSync(path.join(to,duplicate)))throw Error('Duplicate remained')
 fs.mkdirSync(path.dirname(path.join(to,duplicate)),{recursive:true})
 fs.copyFileSync(path.join(to,model),path.join(to,duplicate))
 const list=base=>fs.readdirSync(base,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>path.relative(base,path.join(e.parentPath,e.name))).sort()
 const files=list(from)
 require('node:assert/strict').deepEqual(list(to),files)
 for(const f of files)if(!fs.readFileSync(path.join(from,f)).equals(fs.readFileSync(path.join(to,f))))throw Error('Mismatch '+f)
 const pack={name,size:fs.statSync(file).size,sha256:await hash(file)}
 const staged=path.join(root,'compact-app')
 fs.cpSync(path.join(root,'app'),staged,{recursive:true,force:true})
 fs.copyFileSync(path.join(__dirname,'../shell/engines.cjs'),path.join(staged,'engines.cjs'))
 const previous=require(path.join(root,'app/engines.json'))
 fs.writeFileSync(path.join(staged,'engines.json'),JSON.stringify({...previous,repo:'',packs:[pack],legacy:src,modelDigest:digest}))
 console.log('Verified files:',files.length,pack)
 }finally{fs.rmSync(work,{recursive:true,force:true,maxRetries:3})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
