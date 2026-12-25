const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const {newer, verify, valid} = require('../shell/updater.cjs')
const repo = 'Tim1ent/Cadovell'
const root = path.resolve(__dirname, '../..')
const app = path.join(root, 'app')
const run = (bin,args,opts={}) => execFileSync(bin,args,{cwd:root,encoding:'utf8',windowsHide:true,...opts}).trim()
const git = (...args) => run('git',args)
const check = (ok,msg) => { if (!ok) throw Error(msg) }
const json = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const exe = 'Cadovell-Full-x64.exe'
const manifest = 'cadovell-update.json'
function installed(){
  const fd = fs.openSync(path.join(process.env.LOCALAPPDATA,'Programs/Cadovell/resources/app.asar'),'r')
  try {
    const read = (n,offset) => {
      check(n>0 && n<32000000,'Invalid archive length')
      const b=Buffer.alloc(n)
      check(fs.readSync(fd,b,0,n,offset)===n,'Incomplete archive')
      return b
    }
    const h=read(16,0), p=JSON.parse(read(h.readUInt32LE(12),16)).files['package.json']
    return JSON.parse(read(p.size,8+h.readUInt32LE(4)+Number(p.offset))).version
  } finally { fs.closeSync(fd) }
}
async function main(){
  const dir=fs.realpathSync(process.argv[2])
  const file=name=>path.join(dir,name)
  const cfg=require('../release.json'), version=require('../shell/app.json').version
  const tag='v'+version
  check(cfg.repo===repo && cfg.tag===tag && require('../package.json').version===version,'Version or destination mismatch')
  const item=verify(json(file(manifest)),version)
  check(await valid(file(exe),item),'Bad installer')
  const patch='Cadovell-Delta-x64.exe'
  check(item.delta && newer(version,item.delta.from) && await valid(file(patch),item.delta),'Missing or invalid delta')
  run(process.execPath,['app/release-tools/verify-update.cjs',dir])
  const current=installed()
  console.log('Installed',current,'Signed',version)
  check(current===version || newer(version,current),'Refusing downgrade')
  check(git('remote','get-url','origin')==='https://github.com/'+repo+'.git','Wrong remote')
  const gh=git('config','--local','cadovell.gh')
  const env={...process.env,GH_PROMPT_DISABLED:'1',GH_HOST:'github.com'}
  if(!env.GH_TOKEN && !env.GITHUB_TOKEN){
    const auth=run('git',['credential','fill'],{input:'protocol=https\nhost=github.com\nusername=Tim1ent\n\n',env:{...env,GCM_INTERACTIVE:'never',GIT_TERMINAL_PROMPT:'0'}})
    env.GH_TOKEN=auth.match(/^password=(.+)$/m)?.[1]
    check(env.GH_TOKEN,'GitHub login required')
  }
  const github=(...args)=>run(gh,args,{env})
  const api=s=>JSON.parse(github('api','repos/'+repo+s))
  check(github('api','user','--jq','.login')==='Tim1ent' && api('').permissions.push,'No publisher access')
  const digest=name=>'sha256:'+require('node:crypto').createHash('sha256').update(fs.readFileSync(file(name))).digest('hex')
  const assets={[patch]:'sha256:'+item.delta.sha256,[exe]:'sha256:'+item.sha256,[manifest]:digest(manifest),'SHA256SUMS.txt':digest('SHA256SUMS.txt')}
  const list=api('/releases?per_page=100')
  let rel=list.find(r=>r.tag_name===tag)
  check(!list.some(r=>!r.draft && newer(r.tag_name.slice(1),version)),'Newer release exists')
  const matches=(r,name)=>r.assets.some(a=>a.name===name && a.state==='uploaded' && a.digest===assets[name])
  const complete=r=>r && Object.keys(assets).every(n=>matches(r,n))
  if(process.argv[3]==='--check'){
    check(complete(rel) && !rel.draft,'Release mismatch')
    return console.log('Verified published assets',tag)
  }
  check(fs.realpathSync(git('config','--local','cadovell.releaseDir'))===dir,'Not production output')
  if(!rel || rel.draft){
    check(newer(version,'0.1.0-beta.14'),'Historical release locked')
    check(!git('status','--porcelain'),'Commit reviewed changes before publishing')
    run(process.execPath,['app/release-tools/check.cjs'])
    const head=git('rev-parse','HEAD')
    const release=(...args)=>github('release',...args,'--repo',repo)
    if(rel) check(rel.target_commitish===head,'Stale draft')
    git('push','origin',head+':refs/heads/main')
    check(api('/commits/main').sha===head,'Remote mismatch')
    const changes=fs.readFileSync(path.join(root,'docs/CHANGELOG.md'),'utf8').split(/^## /m).find(section=>section.startsWith(tag+' '))
    const notes=changes ? ['--notes',changes.slice(changes.indexOf('\n')).trim()] : ['--generate-notes']
    if(!rel) release('create',tag,'--target',head,'--draft','--title','Cadovell '+tag+' · Windows x64',...notes,...(version.includes('-beta.')?['--prerelease']:[]))
    for(const name of Object.keys(assets)){
      if(!rel || !matches(rel,name)) release('upload',tag,file(name),'--clobber')
    }
    rel=api('/releases?per_page=100').find(r=>r.tag_name===tag)
    check(complete(rel) && rel.draft,'Draft verification failed')
    release('edit',tag,'--draft=false')
  }
  rel=api('/releases/tags/'+tag)
  check(complete(rel) && !rel.draft,'Published assets mismatch')
  if(current===version) return console.log('Already installed',version)
  check(await valid(file(exe),item),'Installer changed during upload')
  const usePatch=current===item.delta.from && await valid(file(patch),item.delta)
  execFileSync(file(usePatch?patch:exe),['/S','--updated','--force-run','/currentuser'],{windowsHide:true,stdio:'ignore'})
  check(installed()===version,'Local upgrade failed, exit Cadovell from the tray and retry')
  console.log('Published and installed',tag)
}
main().catch(err=>{console.error(err.message);process.exitCode=1})
