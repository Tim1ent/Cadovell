"""Local-only stdio worker for the preview. No listening port or external uploads."""
from __future__ import annotations
import contextlib
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import traceback
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parent))
from tifa_windowing import bounded_repair_groups, inference_batches, initial_alignment_groups, lyric_window, trim_silent_edges

ROOT=Path(__file__).resolve().parents[1]
HOME_DIR=ROOT/'.local/tifa-service'
WORK=HOME_DIR/'work';CACHE=HOME_DIR/'cache'
for p in (WORK,CACHE):p.mkdir(parents=True,exist_ok=True)
WIRE=sys.stdout
LOG=(HOME_DIR/'service.log').open('a',encoding='utf-8',buffering=1)
sys.stdout=LOG;sys.stderr=LOG
SPEC=importlib.util.spec_from_file_location('tifa_optimization',ROOT/'scripts/optimize-tifa.py')
O=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(O)
V=O.V
os.environ['HF_HUB_OFFLINE']='1'
sys.path.insert(0,str(V.REPO/'models/tifa/runtime'))
ENGINE='tifa-native-v1'
WINDOWING='adaptive-long-v5'
backend=vocabulary=pipeline=None

def emit(job,**data):
    WIRE.write(json.dumps({'id':job,**data},ensure_ascii=False)+'\n');WIRE.flush()

def load_models(job):
    global backend,vocabulary,pipeline
    if backend is not None:return
    emit(job,stage='analysis',progress=34)
    import torch
    torch.set_num_threads(4);torch.manual_seed(0)
    from inference.api import load_inference_model,load_g2p_config
    from lib.config.schema import ConfigurationScope
    from lib.g2p import build_pipeline_from_config
    import timing_align
    cfg=timing_align._prepare_g2p(HOME_DIR,V.REPO/'models/tifa')
    pipeline=build_pipeline_from_config(load_g2p_config(cfg))
    backend,vocabulary,_=load_inference_model(V.REPO/'models/tifa/model.pt',scope=ConfigurationScope.FA)
def isolate_voice(job,audio,wav,vocals):
    import numpy as np
    import soundfile as sf
    key=hashlib.sha256(audio.read_bytes()+b'uvr5-mdx-main-v1').hexdigest()
    cached=ROOT/'.local/uvr5-service/cache'/key/'vocals.wav'
    if cached.is_file():
        try:
            meta=sf.info(cached)
            if meta.samplerate==44100 and abs(meta.frames-sf.info(wav).frames)<=1:
                shutil.copyfile(cached,vocals)
                return 'cached-uvr'
        except Exception:
            traceback.print_exc(file=LOG)
    if os.environ.get('CADOVELL_DML_DIR'):
        try:
            spec=importlib.util.spec_from_file_location('uvr_engine',ROOT/'scripts/uvr5-engine.py')
            engine=importlib.util.module_from_spec(spec)
            spec.loader.exec_module(engine)
            gpu=engine.load_engine(lambda p:emit(job,stage='analysis',progress=12+round(p*.22)))
            if gpu.accelerator!='cpu':
                samples,rate=sf.read(wav,dtype='float32',always_2d=True)
                voice=gpu.demix(samples.T).T
                if voice.shape!=samples.shape or not np.isfinite(voice).all() or not np.any(voice):
                    raise ValueError('invalid stem')
                sf.write(vocals,voice/max(1.,float(np.max(np.abs(voice)))),rate,subtype='PCM_16')
                return gpu.accelerator
        except Exception:
            traceback.print_exc(file=LOG)
    # On CPU avoid re-running a slow separator on the whole song.
    # TIFA can align the original mix when isolated vocals aren't available.
    return 'mix'

def reference_lines(words):
    lines=[];groups=[]
    for word in words:
        if not lines or word.get('breakBefore'):
            if not isinstance(word.get('time'),(int,float)):raise ValueError('本机 TIFA 需要平台逐行时间，当前原歌词没有可用时间锚点。')
            lines.append(SimpleNamespace(text='',line_start=float(word['time'])));groups.append([])
        groups[-1].append(word)
        lines[-1].text+=' '+word['text'] if lines[-1].text else word['text']
    if any(b.line_start<a.line_start for a,b in zip(lines,lines[1:])):raise ValueError('原歌词的行时间顺序无效。')
    return lines,groups

def infer(job,lines,groups,audio,duration,work,pass_id,source_audio=None,context=.2):
    import torch
    import timing_align
    import soundfile as sf
    from inference.data import AudioTextDataset
    from inference.api import run_inference
    from inference.callbacks import SaveTextGridCallback
    clips=work/f'pass-{pass_id}/clips';out=work/f'pass-{pass_id}/out'
    clips.mkdir(parents=True);out.mkdir()
    metadata=[]
    unresolved=[]
    anchors=[line.line_start for line in lines]
    for k,indices in enumerate(groups):
        bounds=lyric_window(anchors,indices,duration,context)
        if bounds is None:
            mapped,_=O.native_units(lines,indices,[],0)
            unresolved.extend(mapped)
            continue
        start,end=bounds
        # Demucs can leave very quiet residuals in digitally silent tails.
        # The original recording's genuine silence is stronger evidence.
        start,end=trim_silent_edges(source_audio or audio,start,end)
        start,end=trim_silent_edges(audio,start,end)
        stem=f'group_{k:04d}'
        text=' '.join(lines[i].text for i in indices)
        if not V.norm(text):
            continue
        with sf.SoundFile(audio) as stream:
            first=max(0,round(start*stream.samplerate))
            last=min(len(stream),round(end*stream.samplerate))
            if last-first<800:
                mapped,_=O.native_units(lines,indices,[],0)
                unresolved.extend(mapped)
                continue
            stream.seek(first)
            sf.write(clips/(stem+'.wav'),stream.read(last-first,dtype='int16'),stream.samplerate,subtype='PCM_16')
        (clips/(stem+'.pfml')).write_text(O.scoped_pfml(text,language(text),pipeline),encoding='utf-8')
        metadata.append((stem,indices,start,end-start))
    batches=inference_batches(metadata)
    for batch_index,batch in enumerate(batches):
        lower,upper=[(35,62),(63,70),(71,79),(80,87),(88,99)][pass_id]
        emit(job,stage='analysis',progress=lower+round((upper-lower)*batch_index/len(batches)))
        dataset=AudioTextDataset(filemap={stem:clips/(stem+'.wav') for stem,_,_,_ in batch},g2p_config=pipeline.config if hasattr(pipeline,'config') else __import__('inference.api',fromlist=['load_g2p_config']).load_g2p_config(HOME_DIR/'g2p.yaml'),g2p_root=V.REPO/'models/tifa',vocabulary=vocabulary,audio_sample_rate=backend.sample_rate,oov_handling='discard')
        dataset._g2p_pipeline=pipeline
        callbacks=[SaveTextGridCallback(out,timestep=backend.timestep)]
        long=any(item[3]>40 for item in batch)
        precision='bf16-mixed' if long and torch.cuda.is_available() and torch.cuda.is_bf16_supported() else '32-true'
        try:
            run_inference(backend,dataset,callbacks,batch_size=len(batch),num_workers=0,precision=precision)
        except (torch.OutOfMemoryError,MemoryError):
            # Keep successfully located groups. Missing groups remain explicitly
            # unresolved rather than inventing time or failing the entire song.
            if torch.cuda.is_available():torch.cuda.empty_cache()
    units=[]
    for stem,indices,offset,_ in metadata:
        file=out/(stem+'.TextGrid')
        intervals=timing_align._parse_textgrid(file).get('texts',[]) if file.is_file() else []
        mapped,_=O.native_units(lines,indices,intervals,offset);units.extend(mapped)
    return sorted([*units,*unresolved],key=lambda unit:unit['line'])


def accept_repairs(units, repaired, groups):
    """Retain improvements per window without trading them for onset reversals."""
    by_line = {}
    for unit in repaired:
        by_line.setdefault(unit['line'], []).append(unit)
    for group in groups:
        if any(index not in by_line for index in group):
            continue
        replaced = set(group)
        unchanged = [unit for unit in units if unit['line'] not in replaced]
        original = [unit for unit in units if unit['line'] in replaced]
        retry = [unit for index in group for unit in by_line[index]]
        if [(u['line'],u['core']) for u in original] == [(u['line'],u['core']) for u in retry]:
            filled = [old if old['start'] is not None else new for old,new in zip(original,retry)]
            candidate = sorted([*unchanged,*filled],key=lambda unit:unit['line'])
            if O.improves(O.defect_counts(units), O.defect_counts(candidate)):
                units=candidate
                continue
        candidate = unchanged
        candidate.extend(unit for index in group for unit in by_line[index])
        candidate.sort(key=lambda unit: unit['line'])
        if O.improves(O.defect_counts(units), O.defect_counts(candidate)):
            units=candidate
    return units

def language(text):
    if re.search(r'[\u3040-\u30ff]',text):return 'ja'
    if re.search(r'[\u3400-\u9fff]',text):return 'zh'
    return 'en'

def original_words(words,units):
    target=''.join(V.norm(w['text']) for w in words)
    observed=''.join(V.norm(u['core']) for u in units)
    if target!=observed:
        # A transcription mismatch must not discard other, independently timed lines.
        _,rows=reference_lines(words)
        by_line={}
        for u in units:by_line.setdefault(u['line'],[]).append(u)
        units=[]
        for i,row in enumerate(rows):
            part=by_line.get(i,[])
            if ''.join(V.norm(w['text']) for w in row)==''.join(V.norm(u['core']) for u in part):
                units.extend(part)
            else:
                units.extend({'core':w['text'],'start':None,'end':None} for w in row)
    owners=[i for i,u in enumerate(units) for _ in V.norm(u['core'])]
    cursor=0;result=[]
    for w in words:
        n=len(V.norm(w['text']));ids=set(owners[cursor:cursor+n]);cursor+=n
        spans=[units[i] for i in ids]
        valid=bool(spans) and all(u['start'] is not None for u in spans)
        result.append({'text':w['text'],'breakBefore':bool(w.get('breakBefore')),'time':min(u['start'] for u in spans) if valid else None,'end':max(u['end'] for u in spans) if valid else None})
    # Uncertain order is exposed, never "fixed" by sorting or moving timestamps.
    while True:
        bad=set();known=[(i,w) for i,w in enumerate(result) if w['time'] is not None]
        for (a,x),(b,y) in zip(known,known[1:]):
            if y['time']<x['time']-1e-6:bad.update((a,b))
        if not bad:break
        for i in bad:result[i]['time']=result[i]['end']=None
    return result

def process(job,folder):
    started=time.perf_counter();folder=Path(folder).resolve()
    incoming=(HOME_DIR/'incoming').resolve()
    if not folder.is_relative_to(incoming) or not re.fullmatch(r'[0-9a-f-]{36}',folder.name):raise ValueError('无效的本机任务。')
    packet=json.loads((folder/'request.json').read_text(encoding='utf-8'));words=packet['words']
    if not isinstance(words,list) or not 1<=len(words)<=10000:raise ValueError('原歌词长度无效。')
    for w in words:
        if not isinstance(w.get('text'),str) or not w['text'].strip() or len(w['text'])>1000:raise ValueError('原歌词内容无效。')
    audio=folder/'audio.bin'
    if audio.stat().st_size>100_000_000:raise ValueError('音频需小于100MB。')
    digest=hashlib.sha256((ENGINE+WINDOWING).encode()+audio.read_bytes()+json.dumps(words,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    saved=CACHE/(digest+'.json')
    if saved.is_file() and packet.get('useCache',True):
        try:
            cached=json.loads(saved.read_text(encoding='utf-8'))
            emit(job,stage='ready',result={**cached,'cached':True});return
        except (ValueError,OSError):saved.unlink(missing_ok=True)
    emit(job,stage='preparing',progress=2)
    probe = subprocess.run(
        [str(V.BIN/('ffprobe'+V.EXECUTABLE_SUFFIX)), '-v', 'error', '-select_streams', 'a:0',
         '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', str(audio)],
        capture_output=True, text=True,
    )
    metadata = json.loads(probe.stdout) if probe.returncode == 0 else {}
    if not metadata.get('streams'):
        raise ValueError('音频无法解码，请重新读取音源或关联可播放的 MP3、WAV 或 M4A 文件。')
    try:
        duration = float(metadata['format']['duration'])
    except (KeyError, ValueError, TypeError):
        raise ValueError('无法读取音频时长，请使用可播放的完整音频文件。') from None
    if not 0<duration<=601:raise ValueError('本机分析支持十分钟以内的完整单曲。')
    lines,_=reference_lines(words)
    work=WORK/job;work.mkdir()
    try:
        emit(job,stage='analysis',progress=12)
        wav=work/'input.wav';vocals=work/'vocals.wav'
        V.ffmpeg('-i',audio,'-ac',2,'-ar',44100,wav)
        voice_source=isolate_voice(job,audio,wav,vocals)
        clipped=work/'voice16.wav'
        V.ffmpeg('-i',wav if voice_source=='mix' else vocals,'-ac',1,'-ar',16000,clipped)
        vocals=clipped
        load_models(job)
        emit(job,stage='analysis',progress=35)
        anchors=[line.line_start for line in lines]
        units=infer(job,lines,[[i] for i in range(len(lines))],vocals,duration,work,0,source_audio=wav)
        # Establish the previous algorithm's result before attempting wider repairs.
        for attempt in range(2):
            groups=bounded_repair_groups(O.repair_groups(units,len(lines)),anchors)
            if not groups:
                break
            emit(job,stage='analysis',progress=63+attempt*8)
            repaired=infer(job,lines,groups,vocals,duration,work,attempt+1,source_audio=wav)
            replaced={index for group in groups for index in group}
            candidate=sorted([*(u for u in units if u['line'] not in replaced),*repaired],key=lambda unit:unit['line'])
            if not O.improves(O.defect_counts(units),O.defect_counts(candidate)):
                break
            units=candidate
        baseline=original_words(words,units)
        for attempt,context in enumerate((.75,1.8)):
            repair_groups=O.repair_groups(units,len(lines))
            if attempt == 0 and repair_groups:
                covered={index for group in repair_groups for index in group}
                repair_groups.extend(group for group in initial_alignment_groups(anchors)
                                     if len(group)>1 and not any(index in covered for index in group))
            groups=bounded_repair_groups(repair_groups,anchors)
            if not groups:break
            emit(job,stage='analysis',progress=80+attempt*8)
            repaired=infer(job,lines,groups,vocals,duration,work,attempt+3,source_audio=wav,context=context)
            units=accept_repairs(units,repaired,groups)
        result_words=original_words(words,units)
        if sum(w['time'] is None for w in result_words)>sum(w['time'] is None for w in baseline):
            result_words=baseline
        missing=sum(w['time'] is None for w in result_words)
        if missing==len(result_words):raise ValueError('这份音频尚未取得可靠词时间，平台原文已保留。')
        result={'voiceSource':voice_source,'words':result_words,'method':ENGINE,'windowing':WINDOWING,'preservedReference':True,'partial':missing>0,'unresolvedWords':missing,'seconds':round(time.perf_counter()-started,3),'experimental':True}
        temporary=saved.with_suffix('.tmp')
        temporary.write_text(json.dumps(result,ensure_ascii=False),encoding='utf-8');os.replace(temporary,saved)
        for old in sorted(CACHE.glob('*.json'),key=lambda p:p.stat().st_mtime,reverse=True)[40:]:old.unlink()
        emit(job,stage='ready',progress=100,result=result)
    finally:
        # Only this worker's generated UUID directory can be recursively removed.
        target=work.resolve()
        if target.is_relative_to(WORK.resolve()) and target.name==job and re.fullmatch(r'[0-9a-f-]{36}',job):shutil.rmtree(target,ignore_errors=True)

for line in sys.stdin:
    job=None
    try:
        request=json.loads(line);job=request['id']
        if not re.fullmatch(r'[0-9a-f-]{36}',job):raise ValueError('无效的本机任务。')
        process(job,request['folder'])
    except Exception as error:
        traceback.print_exc(file=LOG)
        message=str(error) if isinstance(error,ValueError) else '本机逐词服务处理失败，平台原文已保留。'
        emit(job,stage='error',error=message[:180])


