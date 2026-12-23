import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './lyrics.css';
import './nano-native.css';
import { FloatingPlayer } from './FloatingPlayer.jsx';
import { floatingPlayerDimensions } from './floating-player.js';
import { DESKTOP_FLOATING_API, desktopFloatingPost } from './useDesktopFloating.js';

const host = window.chrome?.webview;
const id = location.hash.slice(1);
const drag = () => host.postMessage({ type: 'drag' });
const send = command => { void desktopFloatingPost('command', command, id).catch(() => {}); };

function DesktopFloatingPlayer() {
  const [state, setState] = useState(null);
  const audioRef = useRef(null);
  const orientation = state?.prefs.floatingOrientation;
  const size = state?.prefs.floatingSize;

  useEffect(() => {
    const stream = new EventSource(DESKTOP_FLOATING_API + 'device?id=' + encodeURIComponent(id));
    const close = () => host.postMessage({ type: 'close' });
    const onKeyDown = event => { if (event.key === 'Escape') close(); };
    let snapshot;
    const receive = event => {
      const next = JSON.parse(event.data);
      if (event.type === 'clock' && !snapshot) return;
      snapshot = event.type === 'state' ? next : { ...snapshot, ...next };
      const { time, duration, playing, playbackRate } = snapshot;
      const received = performance.now();
      audioRef.current = {
        get currentTime() {
          const elapsed = playing ? (performance.now() - received) / 1000 * playbackRate : 0;
          return Math.min(duration || Infinity, time + elapsed);
        },
      };
      setState(snapshot);
    };
    stream.addEventListener('state', receive);
    stream.addEventListener('clock', receive);
    stream.onerror = () => { if (stream.readyState === EventSource.CLOSED) close(); };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stream.close();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useLayoutEffect(() => {
    if (orientation === undefined || size === undefined) return;
    host.postMessage({ type: 'layout', ...floatingPlayerDimensions(orientation, size) });
  }, [orientation, size]);

  if (!state) return null;
  return (
    <FloatingPlayer
      {...state}
      lyricProps={{ ...state.lyricProps, audioRef, time: state.time, playing: state.playing }}
      onDrag={drag}
      onSeek={time => send({ type: 'seek', time })}
      onToggle={() => send({ type: 'toggle' })}
      onPrevious={() => send({ type: 'previous' })}
      onNext={() => send({ type: 'next' })}
    />
  );
}

if (host && /^[0-9a-f-]{36}$/i.test(id)) {
  createRoot(document.getElementById('floating-root')).render(<DesktopFloatingPlayer />);
}
