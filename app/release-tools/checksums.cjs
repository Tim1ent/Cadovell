const fs=require('fs'),path=require('path')
const {hash}=require('../shell/engines.cjs')
async function main(){
 const root=path.resolve(process.argv[2]||'beta14-auto')
 const names=['Cadovell-Full-x64.exe' ].filter(n=>fs.existsSync(path.join(root,n)))
 if(!names.length)throw Error('未找到安装包')
 const rows=await Promise.all(names.map(async n=>(await hash(path.join(root,n)))+'  '+n))
 fs.writeFileSync(path.join(root,'SHA256SUMS.txt'),rows.join('\n')+'\n')
 console.log(rows.join('\n'))
}
main().catch(e=>{console.error(e);process.exitCode=1})

