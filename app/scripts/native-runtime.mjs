import {existsSync} from 'node:fs';
import path from 'node:path';

const windows = process.platform === 'win32';

export function engineDirectory(root) {
  const local=path.join(root,'.local');
  const isolated=path.join(local,'engines-v2');
  return existsSync(path.join(isolated,'tifa-venv',windows?'Scripts/python.exe':'bin/python')) ? isolated : local;
}

export function nativeRuntime(root) {
  const engineDir=engineDirectory(root);
  const bin=path.join(engineDir,'tifa-bin');
  const suffix = windows ? '.exe' : '';
  return {

    python: path.join(engineDir, 'tifa-venv', windows ? 'Scripts' : 'bin', 'python' + suffix),
    ffmpeg: path.join(bin, 'ffmpeg' + suffix),
    ffprobe: path.join(bin, 'ffprobe' + suffix),
  };
}
