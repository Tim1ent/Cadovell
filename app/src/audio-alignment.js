// CTC Viterbi alignment uses acoustic probabilities, never interpolated line times.
export function alignmentTranscript(words) {
  if (!words?.length) throw new Error("请先为这首歌导入歌词。");
  const reference = words.map((word) => {
    const token = word.text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[’‘]/g, "'").toUpperCase().replace(/[^A-Z']/g, "");
    if (/[^\p{Script=Latin}\p{N}\p{P}\p{Z}\p{M}]/u.test(word.text) || !token)
      throw new Error("当前本机模型支持英文歌词，请使用英文歌词进行对齐。");
    return { ...word, token };
  });
  if (reference.some((word) => /\d/.test(word.text)))
    throw new Error("请把歌词中的数字改成英文单词后再对齐。");
  return reference;
}
export function checkAlignmentCapacity(duration, words) {
  const chars = alignmentTranscript(words).reduce((n, word) => n + word.token.length + 1, 0);
  if (duration > 600 || (chars * 2 + 1) * Math.ceil(duration * 50) > 120_000_000)
    throw new Error("这首歌超出本机对齐的内存范围，请使用较短的音频与对应歌词。");
}
export function ctcAlign(logits, frames, vocabSize, vocabulary, words, times) {
  const reference = alignmentTranscript(words);
  const blank = vocabulary['<pad>'];
  const tokens = [], owners = [];
  for (let i = 0; i < reference.length; i++) {
    if (i) { tokens.push(vocabulary['|']); owners.push(-1); }
    for (const character of reference[i].token) {
      const id = vocabulary[character];
      if (!Number.isInteger(id)) throw new Error("模型不支持歌词里的某个字符。");
      tokens.push(id); owners.push(i);
    }
  }
  const states = tokens.length * 2 + 1;
  if (!Number.isInteger(blank) || !Number.isInteger(vocabulary['|']) ||
      logits.length !== frames * vocabSize || times.length !== frames || frames < tokens.length)
    throw new Error("音频太短或歌词与音频长度不匹配。");
  if (states * frames > 120_000_000)
    throw new Error("这首歌超出本机对齐的内存范围，请使用较短的音频与对应歌词。");
  // Retain only two score rows; one byte per state stores the backtrace.
  const path = new Uint8Array(states * frames);
  let previous = new Float32Array(states).fill(-Infinity);
  let next = new Float32Array(states);
  const emissions = new Float32Array(logits.length);
  for (let t = 0; t < frames; t++) {
    const base = t * vocabSize;
    let max = -Infinity, total = 0;
    for (let k = 0; k < vocabSize; k++) max = Math.max(max, logits[base + k]);
    for (let k = 0; k < vocabSize; k++) total += Math.exp(logits[base + k] - max);
    const normalizer = max + Math.log(total);
    for (let k = 0; k < vocabSize; k++) emissions[base + k] = logits[base + k] - normalizer;
    if (!t) {
      previous[0] = emissions[base + blank];
      previous[1] = emissions[base + tokens[0]];
      continue;
    }
    next.fill(-Infinity);
    for (let s = 0; s < states; s++) {
      let score = previous[s], step = 0;
      if (s > 0 && previous[s - 1] > score) { score = previous[s - 1]; step = 1; }
      if (s > 1 && s % 2 && tokens[(s - 1) / 2] !== tokens[(s - 3) / 2] && previous[s - 2] > score) {
        score = previous[s - 2]; step = 2;
      }
      next[s] = score + emissions[base + (s % 2 ? tokens[(s - 1) / 2] : blank)];
      path[t * states + s] = step;
    }
    [previous, next] = [next, previous];
  }
  let state = previous[states - 1] > previous[states - 2] ? states - 1 : states - 2;
  if (!Number.isFinite(previous[state])) throw new Error("歌词与音频无法对齐，请检查是否是同一版本。");
  const result = reference.map((word) => ({ text: word.text, breakBefore: word.breakBefore, time: Infinity, end: 0, score: 0, count: 0 }));
  for (let t = frames - 1; t >= 0; t--) {
    if (state % 2) {
      const token = (state - 1) / 2, owner = owners[token];
      if (owner >= 0) {
        const word = result[owner];
        word.time = Math.min(word.time, times[t]);
        word.end = Math.max(word.end, times[t]);
        word.score += Math.exp(emissions[t * vocabSize + tokens[token]]);
        word.count++;
      }
    }
    state -= path[t * states + state];
  }
  if (result.some((word) => !Number.isFinite(word.time) || !word.count))
    throw new Error("有歌词未在音频中找到，请检查是否缺少或多出段落。");
  const aligned = result.map(({ count, score, ...word }) => ({ ...word, confidence: score / count }));
  const confidence = aligned.reduce((n, word) => n + word.confidence, 0) / aligned.length;
  const weakWords = aligned.filter((word) => word.confidence < 0.15).length;
  if (confidence < 0.2 || weakWords / aligned.length > 0.35)
    throw new Error("人声匹配度不足，保留原歌词时间。请检查歌词版本，或使用更清晰的人声音频。");
  return { words: aligned, confidence, weakWords };
}
export function alignedSource(result,referenceSource) {
  const original=referenceSource?.referenceSource || referenceSource;
  if(result.method==='tifa-native-v1'){
    return {format:'json',origin:'aligned',engine:result.method,timingVersion:2,
      label:`${original?.label || '原歌词'} · TIFA逐词试用${result.unresolvedWords?`（${result.unresolvedWords}词待复核）`:''}`,
      text:JSON.stringify({words:result.words.map(w=>[w.text,w.time,w.end,!!w.breakBefore,w.spaceBefore]),experimental:true}),
      ...(original?{referenceSource:original}:{})};
  }
  return {format:'json',origin:'aligned',engine:'browser-multilingual-v1',timingVersion:2,
    label:(original?.label || '原歌词')+' · 本机逐词对齐',
    text:JSON.stringify({words:result.words.map(w=>[w.text,Math.round(w.time*1000)/1000,w.end,!!w.breakBefore,w.spaceBefore])}),
    ...(original?{referenceSource:original}:{})};
}
