"""Create private regression audio from this project's original authored voice."""
from pathlib import Path
import json
import numpy as np
import soundfile as sf
root=Path(__file__).resolve().parents[1]
out=root/'.local/tifa-long-fixtures';out.mkdir(parents=True,exist_ok=True)
voice,rate=sf.read(root/'.local/recognition-fixture/english.wav',dtype='float32',always_2d=True)
voice=voice.mean(axis=1)
cases=[]
for name,duration,positions in [('long-outro',90,[4]),('long-unsegmented-verse',58,[2,9,16,23,30,37,44,51])]:
    samples=np.zeros(round(rate*duration),dtype=np.float32)
    for position in positions:
        offset=round(position*rate);samples[offset:offset+len(voice)]+=voice
    sf.write(out/(name+'.wav'),samples,rate,subtype='PCM_16')
    words=[{'text':text,'time':0,'breakBefore':i==0} for i,text in enumerate(['Silver','paper','lanterns.']*len(positions))]
    cases.append({'name':name,'duration':duration,'voiceDuration':len(voice)/rate,'positions':positions,'words':words})
(out/'cases.json').write_text(json.dumps(cases),encoding='utf-8')
print(json.dumps({'created':len(cases),'authored':True}))
