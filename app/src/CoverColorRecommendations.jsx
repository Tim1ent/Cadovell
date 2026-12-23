import { useEffect, useState, useMemo } from 'react';
import { readCoverPalette, lyricPalette } from './cover-colors.js';

export function CoverColorRecommendations({ cover, background, foreground, onApply }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!cover) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
    readCoverPalette(cover, signal)
      .then(colors => {
        if (!controller.signal.aborted) setResult({ cover, ...colors });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ cover, colors: [] });
      });
    return () => controller.abort();
  }, [cover]);

  const current = result?.cover === cover ? result : null;
  const ink=useMemo(()=>current?.colors.length ? lyricPalette(current.ink,background,current.colors[0]):[],[current,background]);
  if (!current?.colors.length) {
    return <div className="lyric-cover-background">
      <span>封面推荐</span>
      <span role="status">{!cover ? '暂无专辑封面' : current ? '无法读取封面颜色' : '正在识别…'}</span>
    </div>;
  }
  return (
    <div className="lyric-cover-palettes">
      {[
        { field: 'lyricsBackground', label: '背景色', value: background },
        { field: 'lyricsColor', label: '歌词色', value: foreground },
      ].map(({ field, label, value }) => (
        <div className="lyric-cover-background" key={field}>
          <span>封面推荐{label}</span>
          <div className="lyric-cover-colors" role="group" aria-label={`封面推荐${label}`}>
            {(field==='lyricsColor'?ink:current.colors).map(color => (
              <button type="button" key={color} aria-label={`应用封面推荐${label} ${color}`}
                aria-pressed={value === color} onClick={() => onApply(field, color)}>
                <span style={{ background: color }} aria-hidden="true" />
                {color.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
