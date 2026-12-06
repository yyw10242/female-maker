import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSegments, computeLayout, charRect, charCount, scaleFor, usableIndices } from '../js/layout.js';

const A = {
  id: 'a', w: 1000, h: 750,
  textTop: 0.84, textBottom: 0.94,
  xStart: 0.07, xEnd: 0.94, splits: [0.16, 0.25, 0.34],
};
const B = {
  id: 'b', w: 515, h: 388,
  textTop: 0.8, textBottom: 0.93,
  xStart: 0.12, xEnd: 0.88, splits: [0.3, 0.5],
};
const presets = new Map([[A.id, A], [B.id, B]]);
const EDGES = { lead: true, trail: true };

test('charRect returns source pixels of one character', () => {
  const r = charRect(A, 1);
  assert.equal(Math.round(r.sx), 160);
  assert.equal(Math.round(r.sw), 90);
  assert.equal(Math.round(r.sy), 630);
  assert.equal(Math.round(r.sh), 75);
  assert.equal(charCount(A), 4);
});

test('single preset in original order reproduces the original size', () => {
  const seq = [0, 1, 2, 3].map((index) => ({ presetId: 'a', index }));
  for (const strategy of ['keep-top', 'crop']) {
    const l = computeLayout(buildSegments(seq, presets, EDGES), { strategy, bottomMargin: null });
    assert.equal(l.width, 1000);
    assert.equal(l.height, 750);
    for (const s of l.strips) {
      assert.equal(s.scale, 1);
      assert.equal(s.dy, 0);
    }
  }
});

test('edge margins apply only at the first and last output position', () => {
  const seq = [{ presetId: 'a', index: 1 }, { presetId: 'a', index: 0 }, { presetId: 'a', index: 3 }];
  const segs = buildSegments(seq, presets, EDGES);
  assert.equal(Math.round(segs[1].x0), 70);
  assert.equal(segs[2].x1, 1000);
  const lead = buildSegments([{ presetId: 'a', index: 0 }], presets, EDGES);
  assert.equal(lead[0].x0, 0);
});

test('edge margins stay off when the option is off', () => {
  const segs = buildSegments([{ presetId: 'b', index: 0 }, { presetId: 'b', index: 2 }], presets, { lead: false, trail: false });
  assert.equal(Math.round(segs[0].x0), Math.round(0.12 * 515));
  assert.equal(Math.round(segs[1].x1), Math.round(0.88 * 515));
});

test('text height becomes equal after scaling', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }, { presetId: 'a', index: 2 }];
  const segs = buildSegments(seq, presets);
  const l = computeLayout(segs, { reference: 'dominant', tolerance: 0 });
  assert.equal(l.refPresetId, 'a');
  const heights = segs.map((s, i) => (s.bottom - s.top) * l.strips[i].scale);
  for (const h of heights) assert.ok(Math.abs(h - heights[0]) < 1e-9);
});

test('center anchor aligns text centers on one line', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }];
  const segs = buildSegments(seq, presets);
  for (const strategy of ['keep-top', 'crop']) {
    const l = computeLayout(segs, { strategy, anchor: 'center' });
    const centers = segs.map((s, i) => l.strips[i].dy + ((s.top + s.bottom) / 2) * l.strips[i].scale);
    assert.ok(Math.abs(centers[0] - centers[1]) < 1e-9);
  }
});

test('no strip leaves an empty area at the bottom', () => {
  const seq = [{ presetId: 'b', index: 0 }, { presetId: 'a', index: 1 }, { presetId: 'b', index: 2 }];
  for (const strategy of ['keep-top', 'crop']) {
    const l = computeLayout(buildSegments(seq, presets), { strategy });
    for (const s of l.strips) assert.ok(s.dy + s.dh >= l.height - 0.5);
  }
});

test('crop strategy leaves no gap at the top', () => {
  const seq = [{ presetId: 'b', index: 0 }, { presetId: 'a', index: 1 }];
  const l = computeLayout(buildSegments(seq, presets), { strategy: 'crop' });
  for (const s of l.strips) {
    assert.ok(s.dy <= 1e-9);
    assert.equal(s.gap, 0);
  }
});

test('keep-top strategy keeps the tallest top and reports gaps', () => {
  const seq = [{ presetId: 'b', index: 0 }, { presetId: 'a', index: 1 }];
  const l = computeLayout(buildSegments(seq, presets), { strategy: 'keep-top' });
  assert.ok(l.strips.some((s) => s.dy === 0));
  for (const s of l.strips) assert.ok(s.dy >= 0);
  const crop = computeLayout(buildSegments(seq, presets), { strategy: 'crop' });
  assert.ok(l.height >= crop.height);
});

test('reference first uses the first strip text height', () => {
  const seq = [{ presetId: 'b', index: 0 }, { presetId: 'a', index: 1 }, { presetId: 'a', index: 2 }];
  const l = computeLayout(buildSegments(seq, presets), { reference: 'first', tolerance: 0 });
  assert.equal(l.refPresetId, 'b');
  assert.equal(l.strips[0].scale, 1);
  const d = computeLayout(buildSegments(seq, presets), { reference: 'dominant' });
  assert.equal(d.refPresetId, 'a');
});

test('strips touch without gaps or overlaps', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }, { presetId: 'a', index: 2 }, { presetId: 'b', index: 0 }];
  const l = computeLayout(buildSegments(seq, presets));
  for (let i = 1; i < l.strips.length; i++) {
    assert.equal(l.strips[i].dx, l.strips[i - 1].dx + l.strips[i - 1].dw);
  }
  const lastStrip = l.strips[l.strips.length - 1];
  assert.equal(lastStrip.dx + lastStrip.dw, l.width);
});

test('invalid items are skipped', () => {
  const segs = buildSegments([{ presetId: 'x', index: 0 }, { presetId: 'a', index: 9 }, { presetId: 'a', index: 1 }], presets);
  assert.equal(segs.length, 1);
  assert.deepEqual(computeLayout([]).strips, []);
});

test('default options crop the top and align the text bottom line', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }, { presetId: 'a', index: 2 }];
  const segs = buildSegments(seq, presets);
  const l = computeLayout(segs);
  const bottoms = segs.map((s, i) => l.strips[i].dy + s.bottom * l.strips[i].scale);
  for (const b of bottoms) assert.ok(Math.abs(b - bottoms[0]) < 1e-9);
  for (const s of l.strips) assert.ok(s.dy <= 1e-9);
});

test('bottom margin is capped by a ratio of the text height', () => {
  const seq = [0, 1, 2, 3].map((index) => ({ presetId: 'a', index }));
  const l = computeLayout(buildSegments(seq, presets), { bottomMargin: 0.3 });
  assert.equal(l.height, Math.round(705 + 75 * 0.3));
  const d = computeLayout(buildSegments(seq, presets));
  assert.equal(d.height, Math.round(705 + 75 * 0.15));
  const loose = computeLayout(buildSegments(seq, presets), { bottomMargin: 2 });
  assert.equal(loose.height, 750);
});

test('tolerance keeps native size inside the range and clamps outside it', () => {
  assert.equal(scaleFor(70, 75, 0.15), 1);
  assert.equal(scaleFor(80, 75, 0.15), 1);
  assert.ok(Math.abs(scaleFor(55, 75, 0.15) * 55 - 75 * 0.85) < 1e-9);
  assert.ok(Math.abs(scaleFor(100, 75, 0.15) * 100 - 75 * 1.15) < 1e-9);
  assert.equal(scaleFor(55, 75, 0), 75 / 55);
});

test('text heights stay within the tolerance of the reference', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }, { presetId: 'a', index: 2 }];
  const segs = buildSegments(seq, presets);
  const l = computeLayout(segs, { tolerance: 0.15 });
  for (let i = 0; i < segs.length; i++) {
    const th = (segs[i].bottom - segs[i].top) * l.strips[i].scale;
    assert.ok(th >= 75 * 0.85 - 1e-9 && th <= 75 * 1.15 + 1e-9);
  }
  assert.equal(l.strips[0].scale, 1);
});

test('skipped columns are not usable and edge margins move to the nearest usable column', () => {
  const C = { ...A, id: 'c', skip: [0, 3] };
  const map = new Map([[C.id, C]]);
  assert.deepEqual(usableIndices(C), [1, 2]);
  const segs = buildSegments([{ presetId: 'c', index: 0 }, { presetId: 'c', index: 1 }, { presetId: 'c', index: 2 }, { presetId: 'c', index: 3 }], map, EDGES);
  assert.deepEqual(segs.map((s) => s.index), [1, 2]);
  assert.equal(segs[0].x0, 0);
  assert.equal(segs[1].x1, 1000);
});

test('skipped columns between neighbours from the same preset are kept', () => {
  const C = { ...A, id: 'c', skip: [1] };
  const map = new Map([[C.id, C], [B.id, B]]);
  const joined = buildSegments([{ presetId: 'c', index: 0 }, { presetId: 'c', index: 2 }], map);
  assert.equal(Math.round(joined[1].x0), 160);
  const apart = buildSegments([{ presetId: 'c', index: 2 }, { presetId: 'c', index: 0 }], map);
  assert.equal(Math.round(apart[1].x0), 70);
  const other = buildSegments([{ presetId: 'c', index: 0 }, { presetId: 'b', index: 0 }, { presetId: 'c', index: 2 }], map);
  assert.equal(Math.round(other[2].x0), 250);
});

test('custom height moves between the cropped and the full top', () => {
  const seq = [{ presetId: 'b', index: 0 }, { presetId: 'a', index: 1 }];
  const segs = buildSegments(seq, presets);
  const lo = computeLayout(segs, { customHeight: true, topRatio: 0 });
  const hi = computeLayout(segs, { customHeight: true, topRatio: 1 });
  const mid = computeLayout(segs, { customHeight: true, topRatio: 0.5 });
  const auto = computeLayout(segs);
  assert.equal(lo.height, auto.height);
  assert.equal(lo.height, lo.minHeight);
  assert.equal(hi.height, hi.maxHeight);
  assert.ok(lo.height < mid.height && mid.height < hi.height);
  for (const s of lo.strips) assert.equal(s.gap, 0);
  assert.ok(hi.strips.some((s) => s.gap > 0));
  const bottomLo = lo.strips.map((s, i) => lo.height - (s.dy + segs[i].bottom * s.scale));
  const bottomHi = hi.strips.map((s, i) => hi.height - (s.dy + segs[i].bottom * s.scale));
  assert.ok(Math.abs(bottomLo[0] - bottomHi[0]) < 1);
});
