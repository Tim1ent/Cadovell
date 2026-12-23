const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const cfg=require('../release.json')
if(cfg.repo&&!/^[\w-]+\/[\w.-]+$/.test(cfg.repo))throw Error('Invalid repository name')
const asset='Cadovell-Full-x64.exe'
const installer=cfg.repo?'https://github.com/'+cfg.repo+'/releases/download/'+encodeURIComponent(cfg.tag)+'/'+asset:'downloads/'+asset
const app=['start.jsx','surface.jsx','motion.jsx','timeline.jsx'].map(f=>fs.readFileSync(f,'utf8')).join('\n').replaceAll('__INSTALLER__',installer)
if(!app.includes(installer)||app.includes('127.0.0.1:4174'))throw Error('Incorrect download target')
fs.mkdirSync('dist',{recursive:true})
require('esbuild').buildSync({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd()},bundle:true,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},outfile:'dist/show.js'})
for(const f of ['index.html','show.css'])fs.copyFileSync(f,'dist/'+f)
if(fs.existsSync('media'))fs.cpSync('media','dist/media',{recursive:true})
else{fs.mkdirSync('dist/media',{recursive:true});fs.copyFileSync('../shell/icon.png','dist/media/icon.png');fs.writeFileSync('dist/index.html',fs.readFileSync('download.html','utf8').replace('__INSTALLER__',installer))}
const download='dist/downloads/'+asset
if(cfg.repo)fs.rmSync(download,{force:true})
else{
 const file=process.env.CADOVELL_INSTALLER || path.resolve('../beta14-auto',asset)
 if(fs.existsSync(file)){fs.mkdirSync('dist/downloads',{recursive:true});fs.copyFileSync(file,download)}
 else throw Error('Missing full installer. Set CADOVELL_INSTALLER or build Windows first.')
}
console.log('Windows download',installer)


