export const INITIAL_TRACKS = [
  {
    id: "quiet-water",
    title: "Quiet Water",
    album: "Quiet Water",
    artist: "Northbound",
    cover: "/assets/cover-ocean.webp",
    src: "/audio/ambient-2.wav",
  },
  {
    id: "negative-space",
    title: "Negative Space",
    album: "Negative Space",
    artist: "Soft Focus",
    cover: "/assets/cover-mono.webp",
    src: "/audio/ambient-2.wav",
  },
  {
    id: "blue-hour",
    title: "Blue Hour",
    album: "Blue Hour",
    artist: "Low Tide",
    cover: "/assets/blue-hour.webp",
    src: "/audio/ambient-0.wav",
  },
  {
    id: "afterimage",
    title: "Afterimage",
    album: "Afterimage",
    artist: "The Satellites",
    cover: "/assets/afterimage.webp",
    src: "/audio/ambient-1.wav",
  },
  {
    id: "field-notes",
    title: "Field Notes",
    album: "Field Notes",
    artist: "Sunday Service",
    cover: "/assets/cover-meadow.webp",
    src: "/audio/ambient-1.wav",
  },
  {
    id: "last-train",
    title: "Last Train Home",
    album: "Last Train Home",
    artist: "Night Assembly",
    cover: "/assets/cover-city.webp",
    src: "/audio/ambient-0.wav",
  },
];
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export function wheelAngleDelta(previous, next) {
  let d = next - previous;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function formatTime(value) {
  const s = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
