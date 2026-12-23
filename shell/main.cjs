const {app,BrowserWindow,Menu,Tray,dialog,shell,session,globalShortcut}=require('electron')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto')
const {configureBackend}=require('./backend.cjs')
app.setName('Cadovell')
app.setAppUserModelId('com.cadovell.player')
const profile=process.env.CADOVELL_QA==='1'&&process.env.CADOVELL_QA_HOME?path.resolve(process.env.CADOVELL_QA_HOME):path.join(app.getPath('appData'),process.env.CADOVELL_QA==='1'?'Cadovell QA':'Cadovell Desktop')
app.setPath('userData',profile)
const root=path.join(profile,'Library')
const port=process.env.CADOVELL_QA==='1'?49328:49327,host='127.0.0.1:'+port,origin='http://'+host
const token=crypto.randomUUID()
const icon=path.join(__dirname,'icon.png')
const client=path.join(__dirname,'client')
const types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',wasm:'application/wasm',webp:'image/webp',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2',ttf:'font/ttf',json:'application/json',wav:'audio/wav',mp3:'audio/mpeg',mjs:'text/javascript'}
let win,tray,server,quitting=false
function show(){if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus()}
function serve(req,res){
 const bad=code=>{if(!res.headersSent)res.writeHead(code);res.end()}
 if(req.headers.host!==host||!req.url.startsWith('/')||req.url.startsWith('//')||req.headers['sec-fetch-site']==='cross-site')return bad(403)
 const url=new URL(req.url,origin)
 if(url.origin!==origin)return bad(403)
 if(url.pathname.startsWith('/api/')){
  const floating=['device','command','close'].some(a=>url.pathname==='/api/desktop-floating/'+a)&&url.searchParams.has('id')
  if(!floating&&req.headers['x-cadovell-session']!==token)return bad(403)
  delete req.headers['x-cadovell-session']
  if(['/api/engines/status','/api/engines/install','/api/engines/offline'].includes(url.pathname))return engines(req,res,url.pathname)
  let i=0
  const next=()=>{if(i>=handlers.length)return bad(404);Promise.resolve().then(()=>handlers[i++](req,res,next)).catch(()=>bad(500))}
  return next()
 }
 if(!['GET','HEAD'].includes(req.method))return bad(405)
 let name
 try{name=decodeURIComponent(url.pathname.slice(1))||'index.html'}catch{return bad(400)}
 if(!/^[a-zA-Z0-9_.\- /]+$/.test(name)||name.includes('..'))return bad(404)
 const file=path.resolve(client,name)
 if(!file.startsWith(client+path.sep))return bad(403)
 fs.stat(file,(err,st)=>{
  if(err||!st.isFile())return bad(404)
  const mime=types[path.extname(file).slice(1)]||'application/octet-stream'
  res.writeHead(200,{'Content-Type':mime,'Content-Length':st.size,'X-Frame-Options':'DENY','Cache-Control':'no-cache'})
  if(req.method==='HEAD')return res.end()
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 })
}
const handlers=[]
const engines=require('./engines.cjs').register({library:root,manifest:require('./engines.json'),dialog,window:()=>win})
async function start(){
 fs.mkdirSync(path.join(root,'scripts'),{recursive:true})
 for(const file of fs.readdirSync(path.join(__dirname,'python')))fs.copyFileSync(path.join(__dirname,'python',file),path.join(root,'scripts',file))
 if(process.env.CADOVELL_QA!=='1')require('./runtime.cjs')(root,path.join(app.getPath('home'),'.cadovell','runtime'))
 const nativeDir=app.isPackaged?path.join(process.resourcesPath,'native'):path.resolve(__dirname,'../native')
 server=http.createServer(serve)
 await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
 configureBackend({httpServer:server,middlewares:{use:fn=>handlers.push(fn)}},root,nativeDir)
 const ses=session.defaultSession
 ses.setPermissionRequestHandler((_wc,_p,cb)=>cb(false))
 ses.webRequest.onBeforeSendHeaders((d,cb)=>{
  const headers=d.requestHeaders
  delete headers['x-cadovell-session']
  if(d.url.startsWith(origin+'/api/'))headers['x-cadovell-session']=token
  cb({requestHeaders:headers})
 })
 Menu.setApplicationMenu(null)
 win=new BrowserWindow({width:1180,height:820,minWidth:390,minHeight:540,show:false,titleBarStyle:'hidden',titleBarOverlay:{color:'#00000000',symbolColor:'#858585',height:30},title:'Cadovell',icon,backgroundColor:'#eeefec',webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,autoplayPolicy:'no-user-gesture-required'}})
 win.webContents.on('will-navigate',(e,url)=>{if(new URL(url).origin!==origin)e.preventDefault()})
 win.webContents.setWindowOpenHandler(({url})=>{
  if(/^https:\/\/(?:[\w-]+\.)*(?:music\.163\.com|y\.qq\.com|kugou\.com)\//i.test(url))void shell.openExternal(url)
  return {action:'deny'}
 })
 win.on('close',e=>{if(!quitting){e.preventDefault();win.hide()}})
 win.on('minimize',()=>win.hide())
 win.webContents.on('render-process-gone',()=>{if(!quitting)win.reload()})
 tray=new Tray(icon)
 tray.setToolTip('Cadovell · 双击打开播放器')
 tray.on('click',show)
 const updateItem=require('./updater.cjs').setup({app,dialog,repo:require('./update-source.json').repo,win,refresh:refreshMenu})
 function refreshMenu(){if(!tray.isDestroyed())tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 Cadovell',click:show},{label:'最小化到托盘',click:()=>win.hide()},{type:'separator'},{label:'开机启动',type:'checkbox',checked:app.getLoginItemSettings().openAtLogin,enabled:app.isPackaged&&!process.env.PORTABLE_EXECUTABLE_FILE,click:item=>app.setLoginItemSettings({openAtLogin:item.checked})},{type:'separator'},updateItem(),{label:'退出 Cadovell',click:()=>app.quit()}]))}
 refreshMenu()
 globalShortcut.register('CommandOrControl+Alt+M',()=>win.isVisible()?win.hide():show())
 await win.loadURL(origin+'/')
 show()
}
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',show)
 app.on('before-quit',()=>{quitting=true;globalShortcut.unregisterAll();tray?.destroy();server?.close();server?.closeAllConnections()})
 app.whenReady().then(start).catch(e=>{
  const msg=e.code==='EADDRINUSE'?'本机端口 49327 已被占用，请关闭冲突程序后重试。':e.message
  dialog.showErrorBox('Cadovell 启动失败',msg);app.quit()
 })
}
