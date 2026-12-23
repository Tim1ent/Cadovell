"""Audio-only bounds and memory scheduling; never assign lyric timestamps."""
import math


def lyric_window(anchors, indices, duration, context=0.2):
    """Return audio bounds for the supplied line anchors, or no usable window."""
    first, last = indices[0], indices[-1]
    if anchors[last] >= duration:
        return None
    start = max(0, anchors[first] - context)
    following = anchors[last+1] if last+1 < len(anchors) else None
    if context>.2:
        following = next((anchor for anchor in anchors[last+1:] if anchor > anchors[last]), None)
    end = min(duration, following + context) if following is not None else duration
    return (start, end) if end > start else None


def initial_alignment_groups(anchors, max_lines=5):
    """Use the same audio window for consecutive lines with a shared timestamp."""
    groups = []
    for index, anchor in enumerate(anchors):
        if groups and anchor == anchors[groups[-1][0]] and len(groups[-1]) < max_lines:
            groups[-1].append(index)
        else:
            groups.append([index])
    return groups


def bounded_repair_groups(groups, anchors, max_lines=5, max_span=36):
    """Keep damaged stretches from turning into a single oversized inference."""
    windows = []
    for group in groups:
        window = []
        for index in group:
            if window and (len(window) >= max_lines or anchors[index] - anchors[window[0]] > max_span):
                windows.append(window)
                window = []
            window.append(index)
        if window:
            windows.append(window)
    return windows


def trim_silent_edges(audio, start, end, padding=1.0):
    """Trim only near-silent outer frames of a long separated vocal recording.

    Internal pauses stay intact. A conservative -60dB relative RMS threshold
    and one second of context protect quiet syllables and reverb. No text-based
    estimate, time scaling or equal-duration word partition is used.
    """
    import numpy as np
    import soundfile as sf
    if end-start <= 40:
        return start, end
    energies=[]
    with sf.SoundFile(audio) as stream:
        rate=stream.samplerate
        first=max(0,round(start*rate));last=min(len(stream),round(end*rate))
        stream.seek(first)
        step=max(1,round(rate*.1))
        remaining=last-first
        while remaining>0:
            samples=stream.read(min(step,remaining),dtype='float32',always_2d=True)
            if not len(samples):break
            energies.append(float(np.sqrt(np.mean(samples.astype(np.float64)**2))))
            remaining-=len(samples)
    if not energies or not all(math.isfinite(e) for e in energies):
        return start,end
    threshold=max(1e-6,max(energies)*.001)
    active=[i for i,e in enumerate(energies) if e>threshold]
    if not active:
        return start,end
    left=max(start,first/rate+active[0]*step/rate-padding)
    right=min(end,first/rate+(active[-1]+1)*step/rate+padding)
    return (left,right) if right>left else (start,end)


def inference_batches(metadata):
    """Bound padded batch memory; long examples run individually, at full rate."""
    short=[item for item in metadata if item[3]<=40]
    return [short[i:i+8] for i in range(0,len(short),8)]+[[item] for item in metadata if item[3]>40]
