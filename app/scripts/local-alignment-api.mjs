import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync,statSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {resolveMusic} from '../worker/music.js';
import {AudioRequestError, readBytes, downloadPlatformAudio, MAX_AUDIO_BYTES} from './platform-audio.mjs';
import {nativeRuntime,engineDirectory} from './native-runtime.mjs';

const MAX_REFERENCE_BYTES = 1_500_000;
const AUDIO_TOO_LARGE = '音频需小于100MB。';
const REFERENCE_TOO_LARGE = '原歌词数据过长，请使用与当前单曲对应的歌词。';

function parseJson(raw, message) {
  try { return JSON.parse(raw); }
  catch { throw new AudioRequestError(400, message); }
}

function readReference(value) {
  const words = value?.words;
  if (!Array.isArray(words) || !words.length || words.length > 10000)
    throw new AudioRequestError(422, '原歌词为空或词数超出范围，请重新获取歌词。');

  let lastLineTime = -1;
  return words.map((word, index) => {
    if (!word || typeof word.text !== 'string' || !word.text.trim() || word.text.length > 1000)
      throw new AudioRequestError(422, '原歌词包含无效词条，请重新获取歌词。');
    const { text, time } = word;
    if (time != null && (!Number.isFinite(time) || time < 0 || time > 600))
      throw new AudioRequestError(422, '原歌词时间超出本机对齐范围，请检查是否对应这首歌。');
    const breakBefore = !!word.breakBefore;
    if (index === 0 || breakBefore) {
      if (time == null)
        throw new AudioRequestError(422, '原歌词缺少逐行时间，请重新获取带时间的歌词或导入 LRC。');
      if (time < lastLineTime)
        throw new AudioRequestError(422, '原歌词的行时间顺序无效，请重新获取歌词。');
      lastLineTime = time;
    }
    return { text, time: time ?? undefined, breakBefore };
  });
}

export function createLocalAlignmentApi({root,spawnWorker=spawn,idleMs=90000,resolveRemote=resolveMusic,fetcher=fetch,readRemoteAudio}={}) {

  const script=path.join(root,'scripts/tifa-service.py');
  const incoming=path.join(root,'.local/tifa-service/incoming');
  const jobs=new Map(),queue=[];
  let child,active,idle,closing=false,workerRevision,receiving=0;
  const available=()=>{const {python,ffmpeg,ffprobe}=nativeRuntime(root),engineDir=engineDirectory(root);return [python,ffmpeg,ffprobe,script,path.join(engineDir,'lyric2ttml-src/models/tifa/model.pt')].every(existsSync)};
  const json=(res,status,value)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(value));};
  async function clean(job){
    if(!job?.folder)return;
    const target=path.resolve(job.folder),base=path.resolve(incoming);
    if(path.dirname(target)!==base || !/^[0-9a-f-]{36}$/.test(path.basename(target)))return;
    await Promise.allSettled(['audio.bin','request.json'].map(f=>fs.unlink(path.join(target,f))));
    await fs.rmdir(target).catch(()=>{});
  }
  function stop(){clearTimeout(idle);const old=child;child=null;old?.kill();}
  function advance(){
    if(closing||active)return;
    const next=queue.shift();
    if(!next){clearTimeout(idle);idle=setTimeout(stop,idleMs);idle.unref?.();return;}
    if(next.stage==='cancelled'){advance();return;}
    clearTimeout(idle);
    const revision=[script,path.join(root,'scripts/tifa_windowing.py')].map(file=>existsSync(file)?statSync(file).mtimeMs:0).join(':');
    if(child&&revision!==workerRevision)stop();
    if(!child){
      const {python}=nativeRuntime(root),engineDir=engineDirectory(root);
    const proc=spawnWorker(python,['-u','-X','utf8',script],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,CADOVELL_ENGINE_DIR:engineDir,CADOVELL_DML_DIR:process.resourcesPath?path.join(process.resourcesPath,'directml'):'',PYTHONUTF8:'1',HF_HUB_OFFLINE:'1'}});
      child=proc;
      workerRevision=revision;
      const lines=createInterface({input:proc.stdout});
      // Python redirects model diagnostics to private disk, never the browser.
      proc.stderr.on('data',()=>{});
      lines.on('line',line=>{
        let event;try{event=JSON.parse(line);}catch{return;}
        if(child!==proc || !active || event.id!==active.id)return;
        const job=active;
        if(Number.isFinite(event.progress) && event.progress>(job.progress||0))job.timer?.refresh();
        Object.assign(job,event);
        if(['ready','error'].includes(event.stage)){clearTimeout(job.timer);active=null;clean(job);advance();}
      });
      const died=()=>{
        if(child!==proc)return;child=null;
        if(active){clearTimeout(active.timer);active.stage='error';active.error='本机逐词服务已中断，原歌词已保留。';clean(active);active=null;}
        advance();
      };
      proc.on('error',died);proc.on('exit',died);
      proc.stdin.on('error',died);
    }
    active=next;next.stage='preparing';
    next.timer=setTimeout(()=>{if(active===next){next.stage='error';next.error='本机对齐用时过长，原歌词已保留。';active=null;stop();clean(next);advance();}},600000);next.timer.unref?.();
    child.stdin.write(JSON.stringify({id:next.id,folder:next.folder})+'\n');
  }
  const trusted=req=>{
    const ip=req.socket?.remoteAddress;
    if(ip&&!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(ip))return false;
    try{
      const host=new URL(`http://${req.headers.host}`).hostname;
      if(!['127.0.0.1','localhost','[::1]'].includes(host))return false;
      return !req.headers.origin || new URL(req.headers.origin).host===req.headers.host;
    }catch{return false;}
  };
  async function middleware(req,res,next){
    const url=new URL(req.url,'http://localhost');
    if(!url.pathname.startsWith('/api/local-alignment/'))return next();
    if(!trusted(req))return json(res,403,{error:'本机音频服务仅接受此电脑上的同源请求。'});
    if(url.pathname==='/api/local-alignment/status'&&req.method==='GET')return json(res,200,{available:available(),engine:'tifa-native-v1',experimental:true});
    const match=url.pathname.match(/^\/api\/local-alignment\/jobs\/([0-9a-f-]{36})$/);
    if(match){
      const job=jobs.get(match[1]);if(!job)return json(res,404,{error:'本机任务不存在或已过期。'});
      if(req.method==='GET')return json(res,200,{id:job.id,stage:job.stage,progress:job.progress,error:job.error,...(job.result?{result:job.result}:{})});
      if(req.method==='DELETE'){
        if(!['ready','error','cancelled'].includes(job.stage)){
          job.stage='cancelled';
          if(active===job){clearTimeout(job.timer);active=null;stop();advance();}
          clean(job);
        }
        return json(res,200,{cancelled:true});
      }
      return json(res,405,{error:'请求方法不支持。'});
    }
    if(url.pathname!=='/api/local-alignment/jobs'||req.method!=='POST')return json(res,404,{error:'本机对齐接口不存在。'});
    if(!available())return json(res,503,{error:'此电脑未安装本机 TIFA 环境。'});
    if(receiving+[...jobs.values()].filter(j=>!['ready','error','cancelled'].includes(j.stage)).length>=8)return json(res,429,{error:'本机队列已满，请稍候。',retryable:true});
    receiving++;
    let folder;
    try{
      const contentType = req.headers['content-type'] || '';
      const isRemote = contentType.startsWith('application/json');
      const limit = isRemote ? MAX_REFERENCE_BYTES : MAX_AUDIO_BYTES + MAX_REFERENCE_BYTES + 65_536;
      const sizeError = isRemote ? REFERENCE_TOO_LARGE : AUDIO_TOO_LARGE;
      if (Number(req.headers['content-length']) > limit) return json(res, 413, { error: sizeError });
      const body = await readBytes(req.iterator({ destroyOnReturn: false }), limit, sizeError);
      let words, audio, useCache;
      if (isRemote) {
        const value = parseJson(body, '本机对齐请求格式无效，请重新导入。');
        const { provider, remoteId } = value?.remote || {};
        const idPattern = provider === 'netease' ? /^\d{1,16}$/ : /^[a-zA-Z0-9]{10,20}$/;
        if (!['netease', 'qq'].includes(provider) || typeof remoteId !== 'string' || !idPattern.test(remoteId))
          throw new AudioRequestError(400, '平台歌曲编号无效，请重新导入。');
        words = readReference(value);
        useCache = value.useCache !== false;
        const controller = new AbortController();
        res.once('close', () => { if (!res.writableEnded) controller.abort(); });
        if (res.destroyed) return;
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240000)]);
        audio = readRemoteAudio
          ? await readRemoteAudio({provider, remoteId}, signal)
          : await downloadPlatformAudio({ provider, remoteId }, resolveRemote, fetcher, signal);
      } else {
        let form;
        try {
          form = await new Request('http://localhost/upload', { method: 'POST', headers: { 'content-type': contentType }, body }).formData();
        } catch {
          throw new AudioRequestError(400, '本地音频上传格式无效，请重新选择音频。');
        }
        const file = form.get('audio');
        const raw = form.get('reference');
        if (!file || typeof file.arrayBuffer !== 'function' || !file.size)
          throw new AudioRequestError(422, '未读到本地音频，请重新选择可播放的音频文件。');
        if (file.size > MAX_AUDIO_BYTES) throw new AudioRequestError(413, AUDIO_TOO_LARGE);
        if (typeof raw !== 'string') throw new AudioRequestError(422, '未读到原歌词，请重新获取歌词。');
        if (Buffer.byteLength(raw) > MAX_REFERENCE_BYTES) throw new AudioRequestError(413, REFERENCE_TOO_LARGE);
        const value = parseJson(raw, '原歌词数据格式无效，请重新获取歌词。');
        words = readReference(value);
        useCache = value.useCache !== false;
        audio = new Uint8Array(await file.arrayBuffer());
      }
      const id=randomUUID();folder=path.join(incoming,id);await fs.mkdir(folder,{recursive:true});
      await fs.writeFile(path.join(folder,'audio.bin'),audio);
      await fs.writeFile(path.join(folder,'request.json'),JSON.stringify({words,useCache}));
      if(res.destroyed||closing){await clean({folder});return;}
      const job={id,folder,stage:'waiting',created:Date.now()};jobs.set(id,job);queue.push(job);
      for(const [key,old] of jobs)if(Date.now()-old.created>1800000&&old!==active&&['ready','error','cancelled'].includes(old.stage))jobs.delete(key);
      json(res,202,{id,stage:job.stage});advance();
    } catch (error) {
      if (folder) await clean({ folder });
      if (res.headersSent || res.destroyed) return;
      if (error instanceof AudioRequestError)
        return json(res, error.status, { error: error.message, retryable: error.status >= 500 });
      json(res, 500, { error: '本机无法准备对齐文件，请检查磁盘空间和目录写入权限。' });
    } finally {
      receiving--;
    }
  }
  middleware.close=()=>{closing=true;stop();for(const job of jobs.values()){clearTimeout(job.timer);clean(job);}};
  return middleware;
}
