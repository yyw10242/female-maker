import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSegments, computeLayout, charRect, charCount } from '../js/layout.js';

const A = {
  id: 'a', w: 1000, h: 750,
  textTop: 0.84, textBottom: 0.94,
  xStart: 0.07, xEnd: 0.94, splits: [0.16, 0.25, 0.34],
  edgeLead: true, edgeTrail: true,
};
const B = {
  id: 'b', w: 515, h: 388,
  textTop: 0.8, textBottom: 0.93,
  xStart: 0.12, xEnd: 0.88, splits: [0.3, 0.5],
  edgeLead: false, edgeTrail: false,
};
const presets = new Map([[A.id, A], [B.id, B]]);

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
    const l = computeLayout(buildSegments(seq, presets), { strategy });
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
  const segs = buildSegments(seq, presets);
  assert.equal(Math.round(segs[1].x0), 70);
  assert.equal(segs[2].x1, 1000);
  const lead = buildSegments([{ presetId: 'a', index: 0 }], presets);
  assert.equal(lead[0].x0, 0);
});

test('edge margins stay off when the checkbox is off', () => {
  const segs = buildSegments([{ presetId: 'b', index: 0 }, { presetId: 'b', index: 2 }], presets);
  assert.equal(Math.round(segs[0].x0), Math.round(0.12 * 515));
  assert.equal(Math.round(segs[1].x1), Math.round(0.88 * 515));
});

test('text height becomes equal after scaling', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }, { presetId: 'a', index: 2 }];
  const segs = buildSegments(seq, presets);
  const l = computeLayout(segs, { reference: 'dominant' });
  assert.equal(l.refPresetId, 'a');
  const heights = segs.map((s, i) => (s.bottom - s.top) * l.strips[i].scale);
  for (const h of heights) assert.ok(Math.abs(h - heights[0]) < 1e-9);
});

test('text centers align on one line', () => {
  const seq = [{ presetId: 'a', index: 0 }, { presetId: 'b', index: 1 }];
  const segs = buildSegments(seq, presets);
  for (const strategy of ['keep-top', 'crop']) {
    const l = computeLayout(segs, { strategy });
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
  const l = computeLayout(buildSegments(seq, presets), { reference: 'first' });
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
