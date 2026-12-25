const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {pipeline} = require('node:stream/promises')
const {spawn} = require('node:child_process')
const {hash} = require('./engines.cjs')
const asset = 'Cadovell-Full-x64.exe'
const manifest = 'cadovell-update.json'
const publicKey = crypto.createPublicKey({key:Buffer.from(require('./update-public.json').spki,'base64'),format:'der',type:'spki'})
function parts(v){
  const m=/^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})(?:-beta\.(0|[1-9]\d{0,6}))?$/.exec(v)
  return m && [Number(m[1]), Number(m[2]), Number(m[3]), m[4]===undefined ? Infinity : Number(m[4])]
}
function newer(a,b){
  const x=parts(a),y=parts(b)
  if(!x||!y||(!b.includes('-beta.')&&a.includes('-beta.')))return false
  for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]>y[i]
  return false
}
function unpack(envelope,key=publicKey){
  const {payload,signature}=envelope
  if(typeof payload!=='string'||!crypto.verify('sha256',Buffer.from(payload),{key,padding:crypto.constants.RSA_PKCS1_PSS_PADDING,saltLength:32},Buffer.from(signature,'base64')))throw Error('更新清单签名无效')
  return JSON.parse(payload)
}
function verify(envelope,version,key=publicKey){
  const data=unpack(envelope,key)
  if(data.product!=='com.cadovell.player'||data.platform!=='win32-x64'||data.version!==version||!parts(version)||!/^[a-f0-9]{64}$/.test(data.sha256)||!Number.isSafeInteger(data.size)||data.size<=0||data.size>=2**31)throw Error('更新清单不匹配')
  return data
}
async function request(url,fetcher,ms=20000){
  const r=await fetcher(url,{headers:{'User-Agent':'Cadovell-Desktop'},signal:AbortSignal.timeout(ms)})
  if(!r.ok || (r.url && !r.url.startsWith('https:')))throw Error('无法获取更新')
  return r
}
async function json(url,fetcher,limit){
  const r=await request(url,fetcher)
  let size=0;const chunks=[]
  for await(const chunk of r.body){
    if((size+=chunk.length)>limit)throw Error('清单过大')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
async function discover(repo,current,fetcher=fetch,key=publicKey){
  if(!/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(repo))throw Error('未配置更新仓库')
  const releases=await json('https://api.github.com/repos/'+repo+'/releases?per_page=30',fetcher,4*1024*1024)
  let version=current
  for(const r of releases){
    const v=r.tag_name?.slice(1)
    if(r.draft||!r.tag_name?.startsWith('v')||!newer(v,version)||r.prerelease&&!current.includes('-beta.'))continue
    if([asset,manifest].every(name=>r.assets?.some(a=>a.name===name&&a.state==='uploaded')))version=v
  }
  if(version===current)return null
  const base='https://github.com/'+repo+'/releases/download/v'+version+'/'
  const envelope=await json(base+manifest,fetcher,16384)
  return {...verify(envelope,version,key),url:base+asset}
}
function chooseUpdate(full,current,failed=false){
  const d=full.delta
  if(failed || !d || d.from!==current || !newer(full.version,current) ||
    !Number.isSafeInteger(d.size) || d.size<=0 || d.size>=full.size ||
    !/^[0-9a-f]{64}$/.test(d.sha256)) return full
  return {...d,version:full.version,incremental:true,url:full.url.replace(/Cadovell-Full-x64\.exe$/,'Cadovell-Delta-x64.exe')}
}
async function valid(file,item){
  try{return (await fs.promises.stat(file)).size===item.size&&await hash(file)===item.sha256}catch{return false}
}
async function download(dir,item,progress=()=>{},fetcher=fetch){
  await fs.promises.mkdir(dir,{recursive:true})
  const file=path.join(dir,'Cadovell-'+item.version+(item.incremental?'-delta':'')+'.exe')
  if(await valid(file,item))return file
  const space=await fs.promises.statfs(dir)
  if(space.bavail*space.bsize<item.size+2*1024**3)throw Error('更新空间不足')
  const temp=file+'.part'
  let closed
  let n=0
  try{
    const r=await request(item.url,fetcher,3600000)
    const output=fs.createWriteStream(temp,{flags:'w'})
    closed=new Promise(resolve=>output.once('close',resolve))
    await pipeline(r.body,async function*(chunks){
      for await(const chunk of chunks){
        n+=chunk.length
        if(n>item.size)throw Error('大小不匹配')
        progress(Math.floor(100*n/item.size))
        yield chunk
      }
    },output)
    if(!await valid(temp,item))throw Error('安装包校验失败')
    await fs.promises.rename(temp,file)
    return file
  }finally{await closed;await fs.promises.rm(temp,{force:true})}
}
async function install(file,item,launcher=spawn){
  if(!await valid(file,item))throw Error('安装包校验失败')
  await new Promise((resolve,reject)=>{
    const child=launcher(file,['/S','--updated','--force-run','/currentuser'],{detached:true,stdio:'ignore',windowsHide:true})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
}
function source(envelope,key=publicKey){
  const msg=unpack(envelope,key)
  if(msg.product!=='com.cadovell.player'||msg.type!=='github-releases'||!/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(msg.repo))throw Error('无效更新源')
  return msg.repo
}
function setup({app,dialog,repo,win,refresh}){
  const current=app.getVersion(),dir=path.join(app.getPath('userData'),'updates')
  const sourceFile=path.join(dir,'source.json')
  if(!repo)try{ repo=source(JSON.parse(fs.readFileSync(sourceFile,'utf8'))) }catch{}
  let busy=false,label='检查更新',ready=null
  const set=s=>{if(label!==s){label=s;refresh()}}
  const ask=(message,detail,buttons=['知道了'])=>dialog.showMessageBox({type:'info',title:'Cadovell · 更新',message,detail,buttons,cancelId:buttons.length-1,defaultId:buttons.length-1,noLink:true}).then(r=>r.response)
  async function check(manual){
    if(busy||!app.isPackaged||process.env.CADOVELL_QA==='1')return
    if(!repo){
      if(!manual)return
      if(await ask('Cadovell '+current,'本地测试版尚未连接更新源。发布后，可导入开发者签名的 cadovell-source.json。',['导入更新源','关闭'])!==0)return
      const pick=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Cadovell 更新源',extensions:['json']}]})
      if(pick.canceled)return
      try{
        const file=pick.filePaths[0]
        if(fs.statSync(file).size>16384)throw Error()
        const text=fs.readFileSync(file,'utf8'),next=source(JSON.parse(text))
        if(await ask('连接更新源？','将从 github.com/'+next+' 检查版本并下载更新。',['连接','取消'])!==0)return
        fs.mkdirSync(dir,{recursive:true})
        fs.writeFileSync(sourceFile,text)
        repo=next
        schedule()
      }catch{await ask('无法导入更新源','请使用此版本对应的已签名更新源文件。');return}
    }
    busy=true
    try{
      if(!ready){
        set('正在检查更新…')
        const full=await discover(repo,current)
        if(!full){if(manual)await ask('当前已是最新版本',current);return}
        const marker=path.join(dir,full.version+'.attempted')
        const item=chooseUpdate(full,current,fs.existsSync(marker))
        const summary=item.incremental?'增量包约 '+(item.size/1e6).toFixed(1)+' MB':'完整版约 '+(item.size/1e9).toFixed(2)+' GB'
        if(await ask('发现 Cadovell '+item.version,summary+'，下载期间可以继续听歌。',['后台下载','稍后'])!==0)return
        set('下载更新 0%')
        let file
        try{
          file=await download(dir,item,p=>{set('下载更新 '+p+'%');win.setProgressBar(p/100)})
        }catch(err){
          if(item.incremental){
            fs.writeFileSync(marker,'failed')
            await ask('增量下载未完成','下次检查可选择下载完整包。')
            return
          }
          throw err
        }
        win.setProgressBar(-1)
        ready={file,item}
      }
      if(await ask('更新已就绪','安装 '+ready.item.version+' 将停止当前播放和音频处理，安装完成后自动重启。',['安装并重启','稍后'])!==0)return
      if(ready.item.incremental)fs.writeFileSync(path.join(dir,ready.item.version+'.attempted'),'installing')
      await install(ready.file,ready.item)
      app.quit()
    }catch{
      ready=null
      if(manual||label.startsWith('下载'))await ask('暂时无法更新','请检查网络、可用空间和更新包签名。当前版本仍可继续使用。')
    }finally{
      busy=false
      if(!win.isDestroyed())win.setProgressBar(-1)
      set(ready?'安装更新并重启':'检查更新')
    }
  }
  function schedule(){
    fs.promises.readdir(dir).then(files=>Promise.all(files.filter(f=>{
      const m=/^Cadovell-([\d.]+(?:-beta\.\d+)?)(?:-delta)?\.exe(\.part)?$/.exec(f)
      return m&&parts(m[1])&&(m[2]||!newer(m[1],current))
    }).map(f=>fs.promises.rm(path.join(dir,f),{force:true})))).catch(()=>{})

    setInterval(()=>{if(!ready)void check(false)},6*3600000).unref()
  }
  if(app.isPackaged&&repo&&process.env.CADOVELL_QA!=='1'){
    schedule()
    setTimeout(()=>check(false),20000).unref()
  }
  return ()=>({label,enabled:!busy,click:()=>check(true)})
}
module.exports={chooseUpdate,setup,source,newer,verify,discover,download,valid,install}
