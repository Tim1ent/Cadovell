export function analysisErrorMessage(error) {
  const message=error?.message || '未知原因';
  if (error?.code === 'AUDIO_READ_FAILED') return '当前音频已失效或不允许读取。请重新导入可播放的本地音频，歌词会自动处理。';
  if (error?.name === 'EncodingError' || /decod|unsupported.*audio/i.test(message)) return '浏览器无法解码这份音频，需要可播放的 MP3、WAV 或 M4A 文件。';
  if (/fetch|download|network|locate|unavailable|暂时不可用/i.test(message)) return '音频或模型资源读取失败，请检查网络；本地音频需保持在当前页面中。';
  return message.replace(/https?:\/\/\S+/g,'模型资源').slice(0,180);
}
