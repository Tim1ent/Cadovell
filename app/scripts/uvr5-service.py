"""One local UVR5 task. Input/output paths are server-created private folders."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import traceback

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / '.local/uvr5-service'
CACHE = BASE / 'cache'
BIN = Path(os.environ.get('CADOVELL_ENGINE_DIR', ROOT / '.local')) / 'tifa-bin'
EXECUTABLE_SUFFIX = '.exe' if os.name == 'nt' else ''
os.environ['PATH'] = str(BIN) + os.pathsep + os.environ['PATH']
BASE.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(exist_ok=True)
WIRE = sys.stdout
LOG = (BASE / 'service.log').open('a', encoding='utf-8', buffering=1)
sys.stdout = sys.stderr = LOG


def emit(**value):
    WIRE.write(json.dumps(value, ensure_ascii=False) + '\n')
    WIRE.flush()


model = None


def main(request):
    global model
    folder = Path(request).resolve()
    if folder.parent != (BASE / 'incoming').resolve():
        raise ValueError('无效的本机任务路径。')
    audio = folder / 'audio.bin'
    spec = importlib.util.spec_from_file_location('uvr_engine', ROOT / 'scripts/uvr5-engine.py')
    engine = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(engine)
    key = hashlib.sha256(audio.read_bytes() + engine.ENGINE.encode()).hexdigest()
    target = CACHE / key
    info = target / 'result.json'
    options = folder / 'request.json'
    use_cache = not options.is_file() or json.loads(options.read_text('utf-8')).get('useCache', True)
    if use_cache and info.is_file() and all((target / f'{stem}.wav').is_file() for stem in ('vocals', 'instrumental')):
        try:
            result = json.loads(info.read_text('utf-8'))
            import soundfile as sf
            expected = round(result.get('duration', 0) * 44100)
            stems = [sf.info(target / f'{stem}.wav') for stem in ('vocals', 'instrumental')]
            valid = all(s.samplerate == 44100 and s.channels == 2 and s.subtype == 'PCM_16' and abs(s.frames-expected) <= 1 for s in stems)
            if result.get('engine') == engine.ENGINE and expected > 0 and valid:
                os.utime(info, None)
                emit(stage='ready', progress=100, key=key, result={**result, 'cached': True})
                return
        except (ValueError, OSError, RuntimeError):
            pass
    emit(stage='preparing', progress=2)
    probe = subprocess.run([str(BIN / ('ffprobe' + EXECUTABLE_SUFFIX)), '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', str(audio)], capture_output=True, check=True)
    duration = float(json.loads(probe.stdout)['format']['duration'])
    if not 0 < duration <= 1200:
        raise ValueError('请选择20分钟以内的音频。')
    wav = folder / 'mix.wav'
    subprocess.run([str(BIN / ('ffmpeg' + EXECUTABLE_SUFFIX)), '-nostdin', '-y', '-v', 'error', '-i', str(audio), '-vn', '-ac', '2', '-ar', '44100', str(wav)], check=True, stdout=LOG, stderr=LOG)
    import numpy as np
    import soundfile as sf
    mix, rate = sf.read(wav, dtype='float32', always_2d=True)
    if not np.isfinite(mix).all():
        raise ValueError('音频包含无效采样。')
    emit(stage='loading', progress=8)
    if model is None:
        model = engine.load_engine(lambda value: emit(stage='separating', progress=round(value, 1)))
    model.chunk_count = 0
    try:
        vocals = model.demix(mix.T).T
        if vocals.shape != mix.shape or not np.isfinite(vocals).all():
            raise ValueError('模型输出异常')
    except Exception:
        if model.accelerator not in ('cuda','directml'):
            raise
        traceback.print_exc(file=LOG)
        model = None
        import gc
        import torch
        gc.collect()
        torch.cuda.empty_cache()
        emit(stage='loading', progress=8)
        model = engine.load_engine(lambda value: emit(stage='separating', progress=round(value, 1)), force_cpu=True)
        vocals = model.demix(mix.T).T
    if vocals.shape != mix.shape or not np.isfinite(vocals).all():
        raise ValueError('UVR5 输出异常，请更换音频重试。')
    emit(stage='exporting', progress=96)
    # One shared scale preserves stem balance and avoids clipping either WAV.
    instrumental = mix - vocals
    peak = max(1., float(np.abs(vocals).max()), float(np.abs(instrumental).max()))
    sf.write(folder / 'vocals.wav', vocals / peak, rate, subtype='PCM_16')
    sf.write(folder / 'instrumental.wav', instrumental / peak, rate, subtype='PCM_16')
    target.mkdir(exist_ok=True)
    for name in ('vocals.wav', 'instrumental.wav'):
        os.replace(folder / name, target / name)
    result = {'engine': engine.ENGINE, 'model': 'UVR-MDX-NET Main', 'duration': len(mix) / rate, 'sampleRate': rate, 'accelerator': model.accelerator, 'adapter': getattr(model, 'adapter', None), 'cached': False}
    temp = target / 'result.tmp'
    temp.write_text(json.dumps(result), 'utf-8')
    os.replace(temp, info)
    # Bound private results to the most recent eight completed songs.
    entries = sorted(CACHE.glob('*/result.json'), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in entries[8:]:
        if old.parent.parent.resolve() == CACHE.resolve() and len(old.parent.name) == 64:
            shutil.rmtree(old.parent)
    emit(stage='ready', progress=100, key=key, result=result)


try:
    main(sys.argv[1])
    if os.environ.get('CADOVELL_UVR_KEEP') == '1' or '--keep' in sys.argv:
        for request in sys.stdin:
            main(request.rstrip('\r\n'))
except Exception as error:
    traceback.print_exc(file=LOG)
    message = str(error) if isinstance(error, ValueError) else 'UVR5 无法处理这段音频，请确认文件可播放后重试。'
    emit(stage='error', error=message)
    sys.exit(1)
