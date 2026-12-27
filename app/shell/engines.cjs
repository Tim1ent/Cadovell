const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pipeline}=require('node:stream/promises')
const {execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const required=['tifa-bin/ffmpeg.exe','tifa-bin/ffprobe.exe','tifa-venv/Scripts/python.exe','tifa-venv/Scripts/python312.dll','uvr5-models/UVR_MDXNET_Main.onnx','uvr5-runtime/ultimatevocalremovergui-master/separate.py','lyric2ttml-src/models/tifa/model.pt']
function present(dir){
 try{
  if(!required.every(name=>fs.existsSync(path.join(dir,name))))return false
  // A stale junction can still answer stat() but fail on directory enumeration.
  fs.readdirSync(path.join(dir,'tifa-venv/Scripts'))
  return true
 }catch{return false}
}
async function hash(file){
 const h=crypto.createHash('sha256')
 for await(const chunk of fs.createReadStream(file))h.update(chunk)
 return h.digest('hex')
}
async function install({manifest,library,folder,progress=()=>{},fetcher=fetch}){
 const {packs,expanded,repo,tag}=manifest
 if(!packs.length)throw Error('本版本没有配置组件包')
 if(!folder&&!/^[\w-]+\/[\w.-]+$/.test(repo))throw Error('尚未发布在线组件，请选择离线包目录')
 const base=path.join(library,'.local','engines-v2')
 fs.mkdirSync(base,{recursive:true})
 const cache=path.join(library,'engine-downloads')
 fs.mkdirSync(cache,{recursive:true})
 const stat=fs.statfsSync(base)
 const total=packs.reduce((v,p)=>v+p.size,0)
 if(stat.bavail*stat.bsize<expanded+(folder?0:total)+512*1024**2)throw Error('磁盘可用空间不足，请腾出空间后再试')
 const temp=fs.mkdtempSync(path.join(base,'install-'))
 let done=0
 try{
 for(const [i,part] of packs.entries()){
  if(!/^Cadovell-(?:AI|CPU)-win64-\d+\.(?:zip|7z)$/.test(part.name)||!/^[0-9a-f]{64}$/.test(part.sha256))throw Error('组件清单无效')
  const file=path.join(folder||cache,part.name)
  const report=(stage,n=0)=>progress(stage+' '+(i+1)+'/'+packs.length,Math.floor((done+n)*98/total))
  report('校验')
  let ok=fs.existsSync(file)&&fs.statSync(file).size===part.size&&await hash(file)===part.sha256
  if(!ok&&folder)throw Error('缺少文件或校验失败 '+part.name)
  if(!ok){
   const url='https://github.com/'+repo+'/releases/download/'+encodeURIComponent(tag)+'/'+part.name
   const response=await fetcher(url,{signal:AbortSignal.timeout(1800000)})
   if(!response.ok||!response.body||!response.url.startsWith('https://'))throw Error('下载失败，请检查网络或使用离线包')
   const tmp=file+'.part'
   let n=0
   await pipeline(response.body,async function*(stream){
    for await(const chunk of stream){
     n+=chunk.length
     if(n>part.size)throw Error('组件包大小不符')
     report('下载',n*.75);yield chunk
    }
   },fs.createWriteStream(tmp))
   if(n!==part.size||await hash(tmp)!==part.sha256){fs.unlinkSync(tmp);throw Error('组件包校验失败')}
   fs.renameSync(tmp,file)
  }
  report('安装',part.size*.8)
  await run(path.join(process.env.SystemRoot,'System32','tar.exe'),['-xf',file,'-C',temp],{windowsHide:true,timeout:1200000})
  done+=part.size
 }
 if(manifest.modelDigest){
  const source=path.join(temp,'lyric2ttml-src/models/tifa/model.pt')
  const copy=path.join(temp,'lyric2ttml-src/models/tifa/models/tifa/model.pt')
  if(await hash(source)!==manifest.modelDigest)throw Error('歌词模型校验失败')
  fs.mkdirSync(path.dirname(copy),{recursive:true})
  fs.copyFileSync(source,copy,fs.constants.COPYFILE_EXCL)
 }
 if(!present(temp))throw Error('组件不完整')
 progress('检查 Python 与音频引擎',99)
 await run(path.join(temp,'tifa-bin/ffmpeg.exe'),['-version'],{windowsHide:true})
 await run(path.join(temp,'tifa-venv/Scripts/python.exe'),['-B','-c','import torch,demucs,onnxruntime,soundfile,numpy,torchaudio'],{windowsHide:true,timeout:180000})
 const installed=[],backups=[]
 try{
 for(const name of new Set(required.map(s=>s.split('/')[0]))){
  const dest=path.join(base,name),from=path.join(temp,name)
  if(fs.existsSync(dest)){
   const old=dest+'-backup-'+crypto.randomUUID()
   fs.renameSync(dest,old);backups.push([old,dest])
  }
  fs.renameSync(from,dest);installed.push([dest,from])
 }
 if(!present(base))throw Error('组件目录不可读取，请检查磁盘后重试')
 await run(path.join(base,'tifa-venv/Scripts/python.exe'),['-B','-c','import encodings,sys;print(sys.version)'],{windowsHide:true,timeout:30000})
 }catch(err){
  for(const pair of installed.reverse())fs.renameSync(...pair)
  for(const pair of backups.reverse())fs.renameSync(...pair)
  throw err
 }
 if(!folder)for(const p of packs)fs.rmSync(path.join(cache,p.name),{force:true})
 progress('组件已就绪，请重新选择歌曲',100)
 }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3})}
}
function register({library,manifest,dialog,window}){
 const bundled=process.resourcesPath&&path.join(process.resourcesPath,'engines')
 if(bundled&&manifest.legacy&&!fs.existsSync(path.join(bundled,manifest.packs[0].name))&&fs.existsSync(path.join(bundled,manifest.legacy.packs[0].name)))manifest=manifest.legacy
 const included=!!(bundled&&manifest.packs.length&&manifest.packs.every(p=>fs.existsSync(path.join(bundled,p.name))))
 const state={included,busy:false,status:'',percent:0}
 const ready=()=>present(path.join(library,'.local','engines-v2'))||present(path.join(library,'.local'))
 return async function(req,res,pathname){
  const reply=()=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({...state,ready:ready(),online:!!manifest.repo,gb:(manifest.packs.reduce((a,b)=>a+b.size,0)/1e9).toFixed(1)}))}
  if(req.method!=='POST'||state.busy||pathname==='/api/engines/status')return reply()
  state.busy=true
  try{
   let folder=included?bundled:undefined,selected=manifest
   if(pathname==='/api/engines/offline'){
    const r=await dialog.showOpenDialog(window(),{properties:['openDirectory'],title:'选择包含所有 Cadovell AI 压缩包的文件夹'})
    if(r.canceled){state.busy=false;return reply()}
    folder=r.filePaths[0]
    if(manifest.legacy&&fs.existsSync(path.join(folder,manifest.legacy.packs[0].name)))selected=manifest.legacy
    else if(!fs.existsSync(path.join(folder,manifest.packs[0].name))&&fs.existsSync(path.join(folder,'Cadovell-AI-win64-01.zip')))selected=require('./gpu.json')
   }
   state.percent=0;state.status='准备安装'
   install({manifest:selected,library,folder,progress:(status,percent)=>Object.assign(state,{status,percent})})
    .catch(err=>{state.status=/^[\u4e00-\u9fa5]/.test(err.message)?err.message:'安装失败，请检查网络、磁盘和文件占用后重试';state.percent=0;console.error('Engine installation:',err.code||'failed')})
    .finally(()=>{state.busy=false})
  }catch{state.status='无法选择组件包';state.busy=false}
  reply()
 }
}
module.exports={install,register,hash,present}


