// Original metadata/lyrics, attached to pocket's original WAV for real tag parsing tests.
const syncsafe = (n) =>
  Buffer.from([(n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127]);
function frame(id, body) {
  return Buffer.concat([
    Buffer.from(id),
    syncsafe(body.length),
    Buffer.alloc(2),
    body,
  ]);
}
export function taggedWave(
  wave,
  { title = "Paper Lantern", artist = "pocket fixture", lyrics, sylt } = {},
) {
  const frames = [
    frame("TIT2", Buffer.concat([Buffer.from([3]), Buffer.from(title)])),
    frame("TPE1", Buffer.concat([Buffer.from([3]), Buffer.from(artist)])),
  ];
  if (lyrics !== undefined)
    frames.push(
      frame(
        "USLT",
        Buffer.concat([
          Buffer.from([3]),
          Buffer.from("eng"),
          Buffer.from([0]),
          Buffer.from(lyrics),
        ]),
      ),
    );
  if (sylt) {
    const parts = [
      Buffer.from([3]),
      Buffer.from("eng"),
      Buffer.from([2, 1, 0]),
    ];
    for (const item of sylt) {
      const ts = Buffer.alloc(4);
      ts.writeUInt32BE(item.timestamp);
      parts.push(Buffer.from(item.text), Buffer.from([0]), ts);
    }
    frames.push(frame("SYLT", Buffer.concat(parts)));
  }
  const content = Buffer.concat(frames),
    id3 = Buffer.concat([
      Buffer.from([73, 68, 51, 4, 0, 0]),
      syncsafe(content.length),
      content,
    ]);
  const header = Buffer.alloc(8);
  header.write("id3 ");
  header.writeUInt32LE(id3.length, 4);
  const result = Buffer.concat([
    wave,
    header,
    id3,
    ...(id3.length % 2 ? [Buffer.from([0])] : []),
  ]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}
