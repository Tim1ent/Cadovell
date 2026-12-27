const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const cfg=require('../release.json')
if(cfg.repo&&!/^[\w-]+\/[\w.-]+$/.test(cfg.repo))throw Error('Invalid repository name')
const asset='Cadovell-Full-x64.exe'
const installer=cfg.repo?'https://github.com/'+cfg.repo+'/releases/download/'+encodeURIComponent(cfg.tag)+'/'+asset:'downloads/'+asset
const helper='Cadovell-Download-'+cfg.tag.replace(/^v0\.1\.0-beta\./,'beta')+'-x64.exe'
const helperPath=path.resolve(process.env.CADOVELL_DOWNLOADER||'../beta14-auto/Cadovell-Download-x64.exe')
const canResume=!!cfg.repo&&fs.existsSync(helperPath)&&fs.readFileSync(helperPath).includes(Buffer.from(installer,'utf16le'))
function links(html){
  const text=html.replaceAll('__INSTALLER__',installer).replaceAll('Cadovell-Download-beta16-x64.exe',helper)
  if(cfg.tag!=='v0.1.0-beta.16'||!cfg.repo)return text.replace(/<span class="downloadOptions">.*?<\/span>/g,'<a class="open" href="'+installer+'">下载 Windows 完整版 ↓</a>').replace(' · Beta 16 · 可断点续传','')
  return canResume?text:text.replace(/<a href="[^"]+" download>续传下载器<\/a> · /g,'').replace(' · 可断点续传','')
}
const app=links(['start.jsx','surface.jsx','motion.jsx','timeline.jsx'].map(f=>fs.readFileSync(f,'utf8')).join('\n'))
if(!app.includes(installer)||app.includes('127.0.0.1:4174'))throw Error('Incorrect download target')
fs.mkdirSync('dist',{recursive:true})
require('esbuild').buildSync({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd()},bundle:true,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},outfile:'dist/show.js'})
for(const f of ['index.html','show.css'])fs.copyFileSync(f,'dist/'+f)
if(fs.existsSync('media'))fs.cpSync('media','dist/media',{recursive:true})
else{fs.mkdirSync('dist/media',{recursive:true});fs.copyFileSync('../shell/icon.png','dist/media/icon.png');fs.writeFileSync('dist/index.html',links(fs.readFileSync('download.html','utf8')))}
if(canResume)fs.copyFileSync(helperPath,'dist/'+helper)
const download='dist/downloads/'+asset
if(cfg.repo)fs.rmSync(download,{force:true})
else{
 const file=process.env.CADOVELL_INSTALLER || path.resolve('../beta14-auto',asset)
 if(fs.existsSync(file)){fs.mkdirSync('dist/downloads',{recursive:true});fs.copyFileSync(file,download)}
 else throw Error('Missing full installer. Set CADOVELL_INSTALLER or build Windows first.')
}
console.log('Windows download',installer)


