const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const updater=require('../shell/updater.cjs')
async function main(){
  const root=path.resolve(process.argv[2]||'beta14-auto')
  const name='Cadovell-Full-x64.exe'
  const version=require('../shell/app.json').version
  assert.equal(require('../release.json').tag,'v'+version)
  const item=updater.verify(JSON.parse(fs.readFileSync(path.join(root,'cadovell-update.json'),'utf8')),version)
  assert(await updater.valid(path.join(root,name),item),'Installer failed signed metadata check')
  assert.equal(fs.readFileSync(path.join(root,'SHA256SUMS.txt'),'utf8').trim(),item.sha256+'  '+name)
  console.log('PASS signed update, version and checksums',item.version,item.size)
}
main().catch(e=>{console.error(e);process.exitCode=1})
