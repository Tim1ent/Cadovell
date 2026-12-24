import {build} from 'vite'
import react from '@vitejs/plugin-react'
import sharp from 'sharp'
import {readFile,writeFile,readdir,unlink} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const base=process.env.VITE_MOBILE_ACCOUNTS?'/':'/Cadovell/mobile/'
const out='dist/mobile'
await build({
  configFile:false,mode:'mobile',base,resolve:{dedupe:['react','react-dom'],alias:{'@':path.resolve('src')}},
  plugins:[react(),{
    name:'mobile-static-paths',enforce:'pre',
    transform(code,id){
      if(id.includes('/src/')&&/\.jsx?$/.test(id))
        return code.replace(/(["'`])\/(assets|audio|cover-fonts|fonts|lyrics)\//g,'$1'+base+'$2/')
    },
    transformIndexHtml(html){
      return html.replace('桌面音乐播放器','手机音乐播放器').replace('</head>',`
    <link rel="icon" href="./icon-192.png">
    <link rel="manifest" href="./manifest.webmanifest">
    <link rel="apple-touch-icon" href="./icon-180.png">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="Cadovell">
    <meta name="mobile-web-app-capable" content="yes">
  </head>`)
    }
  }],
  worker:{format:'es'},build:{outDir:out,emptyOutDir:true}
})
for(const size of [180,192,512]){
 await sharp('shell/icon.png').resize(size,size,{fit:'contain',background:'#eeefec'}).flatten({background:'#eeefec'}).png().toFile(out+'/icon-'+size+'.png')
}
await writeFile(out+'/manifest.webmanifest',JSON.stringify({
 name:'Cadovell',short_name:'Cadovell',lang:'zh-CN',id:'./',scope:'./',start_url:'./',
 display:'standalone',orientation:'any',background_color:'#eeefec',theme_color:'#eeefec',
 icons:[192,512].map(n=>({src:'./icon-'+n+'.png',sizes:n+'x'+n,type:'image/png'}))
},null,2))
const files=(await readdir(out,{recursive:true,withFileTypes:true})).filter(f=>f.isFile()).map(f=>path.relative(out,path.join(f.parentPath,f.name)).replaceAll('\\','/')).sort()
// Desktop demos and the native alignment fallback are not used by the local mobile library.
for(const file of files.filter(f=>/^(audio\/ambient-\d+\.wav|assets\/(?:alignment\.worker-|ort-wasm-simd-threaded\.jsep-))/.test(f))) await unlink(path.join(out,file))
const core=files.filter(f=>/^(index\.html|manifest.webmanifest|icon-.*png|assets\/[^/]+\.(js|css)|assets\/device-.*webp|assets\/blue-hour.webp|assets\/wheels\/.*(?:png|webp)|fonts\/[^/]+woff2)$/.test(f)&&!f.includes('alignment.worker'))
let sw=await readFile('mobile/sw.js','utf8')
const hash=createHash('sha256').update(sw)
for(const file of core)hash.update(file).update(await readFile(out+'/'+file))
await writeFile(out+'/sw.js',sw.replace('__VERSION__',hash.digest('hex').slice(0,14)).replace('__CORE__',JSON.stringify(core)))
console.log('Offline shell',core.length,'files')
