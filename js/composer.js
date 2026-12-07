import * as presets from './presets.js';
import { buildSegments, computeLayout, usableIndices, DEFAULT_OPTIONS } from './layout.js';
import { renderStrip, renderComposite, renderCharButton, canvasToBlob, withPngText, downloadBlob, timestamp } from './render.js';
import { el, toast, twoStep } from './ui.js';

const LS = { seq: 'fm.sequence', hidden: 'fm.hidden', opts: 'fm.align', edges: 'fm.edges' };
const DEFAULT_OPTS = { ...DEFAULT_OPTIONS, fill: 'blur', outline: false };
const PREVIEW_MAX = 1000;
const LONG_PRESS = 350;
const DRAG_THRESHOLD = 6;
const DEL_H = 34;
const RANGE_STEPS = 1000;
const FILL_OPTIONS = [['blur', '흐림 채우기'], ['stretch', '가장자리 늘리기'], ['mirror', '거울 반사'], ['none', '채우지 않음']];

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function select(options, value, onChange) {
  const s = el('select', { onchange: (e) => onChange(e.target.value) },
    ...options.map(([v, label]) => el('option', { value: v }, label)));
  s.value = value;
  return s;
}

export function mountComposer(root, route) {
  const list = presets.all();
  if (!list.length) {
    const sampleBtn = el('button', { class: 'btn primary' }, '예시로 시작하기');
    sampleBtn.addEventListener('click', async () => {
      sampleBtn.disabled = true;
      try {
        const { example } = await presets.loadSamples();
        if (example) {
          writeJson(LS.seq, example.sequence);
          writeJson(LS.edges, example.edges);
        }
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch {
        sampleBtn.disabled = false;
        toast('예시를 불러오지 못했습니다.', 'error');
      }
    });
    root.append(el('div', { class: 'empty' },
      el('p', {}, '프리셋이 없습니다. 예시로 먼저 써 보거나, 직접 짤을 넣어 프리셋을 만드세요.'),
      el('div', { class: 'empty-actions' }, sampleBtn, el('a', { class: 'btn', href: '#/editor' }, '프리셋 만들기'))));
    return () => {};
  }

  const state = {
    sequence: presets.sanitizeSequence(readJson(LS.seq, [])),
    insertAt: null,
    hidden: new Set(readJson(LS.hidden, [])),
    opts: { ...DEFAULT_OPTS, ...readJson(LS.opts, {}) },
    edges: { lead: false, trail: false, ...readJson(LS.edges, {}) },
    layout: null,
  };
  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  const track = el('div', { class: 'track' });
  const scroller = el('div', { class: 'preview-scroll' }, track);
  const leftBtn = el('button', { class: 'nav-btn', 'aria-label': '왼쪽으로 스크롤', title: '왼쪽으로' }, '◀');
  const rightBtn = el('button', { class: 'nav-btn', 'aria-label': '오른쪽으로 스크롤', title: '오른쪽으로' }, '▶');
  const stageArea = el('section', { class: 'stage-area' }, leftBtn, scroller, rightBtn);

  const fillMain = select(FILL_OPTIONS, state.opts.fill, (v) => setOpt('fill', v));
  const heightRange = el('input', { type: 'range', class: 'height-range', min: 0, max: RANGE_STEPS, step: 1, 'aria-label': '결과 높이' });
  const heightNum = el('input', { type: 'number', class: 'num', step: 1, 'aria-label': '결과 높이 (px)' });
  const heightGroup = el('span', { class: 'height-group' },
    heightRange, heightNum, el('span', { class: 'unit' }, 'px'),
    el('label', { class: 'inline' }, '빈 영역 ', fillMain));
  const customBox = el('label', { class: 'check', title: '결과 높이를 직접 정합니다. 위쪽이 모자란 띠는 빈 영역을 채웁니다.' },
    el('input', {
      type: 'checkbox',
      checked: !!state.opts.customHeight,
      onchange: (e) => setOpt('customHeight', e.target.checked),
    }),
    '높이 직접 지정');
  const sizeLabel = el('span', { class: 'size-label' });
  const clearBtn = twoStep(el('button', { class: 'btn danger-outline' }, '전체 지우기'), '한 번 더 누르면 전체 지우기', clearAll);
  const copyBtn = el('button', { class: 'btn', onclick: copyPng }, '클립보드 복사');
  const saveBtn = el('button', { class: 'btn primary', onclick: savePng }, 'PNG 저장');
  const edgeBox = (label, key, title) => el('label', { class: 'check', title },
    el('input', {
      type: 'checkbox',
      checked: !!state.edges[key],
      onchange: (e) => {
        state.edges[key] = e.target.checked;
        writeJson(LS.edges, state.edges);
        renderPreview();
      },
    }),
    label);
  const toolbar = el('div', { class: 'toolbar' }, clearBtn,
    edgeBox('첫 글자 앞 여백', 'lead', '맨 앞 띠가 원본 문장의 첫 글자일 때, 원본의 왼쪽 여백을 함께 그립니다.'),
    edgeBox('마지막 글자 뒤 여백', 'trail', '맨 뒤 띠가 원본 문장의 마지막 글자일 때, 원본의 오른쪽 여백을 함께 그립니다.'),
    customBox, heightGroup,
    el('span', { class: 'spacer' }), sizeLabel, copyBtn, saveBtn);

  const debugInfo = el('span', { class: 'debug-info' });
  const fillSelect = select(FILL_OPTIONS, state.opts.fill, (v) => setOpt('fill', v));
  const debugPanel = route.debug
    ? el('div', { class: 'debug' },
      el('strong', {}, '테스트'),
      el('label', {}, '위쪽 ', select([['crop', 'S1 위아래 자르기'], ['keep-top', 'S2 위쪽 유지']], state.opts.strategy, (v) => setOpt('strategy', v))),
      el('label', {}, '맞춤 선 ', select([['bottom', '글자 아래 선'], ['center', '글자 중심']], state.opts.anchor, (v) => setOpt('anchor', v))),
      el('label', {}, '글자 크기 허용 ', select([['0', '0% (모두 같게)'], ['0.1', '±10%'], ['0.15', '±15%'], ['0.25', '±25%']], String(state.opts.tolerance), (v) => setOpt('tolerance', Number(v)))),
      el('label', {}, '아래 여백 ', select([['0.15', '글자 높이의 15%'], ['0.3', '글자 높이의 30%'], ['0.5', '글자 높이의 50%'], ['none', '최대한 남김']], state.opts.bottomMargin === null ? 'none' : String(state.opts.bottomMargin), (v) => setOpt('bottomMargin', v === 'none' ? null : Number(v)))),
      el('label', {}, '빈 영역 ', fillSelect),
      el('label', {}, '기준 높이 ', select([['dominant', '가장 많이 쓴 프리셋'], ['first', '첫 띠']], state.opts.reference, (v) => setOpt('reference', v))),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.opts.outline, onchange: (e) => setOpt('outline', e.target.checked) }), '띠 경계 표시'),
      debugInfo)
    : null;

  const chips = el('div', { class: 'chips' });
  const rows = el('div', { class: 'rows' });
  const credit = el('p', { class: 'credit' }, 'Inspired by ',
    el('a', { href: 'https://namu.wiki/w/%EC%9D%B4%EA%B1%B4%20%EC%A0%9C%EB%8C%80%EB%A1%9C%20%EB%90%9C%20%EC%95%94%EC%BB%B7%EC%9D%B4%EB%8B%A4', target: '_blank', rel: 'noopener' }, '이건 제대로 된 암컷이다 (나무위키)'));
  const palette = el('section', { class: 'palette' }, chips, rows, credit);
  root.append(...[stageArea, toolbar, debugPanel, palette].filter(Boolean));

  function persist() {
    writeJson(LS.seq, state.sequence);
  }

  function setOpt(key, value) {
    state.opts[key] = value;
    if (key === 'fill') {
      fillSelect.value = value;
      fillMain.value = value;
    }
    writeJson(LS.opts, state.opts);
    renderPreview();
  }

  let rangeFrame = 0;
  function setTopRatio(ratio) {
    state.opts.topRatio = Math.min(1, Math.max(0, ratio));
    writeJson(LS.opts, state.opts);
    if (rangeFrame) return;
    rangeFrame = requestAnimationFrame(() => {
      rangeFrame = 0;
      renderPreview();
    });
  }

  heightRange.addEventListener('input', () => setTopRatio(Number(heightRange.value) / RANGE_STEPS));
  heightNum.addEventListener('change', () => {
    const L = state.layout;
    const v = Number(heightNum.value);
    if (!L || !Number.isFinite(v) || L.maxHeight <= L.minHeight) {
      renderPreview();
      return;
    }
    setTopRatio((v - L.minHeight) / (L.maxHeight - L.minHeight));
  });

  function updateHeightControls(L) {
    heightGroup.hidden = !state.opts.customHeight;
    const fixed = !L.strips.length || L.maxHeight <= L.minHeight;
    heightRange.disabled = fixed;
    heightNum.disabled = fixed;
    heightRange.value = String(Math.round((state.opts.topRatio ?? 0) * RANGE_STEPS));
    heightNum.min = String(L.minHeight);
    heightNum.max = String(L.maxHeight);
    heightRange.title = `${L.minHeight}px ~ ${L.maxHeight}px`;
    if (document.activeElement !== heightNum) heightNum.value = String(L.height || '');
  }

  function slot(pos) {
    return el('div', {
      class: 'slot',
      dataset: { pos },
      title: '여기에 넣기',
      onclick: (e) => {
        e.stopPropagation();
        if (!suppressClick) setInsert(pos);
      },
    });
  }

  function setInsert(pos) {
    const n = state.sequence.length;
    state.insertAt = state.insertAt === pos || pos >= n ? null : pos;
    updateSlots();
  }

  function updateSlots() {
    const active = state.insertAt ?? state.sequence.length;
    for (const s of track.querySelectorAll('.slot')) {
      s.classList.toggle('active', Number(s.dataset.pos) === active);
      s.classList.toggle('explicit', state.insertAt !== null && Number(s.dataset.pos) === active);
    }
  }

  function renderPreview() {
    const L = computeLayout(buildSegments(state.sequence, presets.byId(), state.edges), state.opts);
    state.layout = L;
    track.replaceChildren();
    track.classList.toggle('outline', !!state.opts.outline);
    fillSelect.disabled = state.opts.strategy === 'crop' && !state.opts.customHeight;
    updateHeightControls(L);
    const empty = L.strips.length === 0;
    saveBtn.disabled = empty;
    copyBtn.disabled = empty;
    if (empty) {
      track.append(el('div', { class: 'placeholder' }, '아래 글자 버튼을 눌러서 이미지를 만드세요.'));
      sizeLabel.textContent = '';
      debugInfo.textContent = '';
      updateNav();
      return;
    }
    const k = Math.min(1, PREVIEW_MAX / L.height);
    L.strips.forEach((s, i) => {
      const canvas = renderStrip(s, presets.image(s.presetId), L.height, state.opts.fill, k);
      canvas.className = 'strip-img';
      const pic = el('div', { class: 'pic' }, canvas, slot(i));
      const del = el('button', { class: 'del', title: '지우기', 'aria-label': `${i + 1}번째 띠 지우기` }, '✕');
      const strip = el('div', { class: 'strip', dataset: { i } }, pic, del);
      del.addEventListener('click', () => removeAt(i));
      del.addEventListener('pointerenter', () => strip.classList.add('danger'));
      del.addEventListener('pointerleave', () => strip.classList.remove('danger'));
      pic.addEventListener('pointerdown', (e) => onPointerDown(e, i, strip, pic));
      pic.addEventListener('contextmenu', (e) => e.preventDefault());
      track.append(strip);
    });
    track.append(el('div', { class: 'end-slot' }, slot(L.strips.length)));
    updateSlots();
    sizeLabel.textContent = `${L.width} × ${L.height}px`;
    const ref = presets.get(L.refPresetId);
    const maxGap = Math.max(...L.strips.map((s) => s.gap));
    debugInfo.textContent = `기준: ${ref?.name ?? '-'} · 최대 빈 영역 ${Math.round(maxGap)}px`;
    updateNav();
  }

  function reveal(i) {
    const node = track.children[i];
    if (node) node.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  }

  function addChar(presetId, index) {
    const n = state.sequence.length;
    const at = state.insertAt ?? n;
    state.sequence.splice(at, 0, { presetId, index });
    if (state.insertAt !== null) state.insertAt = at + 1;
    persist();
    renderPreview();
    reveal(at);
  }

  function removeAt(i) {
    state.sequence.splice(i, 1);
    if (state.insertAt !== null) {
      if (i < state.insertAt) state.insertAt -= 1;
      if (state.insertAt >= state.sequence.length) state.insertAt = null;
    }
    persist();
    renderPreview();
  }

  function clearAll() {
    state.sequence = [];
    state.insertAt = null;
    persist();
    renderPreview();
  }

  let drag = null;
  let suppressClick = false;

  function onPointerDown(e, i, strip, pic) {
    if (e.button !== 0 || drag) return;
    drag = { i, strip, pic, id: e.pointerId, x0: e.clientX, y0: e.clientY, lastX: e.clientX, type: e.pointerType, active: false, target: null, timer: null };
    if (e.pointerType !== 'mouse') drag.timer = setTimeout(beginDrag, LONG_PRESS);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function beginDrag() {
    if (!drag) return;
    drag.active = true;
    try {
      drag.pic.setPointerCapture(drag.id);
    } catch {
      endDrag();
      return;
    }
    drag.strip.classList.add('dragging');
    track.classList.add('dragging');
    if (drag.type === 'touch' && navigator.vibrate) navigator.vibrate(12);
    updateTarget(drag.lastX);
  }

  function updateTarget(x) {
    const strips = [...track.querySelectorAll('.strip')];
    let t = strips.length;
    for (let j = 0; j < strips.length; j++) {
      const r = strips[j].getBoundingClientRect();
      if (x < r.left + r.width / 2) {
        t = j;
        break;
      }
    }
    drag.target = t;
    for (const s of track.querySelectorAll('.slot')) s.classList.toggle('drop', Number(s.dataset.pos) === t);
  }

  function autoScroll(x) {
    const r = scroller.getBoundingClientRect();
    if (x < r.left + 48) scroller.scrollLeft -= 18;
    else if (x > r.right - 48) scroller.scrollLeft += 18;
  }

  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.lastX = e.clientX;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > DRAG_THRESHOLD) {
        if (drag.type === 'mouse') beginDrag();
        else endDrag();
      }
      return;
    }
    updateTarget(e.clientX);
    autoScroll(e.clientX);
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.active) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    if (drag.active && drag.target !== null) {
      const from = drag.i;
      let to = drag.target;
      if (to > from) to -= 1;
      if (to !== from) {
        const [item] = state.sequence.splice(from, 1);
        state.sequence.splice(to, 0, item);
        state.insertAt = null;
        persist();
        endDrag();
        renderPreview();
        return;
      }
    }
    endDrag();
  }

  function onCancel(e) {
    if (drag && e.pointerId === drag.id) endDrag();
  }

  function endDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.strip.classList.remove('dragging');
    track.classList.remove('dragging');
    for (const s of track.querySelectorAll('.slot.drop')) s.classList.remove('drop');
    drag = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
  }

  on(track, 'touchmove', (e) => {
    if (drag?.active) e.preventDefault();
  }, { passive: false });

  function updateNav() {
    leftBtn.disabled = scroller.scrollLeft <= 1;
    rightBtn.disabled = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
  }

  on(leftBtn, 'click', () => scroller.scrollBy({ left: -scroller.clientWidth * 0.8, behavior: 'smooth' }));
  on(rightBtn, 'click', () => scroller.scrollBy({ left: scroller.clientWidth * 0.8, behavior: 'smooth' }));
  on(scroller, 'scroll', updateNav, { passive: true });
  on(scroller, 'wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  const ro = new ResizeObserver(() => {
    track.style.setProperty('--pic-h', `${Math.max(40, scroller.clientHeight - DEL_H)}px`);
    updateNav();
  });
  ro.observe(scroller);
  cleanups.push(() => ro.disconnect());

  function renderPalette() {
    chips.replaceChildren(el('span', { class: 'chips-label' }, '프리셋'),
      ...presets.all().map((p) => el('label', { class: `chip${state.hidden.has(p.id) ? '' : ' on'}` },
        el('input', {
          type: 'checkbox',
          checked: !state.hidden.has(p.id),
          onchange: (e) => {
            if (e.target.checked) state.hidden.delete(p.id);
            else state.hidden.add(p.id);
            writeJson(LS.hidden, [...state.hidden]);
            renderPalette();
          },
        }),
        p.name || '이름 없음')));
    const visible = presets.all().filter((p) => !state.hidden.has(p.id));
    if (!visible.length) {
      rows.replaceChildren(el('p', { class: 'hint' }, '위에서 쓸 프리셋을 선택하세요.'));
      return;
    }
    rows.replaceChildren(...visible.map((p) => {
      const img = presets.image(p.id);
      const buttons = [];
      for (const i of usableIndices(p)) {
        buttons.push(el('button', { class: 'char', title: `${i + 1}번째 글자 넣기`, onclick: () => addChar(p.id, i) },
          renderCharButton(img, p, i)));
      }
      return el('div', { class: 'row' },
        el('div', { class: 'row-head' }, el('span', { class: 'row-name' }, p.name || '이름 없음')),
        el('div', { class: 'row-btns' }, ...buttons));
    }));
  }

  function composite() {
    const L = state.layout;
    if (!L || !L.strips.length) {
      toast('먼저 글자를 넣으세요.');
      return null;
    }
    return renderComposite(L, presets.imageMap(), state.opts.fill);
  }

  async function savePng() {
    const c = composite();
    if (!c) return;
    downloadBlob(await withPngText(await canvasToBlob(c)), `female-maker-${timestamp()}.png`);
  }

  async function copyPng() {
    const c = composite();
    if (!c) return;
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      toast('이 브라우저는 이미지 복사를 지원하지 않습니다. PNG 저장을 쓰세요.', 'error');
      return;
    }
    const limit = (p) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))]);
    try {
      await limit(navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasToBlob(c) })]));
      toast('클립보드에 복사했습니다.');
    } catch {
      try {
        const blob = await canvasToBlob(c);
        await limit(navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]));
        toast('클립보드에 복사했습니다.');
      } catch {
        toast('복사하지 못했습니다. 창을 한 번 누른 뒤 다시 시도하거나 PNG 저장을 쓰세요.', 'error');
      }
    }
  }

  renderPalette();
  renderPreview();

  return () => {
    cancelAnimationFrame(rangeFrame);
    endDrag();
    for (const fn of cleanups) fn();
  };
}
