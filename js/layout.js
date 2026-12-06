export const STRATEGIES = ['crop', 'keep-top'];
export const REFERENCES = ['dominant', 'first'];
export const ANCHORS = ['bottom', 'center'];
export const FILLS = ['blur', 'stretch', 'mirror', 'none'];
export const DEFAULT_OPTIONS = {
  strategy: 'crop',
  reference: 'dominant',
  anchor: 'bottom',
  tolerance: 0,
  bottomMargin: 0.15,
  customHeight: false,
  topRatio: 0.5,
};

export function boundaries(preset) {
  return [preset.xStart, ...preset.splits, preset.xEnd];
}

export function charCount(preset) {
  return preset.splits.length + 1;
}

export function isSkipped(preset, index) {
  return Array.isArray(preset.skip) && preset.skip.includes(index);
}

export function isUsable(preset, index) {
  return Number.isInteger(index) && index >= 0 && index < charCount(preset) && !isSkipped(preset, index);
}

export function usableIndices(preset) {
  const out = [];
  for (let i = 0; i < charCount(preset); i++) if (!isSkipped(preset, i)) out.push(i);
  return out;
}

export function charRect(preset, index) {
  const b = boundaries(preset);
  const x0 = b[index] * preset.w;
  const x1 = b[index + 1] * preset.w;
  const y0 = preset.textTop * preset.h;
  const y1 = preset.textBottom * preset.h;
  return { sx: x0, sy: y0, sw: x1 - x0, sh: y1 - y0 };
}

export function buildSegments(sequence, presetsById, edges = {}) {
  const valid = sequence.filter((item) => {
    const p = presetsById.get(item.presetId);
    return p && isUsable(p, item.index);
  });
  const last = valid.length - 1;
  return valid.map((item, pos) => {
    const p = presetsById.get(item.presetId);
    const b = boundaries(p);
    const usable = usableIndices(p);
    const prev = valid[pos - 1];
    const joinsPrev = prev && prev.presetId === item.presetId
      && usable[usable.indexOf(prev.index) + 1] === item.index;
    let x0 = (joinsPrev ? b[prev.index + 1] : b[item.index]) * p.w;
    let x1 = b[item.index + 1] * p.w;
    if (pos === 0 && item.index === usable[0] && edges.lead) x0 = 0;
    if (pos === last && item.index === usable[usable.length - 1] && edges.trail) x1 = p.w;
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

export function scaleFor(textHeight, refHeight, tolerance) {
  const t = Math.max(0, tolerance ?? 0);
  const lo = (refHeight * (1 - t)) / textHeight;
  const hi = (refHeight * (1 + t)) / textHeight;
  if (t === 0) return refHeight / textHeight;
  return Math.min(hi, Math.max(lo, 1));
}

export function computeLayout(segments, options = {}) {
  const { strategy, reference, anchor, tolerance, bottomMargin, customHeight, topRatio } = { ...DEFAULT_OPTIONS, ...options };
  if (segments.length === 0) {
    return { width: 0, height: 0, minHeight: 0, maxHeight: 0, refPresetId: null, strips: [] };
  }
  const ref = referenceHeight(segments, reference);
  const scaled = segments.map((s) => {
    const scale = scaleFor(s.bottom - s.top, ref.height, tolerance);
    const line = anchor === 'center' ? (s.top + s.bottom) / 2 : s.bottom;
    return {
      scale,
      above: line * scale,
      below: (s.h - line) * scale,
    };
  });
  const aboves = scaled.map((s) => s.above);
  const minAbove = Math.min(...aboves);
  const maxAbove = Math.max(...aboves);
  const t = Math.min(1, Math.max(0, Number(topRatio) || 0));
  let above = strategy === 'crop' ? minAbove : maxAbove;
  if (customHeight) above = minAbove + (maxAbove - minAbove) * t;
  const roomBelow = Math.min(...scaled.map((s) => s.below));
  const textBottomGap = anchor === 'center' ? ref.height / 2 : 0;
  const below = typeof bottomMargin === 'number'
    ? Math.min(roomBelow, textBottomGap + bottomMargin * ref.height)
    : roomBelow;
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
    minHeight: Math.max(1, Math.round(minAbove + below)),
    maxHeight: Math.max(1, Math.round(maxAbove + below)),
    refPresetId: ref.presetId,
    strips,
  };
}
