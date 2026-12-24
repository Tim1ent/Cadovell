import {useEffect, useRef, useState} from 'react';
import {musicRequest} from './cloud-music.js';
import {retryRequest} from './request-retry.js';

export function useSavedAudio(tracks, setTracks) {
  const [available, setAvailable] = useState(false);
  const jobs = useRef(new Map());
  const hasTracks = tracks.length > 0;
  useEffect(() => () => {
    jobs.current.forEach(job => job.abort());
    jobs.current.clear();
  }, []);
  useEffect(() => {
    if (import.meta.env?.MODE==='mobile'||!hasTracks) return;
    const controller = new AbortController();
    fetch('/api/music/cache/status', {signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)])})
      .then(async response => response.ok && (await response.json()).available === true)
      .then(value => {if (!controller.signal.aborted) setAvailable(value);})
      .catch(() => {});
    return () => controller.abort();
  }, [hasTracks]);

  useEffect(() => {
    if (!available) return;
    for (const track of tracks) {
      if (!track.provider || track.boundLocal || track.accountLibrary || track.savedAudio ||
          jobs.current.has(track.id) || jobs.current.size >= 2) continue;
      const controller = new AbortController();
      jobs.current.set(track.id, controller);
      setTracks(list => list.map(item => item.id === track.id ? {...item, savedAudio: {stage: 'saving'}} : item));
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240000)]);
      retryRequest(() => musicRequest('cache', {provider: track.provider, remoteId: track.remoteId}, signal), {signal})
        .then(audio => {
          if (!controller.signal.aborted) setTracks(list => list.map(item =>
            item.id === track.id && !item.boundLocal
              ? {...item, savedAudio: {...audio, stage: 'ready'}} : item));
        })
        .catch(error => {
          if (!controller.signal.aborted) setTracks(list => list.map(item =>
            item.id === track.id ? {...item, savedAudio: {stage: 'error', error: error.message}} : item));
        })
        .finally(() => {jobs.current.delete(track.id);});
    }
  }, [available, tracks, setTracks]);
}
