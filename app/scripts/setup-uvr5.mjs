// Install only UVR5's pinned inference source and its public MDX model locally.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const revision='a5f88453bfb2b38b05a965bcf67727243e0cbf19';
const source='.local/uvr5-runtime/ultimatevocalremovergui-master/';
const assets=[
  [source+'separate.py',`https://raw.githubusercontent.com/Anjok07/ultimatevocalremovergui/${revision}/separate.py`,'d3d1fd3288491895415a8487bb56d0cf75914e0080d1f1cf37aab145c5c576e8'],
  [source+'lib_v5/tfc_tdf_v3.py',`https://raw.githubusercontent.com/Anjok07/ultimatevocalremovergui/${revision}/lib_v5/tfc_tdf_v3.py`,'12aa778119eb96dd8549df6559122bc91e92352ce8f12f51259ad72a7b91111b'],
  ['.local/uvr5-models/UVR_MDXNET_Main.onnx','https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR_MDXNET_Main.onnx','8289784cda38543ff431add4070662813311a8cccfc0112ca82f76d9dba2b4ca'],
];
for(const [relative,url,hash] of assets){
  const target=path.join(root,relative);
  const digest=b=>createHash('sha256').update(b).digest('hex');
  if(await fs.readFile(target).then(b=>digest(b)===hash).catch(()=>false)){console.log(`Verified ${path.basename(target)}`);continue;}
  console.log(`Downloading ${path.basename(target)}`);
  const reply=await fetch(url,{signal:AbortSignal.timeout(180000)});
  if(!reply.ok)throw Error(`Download failed: ${reply.status}`);
  const data=Buffer.from(await reply.arrayBuffer());if(digest(data)!==hash)throw Error('UVR5 checksum mismatch');
  await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target+'.tmp',data);await fs.rename(target+'.tmp',target);
}
console.log('UVR5 assets ready. Uses the existing .local/tifa-venv Python environment with numpy, soundfile, torch and onnxruntime.');
