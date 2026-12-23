import { attachTrackLyrics, MAX_LYRIC_TEXT } from "./track-lyrics.js";
export { transferWordTiming } from './lyric-word-matching.js';

const stem = (name) =>
  name
    .replace(/\.[^.]+$/, "")
    .normalize("NFKC")
    .toLowerCase()
    .trim();
export function companionFor(file, audioFiles, files) {
  const lyrics = files.filter((f) => /\.(lrc|txt)$/i.test(f.name));
  const matches = lyrics.filter((f) => stem(f.name) === stem(file.name));
  if (matches.length === 1) return matches[0];
  if (!matches.length && audioFiles.length === 1 && lyrics.length === 1)
    return lyrics[0];
  return null;
}
const stamp = (value) =>
  `${String(Math.floor(value / 60000)).padStart(2, "0")}:${((value % 60000) / 1000).toFixed(3).padStart(6, "0")}`;
export function embeddedLyrics(tags) {
  let plain;
  for (const tag of tags || []) {
    const value = typeof tag === "string" ? { text: tag } : tag;
    if (!value || typeof value !== "object") continue;
    if (value.timeStampFormat === 2 && Array.isArray(value.syncText)) {
      const synced = value.syncText
        .filter(
          (x) =>
            Number.isFinite(x.timestamp) &&
            x.timestamp >= 0 &&
            typeof x.text === "string" &&
            x.text.trim(),
        )
        .slice(0, 20000);
      if (synced.length) {
        const text =
          "[00:00.000]" +
          synced
            .map(
              (x) =>
                `<${stamp(x.timestamp)}>${x.text.replace(/[<>\r\n]/g, " ")} `,
            )
            .join("");
        if (text.length <= MAX_LYRIC_TEXT)
          return {
            format: "lrc",
            text,
            origin: "embedded",
            label: "内嵌同步歌词",
          };
      }
    }
    if (
      typeof value.text === "string" &&
      value.text.trim() &&
      value.text.length <= MAX_LYRIC_TEXT
    ) {
      if (/\[\d+:\d+/.test(value.text))
        return {
          format: "lrc",
          text: value.text,
          origin: "embedded",
          label: "内嵌歌词",
        };
      plain ||= {
        format: "plain",
        text: value.text,
        origin: "embedded",
        label: "内嵌歌词",
      };
    }
  }
  return plain;
}
export async function enrichLocalTrack(file, companion, lookup, readMetadata) {
  let metadata = {};
  try {
    const parse = readMetadata || (await import("music-metadata")).parseBlob;
    metadata = await parse(file, { duration: true });
  } catch {}
  const common = metadata.common || {};
  const filename = file.name.replace(/\.[^.]+$/, "");
  const parts = filename.split(/\s+-\s+/);
  const artist =
    common.artist ||
    common.artists?.[0] ||
    (parts.length === 2 && !/^\d+$/.test(parts[0]) ? parts[0] : "");
  const title =
    common.title ||
    (parts.length === 2 && artist === parts[0] ? parts[1] : filename);
  const duration = Number.isFinite(metadata.format?.duration)
    ? metadata.format.duration
    : 0;
  const patch = {
    title: title.slice(0, 120),
    artist: artist.slice(0, 160) || "Local collection",
    album: (common.album || "My Music").slice(0, 120),
    durationHint: duration,
  };
  const picture = common.picture?.find(({ format, data }) =>
    /^image\/(?:jpe?g|png|webp|gif)$/i.test(format) && data?.length && data.length <= 8_000_000);
  if (picture) patch.embeddedCover = new Blob([picture.data], { type: picture.format });
  // Explicit companion lyrics remain a user-selected reference override.
  if (companion && companion.size <= 1_000_000) {
    try {
      const source={format:'lrc',text:await companion.text(),origin:'sidecar',label:companion.name};
      const parsed=attachTrackLyrics({...patch,lyricsSource:source});
      if(parsed.lyrics)return {...patch,...parsed,platformLyricsChecked:true};
    }catch{}
  }
  const embedded=embeddedLyrics(common.lyrics);
  if(embedded){
    const parsed=attachTrackLyrics({...patch,lyricsSource:embedded})
    if(parsed.lyrics?.granularity==='word')return {...patch,...parsed,platformLyricsChecked:true}
  }
  if (artist && lookup) {
    try {
      const remote=await lookup({title:patch.title,artist:patch.artist,album:common.album || '',duration});
      const parsed=attachTrackLyrics({...patch,...remote});
      if(parsed.lyrics || parsed.lyricsStatus==='instrumental')return {...patch,...parsed,platformLyricsChecked:true};
    }catch{}
  }
  const source=embeddedLyrics(common.lyrics);
  return {...patch,...attachTrackLyrics({...patch,lyricsSource:source,lyricsStatus:'unavailable'}),platformLyricsChecked:true};
}

export async function withConcurrency(items, callback, limit = 3) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await callback(items[i], i);
      }
    }),
  );
}
