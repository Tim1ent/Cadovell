import { clamp } from "./player.js";

// The short envelopes keep the wheel audible without masking the music.
export function scheduleWheelSound(
  ctx,
  kind = "classic",
  volume = 0.45,
  when = ctx.currentTime,
) {
  const level = clamp(volume, 0, 1) * 0.12,
    nodes = [];
  if (!level) return nodes;
  function voice(
    type,
    frequency,
    seconds,
    strength = 1,
    delay = 0,
    endFrequency = frequency,
  ) {
    const source = ctx.createOscillator(),
      gain = ctx.createGain(),
      start = when + delay;
    source.type = type;
    source.frequency.setValueAtTime(frequency, start);
    if (endFrequency !== frequency)
      source.frequency.exponentialRampToValueAtTime(
        endFrequency,
        start + seconds,
      );
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level * strength, start + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.00001, start + seconds);
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(start);
    source.stop(start + seconds + 0.002);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    nodes.push(source);
  }
  if (kind === "soft") voice("sine", 850, 0.034, 0.8, 0, 420);
  else if (kind === "wood") {
    voice("sine", 670, 0.035, 0.85, 0, 260);
    const length = Math.ceil(ctx.sampleRate * 0.021),
      buffer = ctx.createBuffer(1, length, ctx.sampleRate),
      data = buffer.getChannelData(0);
    let seed = 7123;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      data[i] = (seed / 2147483648) * Math.exp(-i / (ctx.sampleRate * 0.0045));
    }
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = 1900;
    filter.Q.value = 0.8;
    gain.gain.value = level * 0.7;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(when);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    nodes.push(source);
  } else if (kind === "digital") {
    voice("sine", 2400, 0.024, 0.75);
    voice("sine", 3600, 0.023, 0.4, 0.004);
  } else {
    voice("triangle", 2200, 0.014, 1, 0, 1300);
    voice("sine", 4100, 0.007, 0.25);
  }
  return nodes;
}

export class WheelSoundEngine {
  context = null;
  previews = [];
  lastTick = -Infinity;
  getContext() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return null;
    if (!this.context || this.context.state === "closed")
      this.context = new Context();
    if (this.context.state === "suspended")
      this.context.resume().catch(() => {});
    return this.context;
  }
  tick(kind, volume) {
    try {
      const ctx = this.getContext();
      if (!ctx || ctx.currentTime - this.lastTick < 0.018) return;
      this.lastTick = ctx.currentTime;
      scheduleWheelSound(ctx, kind, volume);
    } catch {}
  }
  preview(kind, volume) {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      this.previews.forEach((source) => {
        try {
          source.stop();
        } catch {}
      });
      this.previews = [];
      for (let i = 0; i < 3; i++)
        this.previews.push(
          ...scheduleWheelSound(ctx, kind, volume, ctx.currentTime + i * 0.12),
        );
    } catch {}
  }
  dispose() {
    this.previews = [];
    this.context?.close().catch(() => {});
    this.context = null;
    this.lastTick = -Infinity;
  }
}
