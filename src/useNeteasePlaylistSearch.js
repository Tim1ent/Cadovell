import { useEffect, useMemo, useRef, useState } from 'react';
import { neteaseRequest } from './netease-account.js';

const LAST_OFFSET = 50000;
const normalize = value => (value ?? '').normalize('NFKC').toLowerCase();

export function useNeteasePlaylistSearch(playlist, libraryVersion, query) {
  const terms = useMemo(() => normalize(query).trim().split(/\s+/).filter(Boolean), [query]);
  const searching = terms.length > 0;
  const cache = useRef(null);
  const [index, setIndex] = useState(null);
  const [retry, setRetry] = useState(0);
  const key = playlist ? JSON.stringify([playlist.id, libraryVersion]) : null;

  useEffect(() => {
    if (!playlist) {
      cache.current = null;
      setIndex(null);
      return;
    }
    if (cache.current?.key !== key) {
      cache.current = { key, pages: new Map(), total: playlist.total, source: null };
    }
    const entry = cache.current;
    if (entry.source !== playlist) {
      entry.source = playlist;
      entry.pages.set(playlist.offset, playlist.songs);
      entry.total = playlist.total;
    }
    if (!searching) return;

    const controller = new AbortController();
    const pageSize = playlist.pageSize || 100;
    function publish(loading, error = '') {
      setIndex({ key, pages: [...entry.pages].sort(([a], [b]) => a - b), loading, error });
    }

    async function scan() {
      publish(true);
      try {
        for (let offset = 0; offset < entry.total && offset <= LAST_OFFSET; offset += pageSize) {
          if (entry.pages.has(offset)) continue;
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]);
          const page = await neteaseRequest(`playlists/${playlist.id}?offset=${offset}`, undefined, signal);
          controller.signal.throwIfAborted();
          if (page.offset !== offset || !Array.isArray(page.songs) ||
              !Number.isInteger(page.total) || page.total < 0) throw Error('歌单页读取失败。');
          entry.pages.set(offset, page.songs);
          entry.total = page.total;
          publish(true);
        }
        const truncated = entry.total > Math.floor(LAST_OFFSET / pageSize) * pageSize + pageSize;
        publish(false, truncated ? '歌单超出可读取范围，已显示可搜索的歌曲。' : '');
      } catch {
        if (!controller.signal.aborted) publish(false, '部分歌曲未能读取。');
      }
    }
    void scan();
    return () => controller.abort();
  }, [key, playlist, searching, retry]);

  const current = index?.key === key ? index : null;
  const pages = current?.pages;
  const matches = useMemo(() => {
    if (!playlist || !terms.length) return [];
    const result = new Map();
    for (const [offset, songs] of pages ?? [[playlist.offset, playlist.songs]]) {
      for (const song of songs) {
        const text = normalize(song.title) + ' ' + normalize(song.artist);
        if (!result.has(song.id) && terms.every(term => text.includes(term))) {
          result.set(song.id, { song, offset });
        }
      }
    }
    return [...result.values()];
  }, [playlist, pages, terms]);

  return {
    searching, matches,
    loading: searching && (current?.loading ?? true),
    error: current?.error,
    canRetry: current?.error === '部分歌曲未能读取。',
    retrySearch: () => setRetry(count => count + 1),
  };
}
