const prefix='cadovell-mobile-'
const cacheName=prefix+'429fcbd7e1b9f5'
const core=["assets/AbstractID3Parser-CkU2uoY-.js","assets/AiffParser-BqI3GI1e.js","assets/AsfParser-DPyL9QxS.js","assets/CafParser-Bqbxtoqj.js","assets/DsdiffParser-DW6uB8Mn.js","assets/DsfParser-CrFlvUYg.js","assets/EmbeddedID3v2-CH54ymcQ.js","assets/FlacParser-D51m6xWX.js","assets/ID3v2Parser-CbyjjT0k.js","assets/LocalAlignment-DCZiNi7k.js","assets/MP4Parser-Dkuqd673.js","assets/MatroskaParser-JBu19Kw_.js","assets/MpegParser-zr2A5da6.js","assets/MusepackParser-Cv52fmNY.js","assets/OggParser-7A7ZGEiY.js","assets/PlaybackMix-DKE6Luqa.css","assets/PlaybackMix-r6H_CvH_.js","assets/PlayerSettings-C2nqW6MB.js","assets/PlayerSettings-DFN_Bw3k.css","assets/WavPackParser-B5t_u7Or.js","assets/WaveParser-Os8Y3Tn-.js","assets/alignment-client-CJrps67Y.js","assets/blue-hour.webp","assets/core-BsHRrFbh.js","assets/cover-colors-Ck069Q9C.js","assets/cover-match-D_fo96lI.js","assets/device-black-opaque.webp","assets/device-black.webp","assets/device-blue.webp","assets/device-green.webp","assets/device-pink.webp","assets/device-purple.webp","assets/device-silver.webp","assets/index-Ca2xDdcO.css","assets/index-D9DG2J5D.js","assets/lyric-language-BEMe2zB7.js","assets/wheels/black-center.png","assets/wheels/black-center.webp","assets/wheels/black-ring.png","assets/wheels/black-ring.webp","assets/wheels/blue-center.png","assets/wheels/blue-center.webp","assets/wheels/blue-ring.png","assets/wheels/blue-ring.webp","assets/wheels/green-center.png","assets/wheels/green-center.webp","assets/wheels/green-ring.png","assets/wheels/green-ring.webp","assets/wheels/pink-center.png","assets/wheels/pink-center.webp","assets/wheels/pink-ring.png","assets/wheels/pink-ring.webp","assets/wheels/purple-center.png","assets/wheels/purple-center.webp","assets/wheels/purple-ring.png","assets/wheels/purple-ring.webp","assets/wheels/silver-center.png","assets/wheels/silver-center.webp","assets/wheels/silver-ring.png","assets/wheels/silver-ring.webp","fonts/dm-sans-latin.woff2","fonts/noto-sans-sc-pocket.woff2","icon-180.png","icon-192.png","icon-512.png","index.html","manifest.webmanifest"]
const scope=self.registration.scope
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(core.map(file=>new Request(new URL(file,scope),{cache:'reload'})))
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.method!=='GET'||!r.url.startsWith(scope)||r.headers.has('Range'))return
 const url=new URL(r.url)
 if(r.mode==='navigate'&&(url.pathname===new URL(scope).pathname||url.pathname===new URL('index.html',scope).pathname)){
   event.respondWith(caches.open(cacheName).then(c=>c.match(new URL('index.html',scope))).then(hit=>hit||fetch(r)))
   return
 }
 event.respondWith((async()=>{
   const cache=await caches.open(cacheName)
   const hit=await cache.match(r)
   if(hit)return hit
   const res=await fetch(r)
   if(res.ok&&res.type==='basic'&&!url.search&&/\.(?:woff2|ttf|png|webp|js|css)$/.test(url.pathname)){
     try{await cache.put(r,res.clone())}catch{}
   }
   return res
 })())
})
