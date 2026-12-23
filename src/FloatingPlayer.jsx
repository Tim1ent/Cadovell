import { useLayoutEffect, useRef, useState } from 'react';
import { LyricsSurface } from './LyricsSurface.jsx';
import { accentForPaper } from './lyric-emphasis.js';
import { useWheelFeedback } from './useWheelFeedback.js';
import { FLOATING_SHELL, FLOATING_SIZES } from './floating-player.js';
import './floating-player.css';

export function FloatingPlayer({
  prefs, track, lyricProps, hasTrack, playing, isPreview, onDrag,
  time, duration, canSeek, onSeek, onToggle, onPrevious, onNext,
}) {
  const { floatingOrientation, floatingSize, finish } = prefs;
  const landscape = floatingOrientation === 'landscape';
  const stage = useRef(null);
  const wheel = useRef(null);
  useWheelFeedback(wheel, landscape);
  const [scale, setScale] = useState(FLOATING_SIZES[floatingSize]);
  useLayoutEffect(() => {
    const element = stage.current;
    const { width, height } = FLOATING_SHELL;
    const measure = () => setScale(Math.max(
      element.clientWidth / (landscape ? height : width),
      element.clientHeight / (landscape ? width : height),
    ));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [landscape]);

  return (
    <main
      className="app phone-lyrics floating-player"
      aria-label="Cadovell 悬浮播放器"
      data-lyric-font={prefs.lyricsFont}
      style={{
        '--lyrics-paper': prefs.lyricsBackground,
        '--lyrics-ink': prefs.lyricsColor,
        '--lyrics-outline': prefs.lyricsOutlineColor,
        '--chrome-ink': accentForPaper('#343631', prefs.lyricsBackground),
      }}
    >
      <div className="floating-player-stage" ref={stage} onPointerDown={event => {
        if (event.button === 0 && !event.target.closest('button, input, .lyric-fallback-text')) onDrag();
      }}>
        <div
          className={`device-frame ${floatingOrientation}`}
          data-orientation={floatingOrientation}
          data-finish={finish}
          style={{ '--device-scale': scale }}
        >
          <img className="device-skin" src={`/assets/device-${finish}.webp`} alt="" draggable="false" />
          <div className="screen-aperture">
            <div className="lcd-viewport lcd-lyrics">
              {isPreview && <span className="inside-source-badge">试听</span>}
              {hasTrack ? (
                <LyricsSurface
                  key={track.id}
                  {...lyricProps}
                  emptyLabel={track.lyricsStatus === 'untimed' ? '歌词等待同步' : lyricProps.emptyLabel || '暂无歌词'}
                  className="inside-lyrics"
                  alignEdges
                />
              ) : <div className="floating-player-empty">暂无歌曲</div>}
              {hasTrack && (
                <input
                  className="lyric-progress"
                  type="range"
                  aria-label="悬浮窗播放进度"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={Math.min(time, duration || 1)}
                  style={{ '--fill': `${100 * time / (duration || 1)}%` }}
                  disabled={!canSeek}
                  onChange={event => onSeek(Number(event.currentTarget.value))}
                />
              )}
            </div>
          </div>
          <div ref={wheel} className="click-wheel" role="group" aria-label="悬浮窗播放控制" style={{ '--wheel-ring': `url("/assets/wheels/${finish}-ring.png")` }}>
            <span className="wheel-socket" aria-hidden="true" />
            <img className="wheel-face" src={`/assets/wheels/${finish}-ring.png`} alt="" draggable="false" />
            <img className="wheel-cap" src={`/assets/wheels/${finish}-center.png`} alt="" draggable="false" />
            <button className="wheel-previous" aria-label="上一首" disabled={!hasTrack} onClick={onPrevious} />
            <button className="wheel-next" aria-label="下一首" disabled={!hasTrack} onClick={onNext} />
            <button className="wheel-play" aria-label={playing ? '暂停' : '播放'} disabled={!hasTrack} onClick={onToggle} />
            <button className="wheel-center" aria-label={playing ? '暂停当前歌曲' : '播放当前歌曲'} disabled={!hasTrack} onClick={onToggle} />
          </div>
        </div>
      </div>
    </main>
  );
}
