const FILES = new Set(['config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'vocab.json', 'special_tokens_map.json', 'onnx/model_quantized.onnx']);
const WHISPER_FILES = new Set(['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','preprocessor_config.json','vocab.json','special_tokens_map.json','normalizer.json','merges.txt','added_tokens.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']);
// Same-origin, read-only model delivery. This route never accepts audio/lyrics.
export async function handleModelRequest(request, fetcher = fetch) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/alignment-model/')) return null;
  if (request.method !== 'GET') return new Response('Method not allowed', { status:405 });
  const match = path.match(/^\/api\/alignment-model\/(official|mirror)\/(Xenova\/wav2vec2-base-960h|onnx-community\/whisper-(?:tiny|base)_timestamped)\/resolve\/main\/(.+)$/);
  if (!match || !(match[2].startsWith('Xenova/')?FILES:WHISPER_FILES).has(match[3])) return new Response('Not found', { status:404 });
  const host = match[1] === 'official' ? 'https://huggingface.co' : 'https://hf-mirror.com';
  try {
    const response = await fetcher(`${host}/${match[2]}/resolve/main/${match[3]}`, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(match[3].endsWith('.onnx') ? 240000 : 20000)]),
    });
    if (!response.ok) { await response.body?.cancel(); return new Response('Model download unavailable', { status:502 }); }
    const headers = new Headers({ 'Content-Type': match[3].endsWith('.json') ? 'application/json' : 'application/octet-stream', 'Cache-Control':'public, max-age=86400', 'X-Content-Type-Options':'nosniff' });
    if (response.headers.has('content-length') && !response.headers.has('content-encoding')) headers.set('Content-Length', response.headers.get('content-length'));
    return new Response(response.body, { headers });
  } catch { return new Response('Model download timed out', { status:502 }); }
}
