const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const base=path.join(__dirname,'dist')
const types={'.html':'text/html;charset=utf-8','.css':'text/css','.js':'text/javascript','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.ttf':'font/ttf','.mp4':'video/mp4','.exe':'application/octet-stream'}
const port=Number(process.argv[2]||4186)
http.createServer((req,res)=>{
 const fail=status=>{res.writeHead(status);res.end()}
 if(!['GET','HEAD'].includes(req.method)||!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host))return fail(403)
 const p=req.url.split('?')[0]
 if(!/^\/(?:index\.html|show\.(?:js|css)|media\/[\w-]+\.(?:jpg|png|webp|woff2|ttf|mp4)|downloads\/Cadovell-Full-x64\.exe)?$/.test(p))return fail(404)
 const f=path.join(base,p==='/'?'index.html':p),ext=path.extname(f)
 if(!fs.existsSync(f))return fail(404)
 const size=fs.statSync(f).size
 const match=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
 const start=match?Number(match[1]):0,end=match?.[2]?Math.min(Number(match[2]),size-1):size-1
 if(start>=size||end<start)return fail(416)
 res.writeHead(match?206:200,{'Content-Type':types[ext],'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-cache',...(match?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{}),...(ext==='.exe'?{'Content-Disposition':'attachment; filename="Cadovell-Full-x64.exe"'}:{})})
 if(req.method==='HEAD')return res.end()
 const stream=fs.createReadStream(f,{start,end})
 res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy()).pipe(res)
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))

