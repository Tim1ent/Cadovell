import { useCallback, useEffect, useRef, useState } from 'react';

export const DESKTOP_FLOATING_API = '/api/desktop-floating/';

export async function desktopFloatingPost(action, body = {}, id = '') {
  const url = DESKTOP_FLOATING_API + action + (id ? '?id=' + encodeURIComponent(id) : '');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw Error('悬浮层暂时无法连接');
  return response.json();
}

export function useDesktopFloating(snapshot, onCommand, auto) {
  const [supported, setSupported] = useState(false);
  const [session, setSession] = useState('');
  const [error, setError] = useState('');
  const latest = useRef({ snapshot, onCommand });
  latest.current = { snapshot, onCommand };
  const source = useRef(null);
  const opening = useRef(false);
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    if (import.meta.env?.MODE!=='mobile' && window.top === window && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
      fetch(DESKTOP_FLOATING_API + 'status', { signal: controller.signal })
        .then(response => response.ok ? response.json() : null)
        .then(data => { if (!controller.signal.aborted) setSupported(data?.available === true); })
        .catch(() => {});
    }
    return () => {
      alive.current = false;
      controller.abort();
      source.current?.close();
      source.current = null;
    };
  }, []);

  const open = useCallback(async () => {
    if (!supported || opening.current || source.current) return;
    opening.current = true;
    setError('');
    try {
      const { id } = await desktopFloatingPost('open', latest.current.snapshot());
      if (!alive.current) {
        void desktopFloatingPost('close', {}, id).catch(() => {});
        return;
      }
      const stream = new EventSource(DESKTOP_FLOATING_API + 'source?id=' + id);
      source.current = stream;
      const clear = () => {
        if (source.current !== stream) return;
        stream.close();
        source.current = null;
        setSession('');
      };
      stream.addEventListener('command', event => latest.current.onCommand(JSON.parse(event.data)));
      stream.addEventListener('closed', clear);
      stream.onerror = clear;
      setSession(id);
    } catch {
      if (alive.current) setError('本机悬浮层未能打开，请重试。');
    } finally { opening.current = false; }
  }, [supported]);

  useEffect(() => {
    if (!session) return;
    let busy = false;
    let sentContent = '';
    let sentClock = '';
    const sync = async () => {
      if (busy) return;
      const { time, playing, playbackRate, ...content } = latest.current.snapshot();
      const clock = { time, playing, playbackRate };
      const contentKey = JSON.stringify(content);
      const clockKey = JSON.stringify(clock);
      if (sentContent === contentKey && sentClock === clockKey) return;
      busy = true;
      try {
        await desktopFloatingPost('update', sentContent === contentKey ? clock : { ...content, ...clock }, session);
        sentContent = contentKey;
        sentClock = clockKey;
      } catch {}
      finally { busy = false; }
    };
    void sync();
    const interval = setInterval(sync, 240);
    return () => clearInterval(interval);
  }, [session]);

  useEffect(() => {
    if (!supported || !auto) return;
    const onVisibility = () => {
      if (document.hidden && latest.current.snapshot().playing) void open();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [auto, open, supported]);

  return {
    supported,
    isOpen: !!session,
    error,
    open,
    close: () => desktopFloatingPost('close', {}, session).catch(() => {}),
  };
}
