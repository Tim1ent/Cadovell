const {build,Platform,Arch}=require('electron-builder')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||= 'https://npmmirror.com/mirrors/electron-builder-binaries/'
const compact=process.argv.includes('--compact')
const appDir=path.join(root,compact?'stage/compact-app':'stage/app')
const pack=(compact?require(path.join(appDir,'engines.json')):require('./engines.json')).packs[0]
const offline=true
if(offline){
 const fs=require('node:fs')

 const file=path.join(root,'stage/engines',pack.name)
 if(fs.statSync(file).size!==pack.size)throw Error('组件包大小不匹配')
 const hash=require('node:crypto').createHash('sha256')
 const fd=fs.openSync(file,'r'),buf=Buffer.alloc(1024*1024)
 try{for(let n;(n=fs.readSync(fd,buf));)hash.update(buf.subarray(0,n))}finally{fs.closeSync(fd)}
 if(hash.digest('hex')!==pack.sha256)throw Error('组件包校验失败')
}
const extra=[{from:path.join(root,'public/licenses'),to:'licenses'},...['THIRD_PARTY_NOTICES.md','PRIVACY.md','LICENSE'].map(name=>({from:path.resolve(root,'..',name==='LICENSE'?'':'docs',name),to:name})),{from:path.join(root,'stage/engines'),to:'engines',filter:[pack.name]}]
build({projectDir:__dirname,targets:Platform.WINDOWS.createTarget(['nsis'],Arch.x64),publish:'never',config:{
 appId:'com.cadovell.player',productName:'Cadovell',electronVersion:require('electron/package.json').version,
 electronDist:path.resolve(__dirname,'node_modules/electron/dist'),
 directories:{app:appDir,output:path.join(root,compact?'stage/compact-dist':'beta14-auto')},
 npmRebuild:false,asar:true,compression:compact?'normal':'store',
 extraResources:[...extra,{from:path.join(root,'stage/directml'),to:'directml',filter:['**/*','!**/__pycache__/**']},{from:path.join(root,'stage/native'),to:'native',filter:['**/*','!**/*.pdb','!**/*.xml']}],
 win:{icon:path.join(__dirname,'icon.ico'),signExecutable:!!process.env.CSC_LINK},
 nsis:{...(compact?{differentialPackage:false,preCompressedFileExtensions:['.7z']}:{}),oneClick:false,perMachine:false,allowElevation:false,include:path.join(__dirname,'cadovell.nsh'),installerLanguages:['zh_CN'],language:'2052',installerIcon:path.join(__dirname,'icon.ico'),allowToChangeInstallationDirectory:false,createDesktopShortcut:true,artifactName:compact?'Cadovell-Compact-x64.exe':'Cadovell-Full-x64.exe',runAfterFinish:false}
}}).then(console.log).catch(e=>{console.error(e);process.exitCode=1})


