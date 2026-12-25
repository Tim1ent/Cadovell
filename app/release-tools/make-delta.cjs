const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {gzipSync}=require('node:zlib')
const {newer}=require('../shell/updater.cjs')
const sha=data=>crypto.createHash('sha256').update(data).digest('hex')
const num=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b}
const str=s=>{const b=Buffer.from(s);return Buffer.concat([num(b.length),b])}
// Content-defined boundaries resynchronize after insertions in the ASAR archive.
function* chunks(bytes){
  let start=0,h=0
  for(let i=0;i<bytes.length;i++){
    h=((h<<1)+Math.imul(bytes[i]+1,0x9e3779b1))>>>0
    const n=i-start+1
    if(n>=65536 || n>=4096 && (h&16383)===0 || i===bytes.length-1){
      yield [start,bytes.subarray(start,i+1)]
      start=i+1;h=0
    }
  }
}
function diff(old,next){
  const map=new Map(),ops=[]
  for(const [pos,bytes] of chunks(old))map.set(sha(bytes),pos)
  for(const [,bytes] of chunks(next)){
    const pos=map.get(sha(bytes))
    ops.push(num(pos??-1),num(bytes.length))
    if(pos===undefined)ops.push(bytes)
  }
  return Buffer.concat([...ops,num(-2)])
}
function walk(root,dir=''){
  return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(d=>{
    if(d.isSymbolicLink())throw Error('Unexpected link')
    const f=path.join(dir,d.name)
    return d.isDirectory()?walk(root,f):[f]
  }).sort()
}
function build(base,target,assets){
  const asar=require('../shell/node_modules/@electron/asar')
  const version=root=>JSON.parse(asar.extractFile(path.join(root,'resources/app.asar'),'package.json')).version
  const from=version(base),to=version(target)
  if(!newer(to,from)||to!==require('../shell/app.json').version)throw Error('Wrong release pair')
  const files=walk(target)
  const parts=[str(from),str(to),num(files.length)]
  for(const f of files){
    const a=path.join(base,f),b=path.join(target,f)
    const old=fs.existsSync(a)?fs.readFileSync(a):null
    const before=old?sha(old):''
    const after=sha(fs.readFileSync(b))
    parts.push(str(f),str(before),str(after))
    if(before!==after){
      const ops=diff(old||Buffer.alloc(0),fs.readFileSync(b))
      parts.push(ops)
      console.log(f,ops.length)
    }
  }
  const workspace=fs.mkdtempSync(path.join(require('os').tmpdir(),'cadovell-delta-'))
  const blob=path.join(workspace,'delta.gz')
  try{
    fs.writeFileSync(blob,gzipSync(Buffer.concat(parts),{level:9}))
    const file=path.resolve(assets,'Cadovell-Delta-x64.exe')
    execFileSync(path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
      ['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:'+path.resolve(__dirname,'../shell/icon.ico'),'/resource:'+blob+',delta','/out:'+file,path.join(__dirname,'Delta.cs')],{stdio:'inherit'})
    const result={from,size:fs.statSync(file).size,sha256:sha(fs.readFileSync(file))}
    fs.writeFileSync(path.join(assets,'delta-meta.json'),JSON.stringify(result))
    console.log(result)
  }finally{fs.rmSync(workspace,{recursive:true,force:true})}
}
module.exports={chunks,diff}
if(require.main===module)build(...process.argv.slice(2))
