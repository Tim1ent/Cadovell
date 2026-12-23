const fs=require('fs'),path=require('path')
process.chdir(path.resolve(__dirname,'..'))
const entries=new Map()
for(const lock of ['package-lock.json','shell/runtime-lock.json','shell/package-lock.json']){
 const base=lock.includes('runtime')?'stage/app':path.dirname(lock)
 for(const [folder,item] of Object.entries(JSON.parse(fs.readFileSync(lock)).packages)){
 if(!folder||item.dev||!fs.existsSync(path.join(base,folder,'package.json')))continue
 const dir=path.join(base,folder)
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json')))
 const id=pkg.name+'@'+pkg.version
 const texts=fs.readdirSync(dir,{withFileTypes:true}).filter(entry=>entry.isFile()&&/^(licen[cs]e|notice|copying)([._-].*)?$/i.test(entry.name)).map(f=>fs.readFileSync(path.join(dir,f.name),'utf8'))
 entries.set(id,[id+'  '+(pkg.license||'See upstream'),...texts].join('\n'))
 }
}
fs.mkdirSync('public/licenses',{recursive:true})
fs.writeFileSync('public/licenses/dependencies.txt',[...entries.values()].sort().join('\n\n------------------------\n\n'))
console.log(entries.size,'packages listed')

