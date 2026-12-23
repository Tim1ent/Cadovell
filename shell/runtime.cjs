const fs=require('fs'),path=require('path')
const required={
 'tifa-bin':['ffmpeg.exe','ffprobe.exe'],
 'tifa-venv':['Scripts/python.exe'],
 'uvr5-models':['UVR_MDXNET_Main.onnx'],
 'uvr5-runtime':['ultimatevocalremovergui-master/separate.py'],
 'lyric2ttml-src':['models/tifa/model.pt']
}
// Only use the explicit current-user runtime installation. Never search the working directory.
module.exports=function repair(root,runtime){
 const local=path.join(root,'.local')
 fs.mkdirSync(local,{recursive:true})
 for(const [name,files] of Object.entries(required)){
  const source=path.join(runtime,name),dest=path.join(local,name)
  if(fs.existsSync(dest)||!files.every(f=>fs.existsSync(path.join(source,f))))continue
  try{fs.symlinkSync(fs.realpathSync.native(source),dest,'junction')}
  catch(e){console.warn('Runtime link',name,e.code)}
 }
}
