import sys,zipfile,hashlib,json,shutil,re
from pathlib import Path
root=Path(sys.argv[1]).resolve()
parts=Path(sys.argv[2]).resolve()
manifest=json.loads((Path(__file__).resolve().parents[1]/'shell/gpu.json').read_text(encoding='utf-8-sig'))
dest=root/'cpu'
dest.mkdir(exist_ok=True)
wheels={'torch-2.8.0':'2f4ac52f0130275d7517b03a33d2493bab3693c83dcfadf4f81688ea82147d2e','torchaudio-2.8.0':'9b302192b570657c1cc787a4d487ae4bbb7f2aab1c01b1fcc46757e7f86f391e','torchvision-0.23.0':'a651ccc540cf4c87eb988730c59c2220c52b57adc276f044e7efb9830fa65a1d'}
def digest(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
site='tifa-venv/Scripts/Lib/site-packages/'
def keep(p):
 if any(n in ('__pycache__','tests','test','testing_data','benchmarks') for n in p.split('/')):return False
 if p.endswith(('.lib','.pdb','.pyc','.exp','.whl')):return False
 if not p.startswith(site):return True
 top=p[len(site):].split('/')[0]
 return not re.match(r'^(torch|torio|functorch|torchgen|torchvision|torchaudio|onnx|onnx_ir|onnxscript|onnx2pytorch|onnxslim|ctranslate2|faster_whisper|av|pip|tensorboard|tensorboard_data_server|grpc|grpcio)(?:$|[-.])',top)
def add(src,d,name):
 with src.open(d) as f,z.open(name,'w') as g:shutil.copyfileobj(f,g,1024*1024)
target=dest/'Cadovell-CPU-win64-01.zip'
for item in manifest['packs']:
 if digest(parts/item['name'])!=item['sha256']:raise ValueError(item['name'])
with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for part in [parts[item['name']] for item in manifest['packs']]:
  print(part.name,flush=True)
  with zipfile.ZipFile(part) as src:
   for d in src.infolist():
    if not d.is_dir() and keep(d.filename):add(src,d,d.filename)
with zipfile.ZipFile(target,'a',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for n,h in wheels.items():
  p=root/(n+'.whl')
  if not p.is_file() or digest(p)!=h:raise ValueError(n)
  with zipfile.ZipFile(p) as src:
   for d in src.infolist():
    if not d.is_dir() and not d.filename.startswith(('torch/include/','torch/share/')) and not d.filename.endswith(('.lib','.pdb','.exp')):add(src,d,site+d.filename)
 size=sum(d.file_size for d in z.infolist())
obj=dict(expanded=size,packs=[dict(name=target.name,size=target.stat().st_size,sha256=digest(target))])
(dest/'engines.json').write_text(json.dumps(obj,indent=2))
print(obj)

