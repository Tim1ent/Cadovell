// Guest playback URLs are transient and must never enter saved collections.
export function freshPreparedAudio(track, now = Date.now()) {
  if (track.savedAudio?.stage === 'ready' && track.savedAudio.status === 'ready') return track.savedAudio;
  const audio = track.preparedAudio;
  if (audio?.src && ['ready', 'preview'].includes(audio.status) && (audio.persistent || audio.expiresAt > now)) return audio;
  return null;
}
