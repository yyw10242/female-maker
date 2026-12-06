export const STRATEGIES = ['keep-top', 'crop'];
export const REFERENCES = ['dominant', 'first'];
export const FILLS = ['blur', 'stretch', 'mirror', 'none'];

export function boundaries(preset) {
  return [preset.xStart, ...preset.splits, preset.xEnd];
}

export function charCount(preset) {
  return preset.splits.length + 1;
}

export function charRect(preset, index) {
  const b = boundaries(preset);
  const x0 = b[index] * preset.w;
  const x1 = b[index + 1] * preset.w;
  const y0 = preset.textTop * preset.h;
  const y1 = preset.textBottom * preset.h;
  return { sx: x0, sy: y0, sw: x1 - x0, sh: y1 - y0 };
}

export function buildSegments(sequence, presetsById) {
  const valid = sequence.filter((item) => {
    const p = presetsById.get(item.presetId);
    return p && item.index >= 0 && item.index < charCount(p);
  });
  const last = valid.length - 1;
  return valid.map((item, pos) => {
    const p = presetsById.get(item.presetId);
    const b = boundaries(p);
    let x0 = b[item.index] * p.w;
    let x1 = b[item.index + 1] * p.w;
    if (pos === 0 && item.index === 0 && p.edgeLead) x0 = 0;
    if (pos === last && item.index === charCount(p) - 1 && p.edgeTrail) x1 = p.w;
    return {
      presetId: p.id,
      index: item.index,
      w: p.w,
      h: p.h,
      x0,
      x1,
      top: p.textTop * p.h,
      bottom: p.textBottom * p.h,
    };
  });
}

function referenceHeight(segments, reference) {
  if (reference === 'first') {
    const s = segments[0];
    return { height: s.bottom - s.top, presetId: s.presetId };
  }
  const weights = new Map();
  for (const s of segments) {
    const th = s.bottom - s.top;
    const prev = weights.get(s.presetId);
    const add = (s.x1 - s.x0) / th;
    if (prev) prev.weight += add;
    else weights.set(s.presetId, { weight: add, height: th });
  }
  let best = null;
  for (const [presetId, v] of weights) {
    if (!best || v.weight > best.weight + 1e-9) best = { presetId, ...v };
  }
  return { height: best.height, presetId: best.presetId };
}

export function computeLayout(segments, options = {}) {
  const strategy = options.strategy ?? 'keep-top';
  const reference = options.reference ?? 'dominant';
  if (segments.length === 0) {
    return { width: 0, height: 0, refPresetId: null, strips: [] };
  }
  const ref = referenceHeight(segments, reference);
  const scaled = segments.map((s) => {
    const scale = ref.height / (s.bottom - s.top);
    const center = ((s.top + s.bottom) / 2) * scale;
    return {
      scale,
      above: center,
      below: s.h * scale - center,
    };
  });
  const aboves = scaled.map((s) => s.above);
  const above = strategy === 'crop' ? Math.min(...aboves) : Math.max(...aboves);
  const below = Math.min(...scaled.map((s) => s.below));
  const height = Math.max(1, Math.round(above + below));

  let pos = 0;
  const strips = segments.map((seg, i) => {
    const { scale } = scaled[i];
    const sw = seg.x1 - seg.x0;
    const start = Math.round(pos);
    pos += sw * scale;
    const end = Math.round(pos);
    const dy = above - scaled[i].above;
    return {
      presetId: seg.presetId,
      index: seg.index,
      sx: seg.x0,
      sw,
      sh: seg.h,
      scale,
      dx: start,
      dw: Math.max(1, end - start),
      dy,
      dh: seg.h * scale,
      gap: Math.max(0, dy),
    };
  });
  return {
    width: Math.round(pos),
    height,
    refPresetId: ref.presetId,
    strips,
  };
}
