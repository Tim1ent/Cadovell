"""Build local-only candidate packs from a reviewed Windows runtime; do not upload by default."""
import sys,hashlib,json,zipfile
from pathlib import Path
src,base,out=map(lambda arg:Path(arg).resolve(),sys.argv[1:4])
out.mkdir(exist_ok=True,parents=True)
entries={}
def tree(root,prefix,skip=()):
 for file in sorted(root.rglob('*')):
  name=file.relative_to(root)
  if not file.is_file() or file.is_symlink() or any(n in (*skip,'.git','__pycache__','.cache') for n in name.parts):continue
  if file.suffix.lower() in ('.log','.pyc','.pdb','.lib','.exp','.obj','.whl','.pyo','.key','.env','.pfx','.sqlite','.db','.wav','.mp3') or file.name in ('direct_url.json','RECORD','pyvenv.cfg'):continue
  entries[prefix+'/'+name.as_posix()]=file
for d in ['tifa-bin','uvr5-models','uvr5-runtime','lyric2ttml-src']:
 tree(src/d,d)
py='tifa-venv/Scripts/'
for f in ['python.exe','python3.dll','python312.dll','vcruntime140.dll','vcruntime140_1.dll','LICENSE.txt']:
 entries[py+f]=base/f
tree(base/'DLLs',py+'DLLs')
tree(base/'Lib',py+'Lib',('site-packages','test','idlelib'))
tree(src/'tifa-venv/Lib/site-packages',py+'Lib/site-packages')
entries[py+'python312._pth']=b'.\r\nDLLs\r\nLib\r\nLib\\site-packages\r\nimport site\r\n'
packs=[]
def save(seq):
 name='Cadovell-AI-win64-%02d.zip'%(len(packs)+1)
 target=out/name
 with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=1) as z:
  for path,file in seq:
   if isinstance(file,bytes):z.writestr(path,file)
   else:z.write(file,path)
 with target.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
 packs.append(dict(name=name,size=target.stat().st_size,sha256=digest))
 print(name,target.stat().st_size,flush=True)
total=n=0
part=[]
for path,file in entries.items():
 size=file.stat().st_size if isinstance(file,Path) else len(file)
 if n+size>1350*1024**2 and part:
  save(part)
  part=[];n=0
 part.append((path,file));n+=size;total+=size
if part:save(part)
(out/'engines.json').write_text(json.dumps(dict(expanded=total,packs=packs),indent=2)+'\n')

