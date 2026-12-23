"""Headless adapter to UVR5's unchanged MDX inference methods (MIT).

Loading only these AST nodes avoids importing UVR's desktop/Tk and unrelated
Demucs/VR dependencies. The pinned upstream files are verified before execution.
Source: Anjok07/ultimatevocalremovergui @ a5f88453bfb2b38b05a965bcf67727243e0cbf19.
"""
import os
import ast
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE_DIR = Path(os.environ.get('CADOVELL_ENGINE_DIR', ROOT / '.local'))
SOURCE = ENGINE_DIR / 'uvr5-runtime/ultimatevocalremovergui-master'
MODEL = ENGINE_DIR / 'uvr5-models/UVR_MDXNET_Main.onnx'
HASHES = {
    'separate.py': 'd3d1fd3288491895415a8487bb56d0cf75914e0080d1f1cf37aab145c5c576e8',
    'lib_v5/tfc_tdf_v3.py': '12aa778119eb96dd8549df6559122bc91e92352ce8f12f51259ad72a7b91111b',
}
MODEL_HASH = '8289784cda38543ff431add4070662813311a8cccfc0112ca82f76d9dba2b4ca'
ENGINE = 'uvr5-mdx-main-v1'


def checked(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('UVR5 文件校验失败，请修复本机安装。')
    return data


def graphics_adapters():
    # Device IDs in DirectML follow IDXGIFactory::EnumAdapters, including iGPUs.
    import ctypes as c
    from uuid import UUID
    ptr = c.c_void_p
    class Desc(c.Structure):
        _fields_ = [('description', c.c_wchar * 128), ('vendor', c.c_uint), ('device', c.c_uint),
                    ('subsys', c.c_uint), ('revision', c.c_uint), ('vram', c.c_size_t),
                    ('system', c.c_size_t), ('shared', c.c_size_t), ('luid', c.c_longlong), ('flags', c.c_uint)]
    def invoke(obj, slot, *args):
        address = c.cast(obj, c.POINTER(c.POINTER(ptr))).contents[slot]
        return c.WINFUNCTYPE(c.c_long, ptr, *[type(arg) for arg in args])(address)(obj, *args)
    factory = ptr()
    iid = c.create_string_buffer(UUID('770aae78-f26f-4dba-a829-253c83d1b387').bytes_le)
    c.OleDLL('dxgi.dll').CreateDXGIFactory1(iid, c.byref(factory))
    adapters = []
    try:
        for i in range(32):
            adapter = ptr()
            if invoke(factory, 12, c.c_uint(i), c.pointer(adapter)) != 0:
                break
            try:
                info = Desc()
                if invoke(adapter, 10, c.pointer(info)) == 0 and not info.flags & 2:
                    adapters.append((info.vram, i, info.description))
            finally:
                invoke(adapter, 2)
    finally:
        invoke(factory, 2)
    return sorted(adapters, key=lambda x: -x[0])


def load_engine(progress, force_cpu=False):
    import numpy as np
    import torch

    torch.set_num_threads(4)
    checked(MODEL, MODEL_HASH)
    # Limit the adapter to the pinned UVR methods. Avoid constructing a tensor
    # one Python scalar at a time and keep spectral results on the same device.
    class TensorAdapter:
        def __getattr__(self, name):
            return getattr(torch, name)

        @staticmethod
        def tensor(data, **kwargs):
            if isinstance(data, list) and len(data) == 1 and isinstance(data[0], np.ndarray):
                data = data[0][None]
            return torch.as_tensor(data, **kwargs)

    scope = {'torch': TensorAdapter(), 'np': np, 'DEFAULT': 'Default'}
    for filename, classname, methods in (
        ('lib_v5/tfc_tdf_v3.py', 'STFT', None),
        ('separate.py', 'SeperateMDX', {'initialize_model_settings', 'demix', 'run_model'}),
    ):
        tree = ast.parse(checked(SOURCE / filename, HASHES[filename]))
        node = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == classname)
        if methods:
            node.bases = []
            node.body = [n for n in node.body if isinstance(n, ast.FunctionDef) and n.name in methods]
            if {n.name for n in node.body} != methods:
                raise ValueError('UVR5 推理接口不匹配。')
        exec(compile(ast.fix_missing_locations(ast.Module(body=[node], type_ignores=[])), str(SOURCE / filename), 'exec'), scope)
    instance = scope['SeperateMDX']()
    # Original official model metadata: md5-tail 53c4baf4d12c3e6c3831bb8f5b532b93.
    instance.n_fft = 7680
    instance.dim_f = 3072
    instance.mdx_segment_size = 256
    instance.hop = 1024
    instance.overlap_mdx = .25
    instance.mdx_batch_size = 1
    instance.compensate = 1.043
    instance.adjust = 1
    instance.is_pitch_change = False
    instance.is_denoise = True
    instance.is_denoise_model = False
    instance.device = torch.device('cpu')
    instance.accelerator = 'cpu'
    if not force_cpu and torch.cuda.is_available() and torch.cuda.mem_get_info()[0] > 1.2 * 1024**3:
        try:
            # This is UVR5's own ONNX→PyTorch path for GPU execution.
            import onnx
            from onnx2pytorch import ConvertModel
            converted = ConvertModel(onnx.load(str(MODEL))).to('cuda').eval()
            instance.device = torch.device('cuda')
            instance.model_run = lambda spectrum: converted(spectrum).detach()
            instance.accelerator = 'cuda'
        except Exception:
            import traceback
            traceback.print_exc()
            instance.device = torch.device('cpu')
    if instance.accelerator == 'cpu':
        import sys
        directory = os.environ.get('CADOVELL_DML_DIR')
        if directory and Path(directory, 'onnxruntime').is_dir():
            sys.path.insert(0, directory)
        try:
            import onnxruntime as ort
        except (ImportError, OSError):
            if not directory or sys.path[0] != directory:
                raise
            sys.path.pop(0)
            for module in list(sys.modules):
                if module == 'onnxruntime' or module.startswith('onnxruntime.'):
                    del sys.modules[module]
            import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        options.inter_op_num_threads = 1
        session = None
        if not force_cpu and 'DmlExecutionProvider' in ort.get_available_providers():
            options.enable_mem_pattern = False
            options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
            try:
                adapters = graphics_adapters()
            except Exception:
                adapters = [(0, 0, 'Default GPU')]
            for _, index, label in adapters:
                try:
                    candidate = ort.InferenceSession(str(MODEL), sess_options=options,
                        providers=[('DmlExecutionProvider', {'device_id': index}), 'CPUExecutionProvider'])
                    if candidate.get_providers()[0] == 'DmlExecutionProvider':
                        candidate.disable_fallback()
                        session = candidate
                        instance.accelerator = 'directml'
                        instance.adapter = label
                        break
                except Exception:
                    import traceback
                    traceback.print_exc()
        if session is None:
            session = ort.InferenceSession(str(MODEL), sess_options=options, providers=['CPUExecutionProvider'])
        instance.model_run = lambda spectrum: session.run(None, {'input': spectrum.cpu().numpy()})[0]
    instance.chunk_count = 0

    def report(total, is_match_mix=False):
        instance.chunk_count += 1
        progress(min(94, 12 + 82 * instance.chunk_count / max(1, total)))

    instance.running_inference_progress_bar = report
    return instance
