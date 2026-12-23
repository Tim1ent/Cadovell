import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync,createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {resolveMusic} from '../worker/music.js';
import {AudioRequestError, downloadPlatformAudio} from './platform-audio.mjs';
import {nativeRuntime,engineDirectory} from './native-runtime.mjs';

const MAX_BYTES=100_000_000;
export function createVocalSeparationApi({root,spawnWorker=spawn,resolveRemote=resolveMusic,fetcher=fetch,readRemoteAudio}={}){

  const script=path.join(root,'scripts/uvr5-service.py');
  const incoming=path.join(root,'.local/uvr5-service/incoming');
  const cache=path.join(root,'.local/uvr5-service/cache');
  const jobs=new Map(),queue=[];
  let active,closed=false,receiving=0;
  const requirements=()=>{const {python,ffmpeg,ffprobe}=nativeRuntime(root),engineDir=engineDirectory(root);return [python,ffmpeg,ffprobe,script,path.join(engineDir,'uvr5-models/UVR_MDXNET_Main.onnx'),path.join(engineDir,'uvr5-runtime/ultimatevocalremovergui-master/separate.py')]};
  const available=()=>requirements().every(existsSync);
  const json=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));};
  const trusted=req=>{
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress))return false;
    try{return ['127.0.0.1','localhost','[::1]'].includes(new URL(`http://${req.headers.host}`).hostname)&&(!req.headers.origin||new URL(req.headers.origin).host===req.headers.host);}catch{return false;}
  };
  const terminal=j=>['ready','error','cancelled'].includes(j.stage);
  async function clean(job){
    const target=path.resolve(job.folder);
    if(path.dirname(target)!==path.resolve(incoming)||!/^[0-9a-f-]{36}$/.test(path.basename(target)))return;
    await fs.rm(target,{recursive:true,force:true}).catch(()=>{});
  }
  function finish(job){
    if(active!==job)return;
    clearTimeout(job.timer);active=null;clean(job);advance();
  }
  function cancel(job){
    if(terminal(job))return;
    job.stage='cancelled';
    if(active===job){job.child?.kill(); /* Keep the slot until process exit. */}
    else clean(job);
  }
  let idleWorker, idleTimer;
  function releaseWorker(){
    clearTimeout(idleTimer);
    idleWorker?.stdin.end();
    idleWorker=null;
  }
  function advance(){
    if(closed||active)return;
    const job=queue.shift();if(!job)return;
    if(terminal(job)){advance();return;}
    active=job;job.stage='preparing';
    clearTimeout(idleTimer);
    const reuse=idleWorker?.stdin.writable && idleWorker.exitCode===null && !idleWorker.killed;
    const {python}=nativeRuntime(root),engineDir=engineDirectory(root);
    const child=reuse?idleWorker:spawnWorker(python,['-u','-X','utf8',script,job.folder],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,CADOVELL_ENGINE_DIR:engineDir,CADOVELL_DML_DIR:process.resourcesPath?path.join(process.resourcesPath,'directml'):'',PYTHONUTF8:'1',CADOVELL_UVR_KEEP:'1'}});
    idleWorker=null;
    job.child=child;
    job.timer=setTimeout(()=>{if(active===job&&!terminal(job)){job.stage='error';job.error='分离超时，请尝试较短的音频。';child.kill();}},900000);job.timer.unref?.();
    if(reuse){
      child.stdin.write(job.folder+'\n');
      return;
    }
    child.stdin?.on('error',()=>child.kill());
    let startupFailure=false;
    child.stderr.on('data',chunk=>{if(/WinError 649|init_fs_encoding|Fatal Python error|ModuleNotFoundError/i.test(String(chunk)))startupFailure=true;});
    createInterface({input:child.stdout}).on('line',line=>{
      const job=active;
      if(job?.child!==child||terminal(job))return;
      let data;try{data=JSON.parse(line);}catch{return;}
      if(data.stage==='ready'&&/^[a-f0-9]{64}$/.test(data.key)&&data.result){job.key=data.key;job.result=data.result;job.stage='ready';job.progress=100;
        if(child.stdin?.writable && !closed){
          idleWorker=child;
          idleTimer=setTimeout(releaseWorker,120000);
          idleTimer.unref?.();
        }
        finish(job);
      }
      else if(['preparing','loading','separating','exporting','error'].includes(data.stage)){
        job.stage=data.stage;job.progress=data.progress;job.error=data.error;
      }
    });
    const died=()=>{
      if(idleWorker===child){clearTimeout(idleTimer);idleWorker=null;}
      const job=active;
      if(job?.child!==child)return;
      if(!terminal(job)){job.stage='error';job.error=startupFailure?'音频组件启动失败，请在设置 → 操作中重新安装本机音频组件。':'本机 UVR5 服务已中断，请重试。';}finish(job);};
    child.once('error',died);child.once('exit',died);
  }
  async function media(req,res,job,stem,url){
    if(job.stage!=='ready'||!job.key)return json(res,409,{error:'分离尚未完成。'});
    const file=path.join(cache,job.key,`${stem}.wav`);
    let stat;try{stat=await fs.stat(file);}catch{return json(res,410,{error:'分离文件已过期，请重新分离。'});}
    let start=0,end=stat.size-1,status=200;
    if(req.headers.range){
      const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if(!m||(!m[1]&&!m[2])){res.writeHead(416,{'content-range':`bytes */${stat.size}`});return res.end();}
      if(!m[1])start=Math.max(0,stat.size-Number(m[2]));
      else {start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=stat.size){res.writeHead(416,{'content-range':`bytes */${stat.size}`});return res.end();}
      status=206;
    }
    res.writeHead(status,{'content-type':'audio/wav','accept-ranges':'bytes','content-length':end-start+1,'cache-control':'private, no-store','x-content-type-options':'nosniff',...(status===206?{'content-range':`bytes ${start}-${end}/${stat.size}`} :{}),...(url.searchParams.has('download')?{'content-disposition':`attachment; filename="${stem}.wav"`}:{})});
    if(req.method==='HEAD')return res.end();
    const stream=createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
  }
  async function middleware(req,res,next){
    const url=new URL(req.url,'http://localhost');
    if(!url.pathname.startsWith('/api/vocal-separation/'))return next();
    if(!trusted(req))return json(res,403,{error:'人声分离仅接受这台电脑上的同源请求。'});
    if(url.pathname==='/api/vocal-separation/status'&&req.method==='GET')return json(res,200,{available:available(),...(!available()?{missing:requirements().filter(f=>!existsSync(f)).map(f=>path.basename(f))}:{}),engine:'uvr5-mdx-main-v1',model:'UVR-MDX-NET Main'});
    const match=/^\/api\/vocal-separation\/jobs\/([a-f0-9-]{36})(?:\/(vocals|instrumental))?$/.exec(url.pathname);
    if(match){
      const job=jobs.get(match[1]);if(!job)return json(res,404,{error:'任务已过期，请重新分离。'});
      if(match[2]&&['GET','HEAD'].includes(req.method))return media(req,res,job,match[2],url);
      if(match[2])return json(res,405,{error:'请求方法不支持。'});
      if(req.method==='GET')return json(res,200,{id:job.id,stage:job.stage,progress:job.progress,error:job.error,...(job.result?{result:{...job.result,vocals:`/api/vocal-separation/jobs/${job.id}/vocals`,instrumental:`/api/vocal-separation/jobs/${job.id}/instrumental`}}:{})});
      if(req.method==='DELETE'){cancel(job);return json(res,200,{cancelled:true});}
      return json(res,405,{error:'请求方法不支持。'});
    }
    if(url.pathname!=='/api/vocal-separation/jobs'||req.method!=='POST')return json(res,404,{error:'分离接口不存在。'});
    if(!available())return json(res,503,{error:'当前电脑尚未安装 UVR5 本机模型。'});
    if(receiving+[...jobs.values()].filter(j=>!terminal(j)).length>=2)return json(res,429,{error:'已有分离任务，请等待完成。',retryable:true});
    receiving++;
    let job;
    try{
      let size=0;const chunks=[];
      if(Number(req.headers['content-length'])>MAX_BYTES+100000)return json(res,413,{error:'音频需小于100MB。'});
      for await(const chunk of req){size+=chunk.length;if(size>MAX_BYTES+100000)return json(res,413,{error:'音频需小于100MB。'});chunks.push(chunk);}
      let audio,useCache=true;
      if(req.headers['content-type']?.startsWith('application/json')){
        if(size>4096)throw Error('invalid');
        const value=JSON.parse(Buffer.concat(chunks));
        useCache=value.useCache!==false;
        if(!['netease','qq'].includes(value.remote?.provider)||!/^\w{1,20}$/.test(value.remote?.remoteId||''))throw Error('invalid');
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort();});
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(240000)]);
        const bytes=readRemoteAudio?await readRemoteAudio(value.remote,signal):await downloadPlatformAudio(value.remote,resolveRemote,fetcher,signal);
        audio=new Blob([bytes]);
      }else{
        const request=new Request('http://localhost/upload',{method:'POST',headers:{'content-type':req.headers['content-type']||''},body:Buffer.concat(chunks)});
        const form=await request.formData();audio=form.get('audio');useCache=form.get('useCache')!=='false';
      }
      if(!audio||typeof audio.arrayBuffer!=='function'||audio.size<1||audio.size>MAX_BYTES)throw Error('invalid');
      const id=randomUUID();job={id,folder:path.join(incoming,id),stage:'waiting',created:Date.now()};
      await fs.mkdir(job.folder,{recursive:true});await fs.writeFile(path.join(job.folder,'audio.bin'),new Uint8Array(await audio.arrayBuffer()));
      await fs.writeFile(path.join(job.folder,'request.json'),JSON.stringify({useCache}));
      if(res.destroyed||closed){await clean(job);return;}
      for(const [key,old] of jobs)if(terminal(old)&&Date.now()-old.created>86400000)jobs.delete(key);
      jobs.set(id,job);queue.push(job);json(res,202,{id,stage:job.stage});advance();
    }catch(error){
      if(job)await clean(job);
      if(!res.headersSent&&!res.destroyed)json(res,error instanceof AudioRequestError?error.status:400,{error:error instanceof AudioRequestError?error.message:'无法读取音频，请确认文件可播放后重试。',retryable:error.retryable===true});
    }
    finally{receiving--;}
  }
  middleware.close=()=>{closed=true;releaseWorker();for(const job of jobs.values()){if(job.child&&active===job){job.stage='cancelled';job.child.kill();}else if(!terminal(job)){job.stage='cancelled';clean(job);}}};
  return middleware;
}
