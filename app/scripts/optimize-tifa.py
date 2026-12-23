"""Isolated TIFA experiments. Never alter player code or upstream source files.

Reuse real TextGrids without interpolating, stretching, sorting or shifting words.
All transcripts/audio/timestamp artifacts stay in ignored .local.
"""
from __future__ import annotations

import argparse
import difflib
import importlib.util
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys
import time
from xml.sax.saxutils import escape

SPEC=importlib.util.spec_from_file_location('tifa_validation',Path(__file__).with_name('validate-tifa.py'))
V=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(V)
BASE=V.ROOT/'.local/tifa-optimization'
PUBLIC=V.ROOT/'design/qa/tifa-optimization'
BASE.mkdir(exist_ok=True);PUBLIC.mkdir(parents=True,exist_ok=True)

def source(case):
    from preprocess import parse_lyrics
    from pipeline import _is_credit_line
    info=V.read(V.BASE/'fixtures'/f'{case}.json')
    lines=[l for l in parse_lyrics(Path(info['lyrics']).read_text(encoding='utf-8')) if not _is_credit_line(l)]
    return info,lines

def spoken_number(value):
    small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
    n=int(value)
    if n<20:return small[n]
    if n<100:
        tens=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
        return tens[n//10]+(' '+small[n%10] if n%10 else '')
    raise ValueError('This diagnostic supports only English number labels 0..99')

def scoped_pfml(text,language,number_pipeline=None):
    # Preserve Chinese phrase context; route Latin words explicitly to English.
    parts=re.split(r"([A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*)",text)
    def english(part):
        if number_pipeline is not None and any(c.isdigit() for c in part):
            from g2pflow import to_pfml
            from g2pflow.converters.base import compose_word
            spoken=re.sub(r'\d+',lambda m:' '+spoken_number(m[0])+' ',part)
            words=number_pipeline.convert(spoken,languages=['en'])
            # Spoken normalization affects phonemes only; source label is exact.
            word=compose_word(part,words);word.language='en'
            return to_pfml([word])
        return f'<scope language="en">{escape(part)}</scope>'
    inner=''.join(english(p) if i%2 else escape(p) for i,p in enumerate(parts))
    return f'<scope language="{language}">{inner}</scope>'

def native_units(lines,indices,intervals,offset):
    """Map exact native word/character boundaries, rejecting ambiguous evidence."""
    from matcher import scan_line
    units=[{'line':i,'core':u.core,'background':u.is_bg,'start':None,'end':None} for i in indices for u in scan_line(lines[i].text)]
    target=''.join(V.norm(u['core']) for u in units)
    intervals=[(a+offset,b+offset,V.norm(t)) for a,b,t in intervals if V.norm(t)]
    observed=''.join(t for a,b,t in intervals)
    if target!=observed:
        return units,'native_text_mismatch'
    owners=[i for i,(a,b,t) in enumerate(intervals) for _ in t]
    cursor=0;unit_owners=[]
    for u in units:
        n=len(V.norm(u['core']));unit_owners.append(set(owners[cursor:cursor+n]));cursor+=n
    counts={i:sum(i in s for s in unit_owners) for i in range(len(intervals))}
    for u,own in zip(units,unit_owners):
        if not own or any(counts[i]>1 for i in own):
            u['reason']='shared_native_interval';continue
        u['start']=min(intervals[i][0] for i in own)
        u['end']=max(intervals[i][1] for i in own)
        if u['end']<=u['start']:
            u['start']=u['end']=None;u['reason']='zero_width_native_interval'
    return units,None

def cached(case,variant='vocals'):
    import timing_align
    info,lines=source(case);units=[];failures=[]
    workspace=V.BASE/'data/timing-tifa'/f'{case}-{variant}-bounded'
    for i,line in enumerate(lines):
        files=list(workspace.glob(f'lang_*/tifa-out/line_{i:04d}.TextGrid'))
        intervals=timing_align._parse_textgrid(files[0]).get('texts',[]) if len(files)==1 else []
        mapped,error=native_units(lines,[i],intervals,max(0,line.line_start-.2))
        units.extend(mapped)
        if error:failures.append({'line':i+1,'reason':error if files else 'missing_textgrid'})
    return info,lines,units,failures

def measure(case,name,info,lines,units,failures,**extra):
    complete=[u for u in units if u['start'] is not None]
    main=[u for u in complete if not u['background']]
    reversals=sum(b['start']<a['start']-1e-6 for a,b in zip(main,main[1:]))
    seams=[]
    for i in range(len(lines)-1):
        a=[u for u in main if u['line']==i];b=[u for u in main if u['line']==i+1]
        if a and b and a[-1]['end']>b[0]['start']+.001:
            seams.append({'left_line':i+1,'right_line':i+2,'overlap_seconds':a[-1]['end']-b[0]['start']})
    report={'case':case,'name':name,'title':info['title'],'artist':info['artist'],'total_units':len(units),'timed_units':len(complete),'missing_units':len(units)-len(complete),'native_boundary_changes':0,'start_reversals':reversals,'conflicting_adjacent_main_lines':len(seams),'seams':seams,'failures':failures,'independent_word_ground_truth':bool(info.get('reference')),'player_integrated':False,**extra}
    if info.get('reference'):
        refs=info['reference'];target=[V.norm(w['text']) for w in refs];actual=[V.norm(u['core']) for u in main]
        pairs=[(a+k,b+k) for a,b,n in difflib.SequenceMatcher(a=target,b=actual,autojunk=False).get_matching_blocks() for k in range(n)]
        errors=[abs(refs[i]['time']-main[j]['start']) for i,j in pairs]
        report['onset_error_seconds']={'reference_words':len(refs),'timed_matched_words':len(pairs),'coverage':len(pairs)/len(refs),'mean':statistics.mean(errors) if errors else None,'median':statistics.median(errors) if errors else None,'p95':V.percentile(errors,.95),'within_200ms_of_timed_words':sum(e<=.2 for e in errors)/len(errors) if errors else None,'within_200ms_of_all_reference_words':sum(e<=.2 for e in errors)/len(refs),'maximum':max(errors) if errors else None,'global_shift_removed':False}
    V.write(BASE/f'{name}.json',{'source':info,'original_lines':[l.text for l in lines],'units':units})
    V.write(PUBLIC/f'{name}.json',report)
    print(json.dumps({k:v for k,v in report.items() if k not in ('seams','failures')},ensure_ascii=False),flush=True)
    return report

def infer_groups(case,groups,name,variant='vocals',skip_penalty=.5,normalize_numbers=False):
    """Re-align selected adjacent lines jointly; timings come only from acoustics."""
    import timing_align
    info,lines=source(case)
    work=BASE/name;clips=work/'clips';out=work/'out'
    clips.mkdir(parents=True,exist_ok=True);out.mkdir(exist_ok=True)
    audio=V.BASE/'outputs'/f'{case}.vocals.wav' if variant=='vocals' else Path(info['audio'])
    g2p=timing_align._prepare_g2p(work,V.REPO/'models/tifa')
    runtime=V.REPO/'models/tifa/runtime'
    number_pipeline=None
    if normalize_numbers:
        sys.path.insert(0,str(runtime))
        import yaml
        from g2pflow import G2PPipelineConfig
        from lib.g2p import build_pipeline_from_config
        number_pipeline=build_pipeline_from_config(G2PPipelineConfig.model_validate(yaml.safe_load(g2p.read_text(encoding='utf-8'))))
    metadata=[]
    for k,indices in enumerate(groups):
        first,last=indices[0],indices[-1]
        start=max(0,lines[first].line_start-.2)
        end=lines[last+1].line_start+.2 if last+1<len(lines) else info['duration_expected']
        stem=f'group_{k:04d}'
        V.ffmpeg('-i',audio,'-ss',start,'-t',end-start,'-ac',1,'-ar',16000,clips/(stem+'.wav'))
        text=' '.join(lines[i].text for i in indices)
        (clips/(stem+'.pfml')).write_text(scoped_pfml(text,info['language'],number_pipeline),encoding='utf-8')
        metadata.append({'stem':stem,'indices':indices,'offset':start,'end':end})
    command=[sys.executable,'-X','utf8',str(runtime/'infer.py'),str(clips),'-m',str(V.REPO/'models/tifa/model.pt'),'-o',str(out),'--g2p',str(g2p),'--batch-size','8','--num-workers','0','--precision','32-true','--stat','--skip-penalty',str(skip_penalty)]
    start=time.perf_counter()
    proc=subprocess.run(command,cwd=runtime,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=360)
    elapsed=time.perf_counter()-start
    (work/'infer.log').write_text(proc.stdout+proc.stderr,encoding='utf-8')
    if proc.returncode:raise RuntimeError(f'TIFA failed ({proc.returncode}); private log: {work.name}/infer.log')
    units=[];failures=[]
    for meta in metadata:
        files=list(out.rglob(meta['stem']+'.TextGrid'))
        intervals=timing_align._parse_textgrid(files[0]).get('texts',[]) if len(files)==1 else []
        mapped,error=native_units(lines,meta['indices'],intervals,meta['offset'])
        units.extend(mapped)
        if error:failures.append({'lines':[i+1 for i in meta['indices']],'reason':error if files else 'missing_textgrid'})
    diagnoses=[]
    for file in out.rglob('diagnosis.json'):
        records=V.read(file);diagnoses.extend(records if isinstance(records,list) else records.values())
    stats={'groups':len(groups),'inference_seconds':elapsed,'scoped_language':True,'number_pronunciation_normalization':normalize_numbers,'skip_penalty':skip_penalty,'skipped_phonemes':sum(d.get('num_skipped_tokens',0) for d in diagnoses),'diagnostic_records':len(diagnoses),'negative_confidence_groups':sum(d.get('confidence',0)<0 for d in diagnoses)}
    V.write(work/'groups.json',metadata)
    return info,lines,units,failures,stats

def repair_groups(units,line_count):
    """Choose only missing evidence or reversed onsets, never harmless tail overlap."""
    groups=[]
    for u in units:
        if u['start'] is None:
            i=u['line'];groups.append(set(range(max(0,i-1),min(line_count,i+2))))
    main=[u for u in units if not u['background'] and u['start'] is not None]
    for a,b in zip(main,main[1:]):
        if b['start']<a['start']-1e-6:groups.append(set(range(a['line'],b['line']+1)))
    merged=[]
    for group in groups:
        overlaps=[g for g in merged if g&group]
        for g in overlaps:group|=g;merged.remove(g)
        merged.append(group)
    return [sorted(g) for g in sorted(merged,key=min)]

def defect_counts(units):
    main=[u for u in units if not u['background'] and u['start'] is not None]
    return (sum(u['start'] is None for u in units),sum(b['start']<a['start']-1e-6 for a,b in zip(main,main[1:])))

def improves(before,after):
    return all(a<=b for a,b in zip(after,before)) and after!=before

def adaptive(case,variant,normalize_numbers,expand_context=False):
    info,lines,units,failures=cached(case,variant)
    name=f'{case}-{variant}-adaptive'+('-numbers' if normalize_numbers else '')+('-context' if expand_context else '')
    attempts=[];pending=None
    for attempt in range(2):
        groups=pending or repair_groups(units,len(lines));pending=None
        if not groups:break
        _,_,updated,errors,stats=infer_groups(case,groups,f'{name}-retry{attempt+1}',variant,normalize_numbers=normalize_numbers)
        replaced={i for group in groups for i in group}
        # Preserve reference order, not an ordering imposed on model timestamps.
        candidate=[u for i in range(len(lines)) for u in (updated if i in replaced else units) if u['line']==i]
        before,after=defect_counts(units),defect_counts(candidate)
        accepted=improves(before,after)
        attempts.append({'attempt':attempt+1,'line_groups':[[i+1 for i in g] for g in groups],'accepted':accepted,'before_missing_and_reversed':before,'after_missing_and_reversed':after,**stats})
        if not accepted:
            if expand_context and attempt==0:
                pending=[list(range(max(0,g[0]-1),min(len(lines),g[-1]+2))) for g in groups]
                # Merge expanded contexts by the same reference-index policy.
                merged=[]
                for group in pending:
                    group=set(group)
                    for other in list(merged):
                        if group&other:group|=other;merged.remove(other)
                    merged.append(group)
                pending=[sorted(g) for g in sorted(merged,key=min)]
                continue
            break
        units=candidate
    unresolved=sorted({u['line'] for u in units if u['start'] is None})
    measure(case,name,info,lines,units,[{'line':i+1,'reason':'unresolved_native_timing'} for i in unresolved],attempts=attempts)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['cached','mixed-line','joint','adaptive']);parser.add_argument('--case',default='cut-throat');parser.add_argument('--variant',choices=['vocals','mix'],default='vocals');parser.add_argument('--skip-penalty',type=float,default=.5);parser.add_argument('--normalize-numbers',action='store_true');parser.add_argument('--expand-context',action='store_true');args=parser.parse_args()
    if args.action=='cached':
        info,lines,units,failures=cached(args.case,args.variant)
        measure(args.case,f'{args.case}-{args.variant}-native',info,lines,units,failures)
    elif args.action=='adaptive':adaptive(args.case,args.variant,args.normalize_numbers,args.expand_context)
    else:
        info,lines=source(args.case)
        groups=[[24]] if args.action=='mixed-line' else [list(range(i,min(i+2,len(lines)))) for i in range(0,len(lines),2)]
        name=f'{args.case}-{args.variant}-{args.action}'+('-numbers' if args.normalize_numbers else '')+f'-p{args.skip_penalty:g}'
        info,lines,units,failures,stats=infer_groups(args.case,groups,name,args.variant,args.skip_penalty,args.normalize_numbers)
        measure(args.case,name,info,lines,units,failures,**stats)
