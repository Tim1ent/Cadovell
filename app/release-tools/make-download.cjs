const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {verify,valid}=require('../shell/updater.cjs')
const cfg=require('../release.json')
async function build(dir){
 const v=cfg.tag.slice(1),item=verify(JSON.parse(fs.readFileSync(path.join(dir,'cadovell-update.json'),'utf8')),v)
 const file=path.join(dir,'Cadovell-Full-x64.exe')
 if(!await valid(file,item))throw Error('Signed asset mismatch')
 const url='https://github.com/'+cfg.repo+'/releases/download/'+cfg.tag+'/Cadovell-Full-x64.exe'
 const block=8388608, hashes=[]
 for await(const data of fs.createReadStream(file,{highWaterMark:block}))hashes.push(crypto.createHash('sha256').update(data).digest('hex'))
 const meta=path.join(dir,'DownloadInfo.cs')
 fs.writeFileSync(meta,'static class Info { public const string Url="'+url+'", Hash="'+item.sha256+'", Version="'+v+'"; public const int Size='+item.size+', Block='+block+'; public static readonly string[] Parts={'+hashes.map(h=>JSON.stringify(h)).join(',')+'}; }')
 const out=path.join(dir,'Cadovell-Download-x64.exe')
 execFileSync(path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/optimize+','/target:winexe','/platform:x64','/codepage:65001','/win32icon:'+path.join(__dirname,'../shell/icon.ico'),'/out:'+out,meta,path.join(__dirname,'Download.cs')],{stdio:'inherit'})
 console.log(out,fs.statSync(out).size,hashes.length)
}
build(path.resolve(process.argv[2]||'beta14-auto')).catch(e=>{console.error(e.message);process.exitCode=1})
