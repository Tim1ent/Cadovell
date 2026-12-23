"""Local, read-only evaluation of Lyric2TTML's real TIFA + Demucs engines.

Run with .local/tifa-venv/Scripts/python.exe. Audio, lyrics and generated TTML
remain under .local; public evidence contains measurements, never lyric text.
"""
from __future__ import annotations

import argparse
import csv
import difflib
import hashlib
import inspect
import json
import math
import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
import sys
import time
import unicodedata
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'.local/tifa-validation'
ENGINE_DIR=Path(os.environ.get('CADOVELL_ENGINE_DIR',ROOT/'.local'))
REPO=ENGINE_DIR/'lyric2ttml-src'
PUBLIC=ROOT/'design/qa/tifa-validation'
BIN=ENGINE_DIR/'tifa-bin'
EXECUTABLE_SUFFIX='.exe' if os.name=='nt' else ''
for directory in (BASE/'outputs',BASE/'data',BASE/'logs',PUBLIC):directory.mkdir(parents=True,exist_ok=True)
os.environ['PATH']=str(BIN)+os.pathsep+os.environ['PATH']
os.environ['PYTHONUTF8']='1'
os.environ['L2T_DATA_DIR']=str(BASE/'data')
os.environ['L2T_TIFA_DIR']=str(REPO/'models/tifa')
os.environ['L2T_TIFA_PYTHON']=sys.executable
os.environ['L2T_AUTO_HARMONY']='0'
os.environ['HF_HUB_OFFLINE']='1'
os.environ['TORCH_HOME']=str(REPO/'models/demucs')
os.environ['MPLBACKEND']='Agg'
os.environ['MPLCONFIGDIR']=str(BASE/'data/matplotlib')
sys.path.insert(0,str(REPO))
sys.stdout.reconfigure(encoding='utf-8');sys.stderr.reconfigure(encoding='utf-8')

def write(path,data):
    Path(path).write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')

def read(path):return json.loads(Path(path).read_text(encoding='utf-8'))

def norm(text):
    return ''.join(c for c in unicodedata.normalize('NFKC',text).casefold() if unicodedata.category(c)[0] in 'LN')

def percentile(values,q):
    if not values:return None
    values=sorted(values);return values[round((len(values)-1)*q)]

def stamp(seconds):
    return f'{int(seconds//60):02d}:{seconds%60:06.3f}'

def ffmpeg(*args):
    subprocess.run([str(BIN/('ffmpeg'+EXECUTABLE_SUFFIX)),'-hide_banner','-loglevel','error','-nostdin','-y',*map(str,args)],check=True)

def prepare():
    fixtures=BASE/'fixtures'
    ffmpeg('-i',fixtures/'asen-celebrate.mp3','-ac',2,'-ar',44100,fixtures/'asen-celebrate.wav')
    write(fixtures/'asen.json',{'id':'asen','title':'Celebrate','artist':'艾志恒Asen','language':'zh','audio':str(fixtures/'asen-celebrate.wav'),'lyrics':str(fixtures/'asen-celebrate.lrc'),'source':'https://music.163.com/song?id=2163619026','duration_expected':195.179,'reference_kind':'platform line timing; no independent word ground truth'})
    for case,stem in [('public-rnb','Rxbyn_-_Bad_Side'),('public-indie','Lower_Loveday_-_Is_It_Right_')]:
        with (fixtures/f'lines-{stem}.csv').open(encoding='utf-8') as stream:lines=list(csv.DictReader(stream))
        selected=[];start=max(0,float(lines[0]['start_time'])-.6)
        for line in lines:
            if len(selected)>=10 or float(line['end_time'])>start+55:break
            selected.append(line)
        end=float(selected[-1]['end_time'])+.4
        ffmpeg('-i',fixtures/(stem+'.mp3'),'-ss',start,'-t',end-start,'-ac',2,'-ar',44100,fixtures/(case+'.wav'))
        lrc='\n'.join(f"[{stamp(float(line['start_time'])-start)}]{line['lyrics_line']}" for line in selected)
        (fixtures/(case+'.lrc')).write_text(lrc,encoding='utf-8')
        labels=(fixtures/(stem+'.words.txt')).read_text(encoding='utf-8').splitlines()
        with (fixtures/f'words-{stem}.csv').open(encoding='utf-8') as stream:rows=list(csv.DictReader(stream))
        if len(labels)!=len(rows):raise RuntimeError('Public annotation count mismatch')
        expected=[{'text':word,'time':float(row['word_start'])-start} for word,row in zip(labels,rows) if float(row['word_start'])>=float(selected[0]['start_time'])-.001 and float(row['word_start'])<=float(selected[-1]['end_time'])+.001]
        wanted=norm(''.join(line['lyrics_line'] for line in selected))
        # Adjacent lines can share a boundary: exclude the next line's first word.
        while expected and len(norm(''.join(w['text'] for w in expected)))>len(wanted):expected.pop()
        if norm(''.join(w['text'] for w in expected))!=wanted:raise RuntimeError('Public reference text differs from selected complete lines')
        write(fixtures/(case+'.json'),{'id':case,'title':'Bad Side' if case=='public-rnb' else 'Is It Right?','artist':'Rxbyn' if case=='public-rnb' else 'Lower Loveday','language':'en','audio':str(fixtures/(case+'.wav')),'lyrics':str(fixtures/(case+'.lrc')),'source':'https://github.com/f90/jamendolyrics','reference_kind':'human word-onset annotations, unshifted absolute error','reference':expected,'clip_from':start,'duration_expected':end-start})
        print(json.dumps({'prepared':case,'lines':len(selected),'words':len(expected),'seconds':round(end-start,3)}),flush=True)

def separate(case):
    import torch
    from separate import VocalSeparator
    from demucs.pretrained import get_model,REMOTE_ROOT
    info=read(BASE/'fixtures'/f'{case}.json')
    torch.cuda.reset_peak_memory_stats();start=time.perf_counter()
    sep=VocalSeparator(device='cuda',shifts=1,overlap=.25,log=lambda message:print(message,flush=True))
    checkpoints=REPO/'models/demucs/hub/checkpoints'
    shutil.copy2(REMOTE_ROOT/'htdemucs.yaml',checkpoints/'htdemucs.yaml')
    model=get_model('htdemucs',repo=checkpoints).to('cuda').eval()
    sep._m=model
    # Preserve other applications' GPU memory: use the supported shorter split.
    for child in getattr(model,'models',[model]):child.segment=4.0
    output=BASE/'outputs'/f'{case}.vocals.wav'
    sep.separate_to_file(info['audio'],str(output))
    result={'case':case,'separation_seconds':time.perf_counter()-start,'gpu':torch.cuda.get_device_name(0),'peak_allocated_bytes':torch.cuda.max_memory_allocated(),'segment_seconds':4.0,'model':'htdemucs','output_bytes':output.stat().st_size}
    write(BASE/'outputs'/f'{case}-separation.json',result);print(json.dumps(result),flush=True)

def align(case,variant,policy='default'):
    import timing_align
    from preprocess import parse_lyrics
    from pipeline import _is_credit_line
    info=read(BASE/'fixtures'/f'{case}.json')
    lyrics=Path(info['lyrics']).read_text(encoding='utf-8')
    source=[line for line in parse_lyrics(lyrics) if not _is_credit_line(line)]
    original_text=''.join(norm(line.text) for line in source)
    suffix=f'{case}-{variant}'+('-bounded' if policy=='bounded' else '')
    log_path=BASE/'logs'/f'{suffix}.log'
    events=[]
    def clean(message):
        message=re.sub(r'「[^」]*」','<lyric>',str(message))
        for line in source:
            if len(line.text)>2:message=message.replace(line.text,'<lyric>')
        return message
    def log(message):
        safe=clean(message);events.append(safe)
        with log_path.open('a',encoding='utf-8') as stream:stream.write(safe+'\n')
        if any(t in safe for t in ('TIFA [','音频 ','映射','写 TTML','完成')):print(safe,flush=True)
    built=[];native_build=timing_align._build_line
    mapped_lines=[];native_map=timing_align._map_tifa_line
    def capture_map(text,intervals,offset,anchors,log,phones=None):
        target=norm(text);actual=norm(''.join(item[2] for item in intervals))
        absent=sum(i1-i0 for tag,i0,i1,j0,j1 in difflib.SequenceMatcher(a=target,b=actual,autojunk=False).get_opcodes() if tag in ('delete','replace'))
        mapped_lines.append({'fuzzy':target!=actual,'absent_reference_characters':absent})
        return native_map(text,intervals,offset,anchors,log,phones=phones)
    timing_align._map_tifa_line=capture_map
    real_run=subprocess.run
    def diagnostic_run(command,*args,**kwargs):
        if isinstance(command,list) and any(str(x).endswith('infer.py') for x in command) and '--stat' not in command:command=[*command,'--stat']
        return real_run(command,*args,**kwargs)
    timing_align.subprocess.run=diagnostic_run
    if policy=='bounded':
        # Controlled diagnostic only: change one clipping heuristic, preserve
        # model weights, source words, context and all downstream algorithms.
        code=inspect.getsource(timing_align.align_lines)
        needle='need_end = float(line.line_start) + max(1.0, min(8.0, speech_len * 0.30))'
        if code.count(needle)!=1:raise RuntimeError('Upstream window heuristic changed')
        code=code.replace(needle,'need_end = float(line.line_start)')
        exec(compile(code,'<bounded-window-experiment>','exec'),timing_align.__dict__)
    def capture_build(text,agent,role,paragraph,char_times,matched,anchors):
        line=native_build(text,agent,role,paragraph,char_times,matched,anchors)
        raw=[];cursor=0
        for unit in line.units:
            pos=text.find(unit.core,cursor)
            spans=[] if pos<0 else [t for t in char_times[pos:pos+len(unit.core)] if t is not None]
            cursor=max(cursor,pos+len(unit.core))
            raw.append((min(t[0] for t in spans),max(t[1] for t in spans)) if spans else (None,None))
        built.append({'raw':raw,'built':[(u.start,u.end) for u in line.units]})
        return line
    timing_align._build_line=capture_build
    audio=BASE/'outputs'/f'{case}.vocals.wav' if variant=='vocals' else Path(info['audio'])
    output=BASE/'outputs'/f'{suffix}.ttml'
    # Confirm the upstream's computed work directory remains in our isolated tree.
    workspace=(timing_align._work_root()/output.stem).resolve()
    if not workspace.is_relative_to((BASE/'data').resolve()):raise RuntimeError('Unexpected TIFA work directory')
    start=time.perf_counter()
    try:
        result=timing_align.align_lines(lyrics,str(audio),str(output),title=info['title'],artists=[info['artist']],language=info['language'],crop_vocals=variant=='vocals',asr_supplement=False,log=log)
    except Exception as error:
        write(PUBLIC/f'{suffix}.json',{'case':case,'variant':variant,'completed':False,'error':clean(error),'seconds':time.perf_counter()-start,'window_policy':policy})
        raise RuntimeError(clean(error)) from None
    units=[u for line in result['report'].lines for u in line.units if not u.is_bg]
    mapped=''.join(norm(''.join(p.itertext())) for p in ET.parse(output).getroot().iter() if p.tag.endswith('}p'))
    starts=[u.start for u in units]
    reversals=[i for i in range(1,len(starts)) if starts[i]<starts[i-1]-1e-6]
    duration=float(result['duration'])
    after_build=post_changed=0;max_change=0;raw_starts=[]
    for snapshot,line in zip(built,result['report'].lines):
        for raw,constructed,unit in zip(snapshot['raw'],snapshot['built'],line.units):
            if raw[0] is None:continue
            if not unit.is_bg:raw_starts.append(raw[0])
            if max(abs(raw[0]-constructed[0]),abs(raw[1]-constructed[1]))>1e-5:after_build+=1
            change=max(abs(constructed[0]-unit.start),abs(constructed[1]-unit.end))
            if change>1e-5:post_changed+=1;max_change=max(max_change,change)
    sizes=[u.end-u.start for u in units]
    summary={'case':case,'title':info['title'],'artist':info['artist'],'variant':variant,'completed':True,'engine':'TIFA-1.0-ST, direct align_lines (no Whisper fallback)','source':info['source'],'reference_kind':info['reference_kind'],'seconds':time.perf_counter()-start,'audio_seconds':duration,'lines':len(result['report'].lines),'words_or_characters':len(units),'original_text_preserved':original_text==mapped,'unmatched_units':sum(not u.matched for u in units),'start_reversals':len(reversals),'invalid_intervals':sum(u.end<=u.start for u in units),'outside_audio':sum(u.start<0 or u.end>duration+.02 for u in units),'format_errors':len(result['check'].errors),'format_warnings':len(result['check'].warnings),'build_adjusted_units':after_build,'later_adjusted_units':post_changed,'max_later_adjustment_seconds':max_change,'minimum_unit_seconds':min(sizes),'shorter_than_30ms':sum(x<.03 for x in sizes),'notes':[clean(x) for x in result['notes']]}
    summary['fuzzy_mapping_lines']=sum(line['fuzzy'] for line in mapped_lines)
    summary['window_policy']=policy
    summary['absent_reference_characters']=sum(line['absent_reference_characters'] for line in mapped_lines)
    diagnoses=[]
    for file in workspace.rglob('diagnosis.json'):
        records=read(file);diagnoses.extend(records if isinstance(records,list) else records.values())
    if diagnoses:
        summary['model_diagnostics']=diagnoses
    if info.get('reference'):
        refs=info['reference'];reference=[norm(w['text']) for w in refs];predicted=[norm(u.core) for u in units]
        summary['reference_words_match']=reference==predicted
        if reference==predicted:
            errors=[abs(u.start-r['time']) for u,r in zip(units,refs)]
            summary['onset_error_seconds']={'mean':statistics.mean(errors),'median':statistics.median(errors),'p95':percentile(errors,.95),'within_100ms':sum(e<=.1 for e in errors)/len(errors),'within_200ms':sum(e<=.2 for e in errors)/len(errors),'maximum':max(errors),'global_shift_removed':False}
            if len(raw_starts)==len(refs):
                errors=[abs(t-r['time']) for t,r in zip(raw_starts,refs)]
                summary['pre_build_onset_error_seconds']={'mean':statistics.mean(errors),'median':statistics.median(errors),'p95':percentile(errors,.95),'within_200ms':sum(e<=.2 for e in errors)/len(errors),'maximum':max(errors),'global_shift_removed':False}
    write(PUBLIC/f'{suffix}.json',summary)
    print(json.dumps({k:v for k,v in summary.items() if k not in ('notes','model_diagnostics')},ensure_ascii=False),flush=True)
    return summary

def audit(case,variant,policy='default'):
    """Independently score existing XML and raw TextGrid, without re-running ML."""
    import timing_align
    from preprocess import parse_lyrics
    from pipeline import _is_credit_line
    suffix=f'{case}-{variant}'+('-bounded' if policy=='bounded' else '')
    info=read(BASE/'fixtures'/f'{case}.json');path=PUBLIC/f'{suffix}.json';summary=read(path)
    lines=[line for line in parse_lyrics(Path(info['lyrics']).read_text(encoding='utf-8')) if not _is_credit_line(line)]
    ps=[p for p in ET.parse(BASE/'outputs'/f'{suffix}.ttml').getroot().iter() if p.tag.endswith('}p')]
    summary.pop('original_text_preserved',None)
    summary['normalized_original_text_preserved']=len(lines)==len(ps) and all(norm(line.text)==norm(''.join(p.itertext())) for line,p in zip(lines,ps))
    summary['exact_original_text_preserved']=len(lines)==len(ps) and all(line.text==''.join(p.itertext()) for line,p in zip(lines,ps))
    summary['text_changed_lines']=sum(line.text!=''.join(p.itertext()) for line,p in zip(lines,ps))
    summary['text_changed_lines_excluding_whitespace']=sum(re.sub(r'\s+','',line.text)!=re.sub(r'\s+','',''.join(p.itertext())) for line,p in zip(lines,ps))
    def seconds(value):
        parts=value.split(':');return sum(float(x)*60**(len(parts)-i-1) for i,x in enumerate(parts))
    exported=[]
    def spans(element,bg=False):
        bg=bg or element.get('{http://www.w3.org/ns/ttml#metadata}role')=='x-bg'
        children=list(element)
        if not bg and element.tag.endswith('}span') and element.get('begin') and not children:
            exported.append({'text':norm(element.text or ''),'time':seconds(element.get('begin'))})
        for child in children:spans(child,bg)
    for p in ps:spans(p)
    raw=[];workspace=BASE/'data/timing-tifa'/suffix
    for i,line in enumerate(lines):
        files=list(workspace.glob(f'lang_*/tifa-out/line_{i:04d}.TextGrid'))
        if len(files)!=1:continue
        intervals=timing_align._parse_textgrid(files[0]).get('texts',[])
        offset=max(0,line.line_start-.2)
        for a,b,text in intervals:
            if norm(text):raw.append({'text':norm(text),'time':offset+a})
    summary['native_crossline_start_reversals']=sum(b['time']<a['time'] for a,b in zip(raw,raw[1:]))
    def evaluate(prediction):
        refs=info['reference'];target=[norm(w['text']) for w in refs];actual=[w['text'] for w in prediction]
        pairs=[(a+k,b+k) for a,b,n in difflib.SequenceMatcher(a=target,b=actual,autojunk=False).get_matching_blocks() for k in range(n)]
        errors=[abs(refs[i]['time']-prediction[j]['time']) for i,j in pairs]
        return {'reference_words':len(refs),'predicted_words':len(prediction),'matched_words':len(pairs),'reference_coverage':len(pairs)/len(refs),'mean':statistics.mean(errors) if errors else None,'median':statistics.median(errors) if errors else None,'p95':percentile(errors,.95),'within_200ms':sum(x<=.2 for x in errors)/len(errors) if errors else None,'maximum':max(errors) if errors else None,'global_shift_removed':False}
    if info.get('reference'):
        summary['reference_words_match']=[norm(w['text']) for w in info['reference']]==[w['text'] for w in exported]
        summary['independent_export_onset_error_seconds']=evaluate(exported)
        summary['independent_native_onset_error_seconds']=evaluate(raw)
        # A deliberate two-second error must fail our acoustic-error metric,
        # even with perfect transcript coverage. Never shift real predictions.
        control=evaluate([{'text':norm(w['text']),'time':w['time']+2} for w in info['reference']])
        summary['scorer_negative_control']={'injected_shift_seconds':2,'mean_measured_error_seconds':control['mean'],'within_200ms':control['within_200ms'],'detected':abs(control['mean']-2)<1e-9 and control['within_200ms']==0}
    write(path,summary);print(json.dumps({k:v for k,v in summary.items() if k not in ('notes','model_diagnostics')},ensure_ascii=False),flush=True)

def check(case,variant,policy='default'):
    """Run upstream strict-time CLI and real AMLL parser; neither proves accuracy."""
    suffix=f'{case}-{variant}'+('-bounded' if policy=='bounded' else '')
    path=PUBLIC/f'{suffix}.json';summary=read(path)
    output=BASE/'outputs'/f'{suffix}.ttml'
    proc=subprocess.run([sys.executable,'-X','utf8',str(REPO/'main.py'),'--check-only',str(output),'--strict-time'],cwd=REPO,capture_output=True,text=True,encoding='utf-8',errors='replace')
    # Error diagnostics may contain copyrighted text: retain only privately.
    (BASE/'logs'/f'{suffix}-strict.log').write_text(proc.stdout+proc.stderr,encoding='utf-8')
    summary['strict_time_cli_exit_code']=proc.returncode
    sys.path.insert(0,str(REPO/'tools'))
    from verify_amll_parse import parse_check
    parsed=parse_check(output.read_text(encoding='utf-8'),tag=f'_validation-{suffix}.ttml')
    keys=('ok','lines','words','emptyLines','bgLines','collapsedLines','timing','suspicious')
    summary['amll_parser']={k:parsed[k] for k in keys if k in parsed} if parsed else {'ok':False,'unavailable':True}
    write(path,summary)
    print(json.dumps({'case':case,'variant':variant,'policy':policy,'strict_time_cli_exit_code':proc.returncode,'amll_parser':summary['amll_parser']},ensure_ascii=False),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['prepare','separate','align','audit','check']);parser.add_argument('--case',default='asen');parser.add_argument('--variant',choices=['mix','vocals'],default='vocals');parser.add_argument('--window-policy',choices=['default','bounded'],default='default');args=parser.parse_args()
    if args.action=='prepare':prepare()
    elif args.action=='separate':separate(args.case)
    elif args.action=='audit':audit(args.case,args.variant,args.window_policy)
    elif args.action=='check':check(args.case,args.variant,args.window_policy)
    else:align(args.case,args.variant,args.window_policy)
