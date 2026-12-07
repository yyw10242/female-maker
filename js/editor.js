import * as presets from './presets.js';
import { charCount, buildSegments, computeLayout } from './layout.js';
import { renderCharButton, renderComposite, downloadBlob, timestamp } from './render.js';
import { el, toast, twoStep, isTyping, imageFilesFrom } from './ui.js';

const MIN_GAP = 2;
const MAX_CHARS = 80;
const LAST_KEY = 'fm.lastPreset';
const ZOOMS = [['fit', '맞춤'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['3', '300%']];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function lastPresetId() {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

function rememberPreset(id) {
  try {
    if (id) localStorage.setItem(LAST_KEY, id);
    else localStorage.removeItem(LAST_KEY);
  } catch {
    return;
  }
}

function fileBaseName(name) {
  return (name || '').replace(/\.[^.]+$/, '').trim();
}

function safeFileName(name) {
  return (name || 'preset').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'preset';
}

export function mountEditor(root, route) {
  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  let beforeExport = async () => {};
  const go = (hash) => {
    if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = hash;
  };

  let current = route.id ? presets.get(route.id) : presets.get(lastPresetId()) ?? presets.all()[0] ?? null;
  if (route.id && !current) toast('프리셋을 찾을 수 없습니다.', 'error');
  rememberPreset(current?.id ?? null);

  const fileInput = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const importInput = el('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true });
  on(fileInput, 'change', () => {
    addFiles(imageFilesFrom(fileInput.files));
    fileInput.value = '';
  });
  on(importInput, 'change', () => {
    importFiles([...importInput.files]);
    importInput.value = '';
  });

  const listLabels = new Map();
  const ul = el('ul', { class: 'plist-items' },
    ...presets.all().map((p) => {
      const label = el('span', { class: 'pname' }, p.name || '이름 없음');
      listLabels.set(p.id, label);
      return el('li', { class: p.id === current?.id ? 'active' : '' },
        el('a', { href: `#/editor/${encodeURIComponent(p.id)}` },
          el('img', { src: presets.image(p.id)?.src, alt: '' }), label));
    }));
  const aside = el('aside', { class: 'plist' },
    el('div', { class: 'plist-actions' },
      el('button', { class: 'btn primary', onclick: () => fileInput.click() }, '이미지 추가'),
      el('button', { class: 'btn', onclick: () => importInput.click() }, '가져오기'),
      el('button', { class: 'btn', onclick: exportAll, disabled: !presets.all().length }, '전체 내보내기'),
      el('button', { class: 'btn', onclick: loadSamples }, '예시 불러오기')),
    ul,
    el('p', { class: 'hint' }, '이미지를 끌어다 놓거나 Ctrl+V로 붙여 넣어도 됩니다.'),
    el('p', { class: 'credit' }, 'Inspired by ',
      el('a', { href: 'https://namu.wiki/w/%EC%9D%B4%EA%B1%B4%20%EC%A0%9C%EB%8C%80%EB%A1%9C%20%EB%90%9C%20%EC%95%94%EC%BB%B7%EC%9D%B4%EB%8B%A4', target: '_blank', rel: 'noopener' }, '이건 제대로 된 암컷이다 (나무위키)')),
    fileInput, importInput);

  const work = el('section', { class: 'work' });
  root.append(aside, work);

  async function addFiles(files) {
    if (!files.length) return;
    let last = null;
    for (const f of files) {
      try {
        last = await presets.createFromBlob(f, fileBaseName(f.name));
      } catch {
        toast(`이미지를 읽을 수 없습니다: ${f.name}`, 'error');
      }
    }
    if (last) {
      rememberPreset(last.id);
      location.hash = `#/editor/${encodeURIComponent(last.id)}`;
    }
  }

  async function importFiles(files) {
    let last = null;
    const added = new Set();
    const updated = new Set();
    for (const f of files) {
      try {
        const before = new Set(presets.all().map((p) => p.id));
        const list = await presets.importFile(f);
        for (const p of list) (before.has(p.id) && !added.has(p.id) ? updated : added).add(p.id);
        last = list[list.length - 1] ?? last;
      } catch {
        toast(`프리셋 파일이 아닙니다: ${f.name}`, 'error');
      }
    }
    if (last) {
      const parts = [];
      if (added.size) parts.push(`${added.size}개 추가`);
      for (const id of added) updated.delete(id);
      if (updated.size) parts.push(`${updated.size}개 덮어씀`);
      toast(`프리셋을 가져왔습니다: ${parts.join(', ')}`);
      go(`#/editor/${encodeURIComponent(last.id)}`);
    }
  }

  async function loadSamples() {
    try {
      const { presets: list } = await presets.loadSamples();
      toast(`예시 프리셋 ${list.length}개를 불러왔습니다.`);
      go(`#/editor/${encodeURIComponent(list[0].id)}`);
    } catch {
      toast('예시를 불러오지 못했습니다.', 'error');
    }
  }

  async function exportAll() {
    await beforeExport();
    downloadBlob(await presets.exportAllFile(), `female-maker-presets-${timestamp()}.json`);
    toast(`프리셋 ${presets.all().length}개를 파일 하나로 내보냈습니다.`);
  }

  on(root, 'dragover', (e) => {
    if ([...(e.dataTransfer?.types ?? [])].includes('Files')) {
      e.preventDefault();
      root.classList.add('dropping');
    }
  });
  on(root, 'dragleave', (e) => {
    if (e.target === root || !root.contains(e.relatedTarget)) root.classList.remove('dropping');
  });
  on(root, 'drop', (e) => {
    e.preventDefault();
    root.classList.remove('dropping');
    const files = [...(e.dataTransfer?.files ?? [])];
    const json = files.filter((f) => f.name.endsWith('.json'));
    if (json.length) importFiles(json);
    addFiles(imageFilesFrom(files));
  });
  on(document, 'paste', (e) => {
    const files = imageFilesFrom(e.clipboardData?.files);
    if (!files.length || isTyping(e.target)) return;
    e.preventDefault();
    addFiles(files.map((f) => (f.name && f.name !== 'image.png' ? f : new File([f], '붙여넣은 이미지.png', { type: f.type }))));
  });

  if (!current) {
    work.append(el('button', { class: 'dropzone', onclick: () => fileInput.click() },
      el('strong', {}, '이미지를 넣어서 프리셋을 만드세요'),
      el('span', {}, '클릭해서 선택, 끌어다 놓기, Ctrl+V 붙여넣기'),
      el('span', { class: 'hint' }, 'PNG, JPEG, WebP, GIF, AVIF, BMP')));
    return () => cleanups.forEach((fn) => fn());
  }

  const img = presets.image(current.id);
  const W = current.w;
  const H = current.h;
  const px = {
    top: Math.round(current.textTop * H),
    bottom: Math.round(current.textBottom * H),
    start: Math.round(current.xStart * W),
    end: Math.round(current.xEnd * W),
    splits: current.splits.map((r) => Math.round(r * W)),
    skip: new Set(Array.isArray(current.skip) ? current.skip : []),
  };
  let selected = null;
  let zoomMode = 'fit';
  let z = 1;
  let saveTimer = null;
  let previewTimer = null;

  const saveState = el('span', { class: 'save-state' }, '저장됨');
  const nameInput = el('input', {
    type: 'text',
    class: 'name',
    value: current.name ?? '',
    placeholder: '프리셋 이름 (예: 이건 제대로 된 암컷이다)',
    oninput: (e) => {
      current.name = e.target.value;
      listLabels.get(current.id).textContent = current.name || '이름 없음';
      scheduleSave();
    },
  });
  const exportBtn = el('button', { class: 'btn', onclick: exportPreset }, '내보내기');
  const deleteBtn = twoStep(el('button', { class: 'btn danger-outline' }, '프리셋 삭제'), '한 번 더 누르면 삭제', deleteCurrent);

  const countInput = el('input', { type: 'number', class: 'num', min: 1, max: MAX_CHARS, value: px.splits.length + 1 });
  const zoomSelect = el('select', { onchange: (e) => { zoomMode = e.target.value; layoutStage(); } },
    ...ZOOMS.map(([v, label]) => el('option', { value: v }, label)));
  const delSplitBtn = el('button', { class: 'btn', onclick: deleteSelectedSplit, disabled: true }, '선택한 구분선 삭제');

  const bar1 = el('div', { class: 'bar' },
    nameInput,
    el('span', { class: 'spacer' }), saveState, exportBtn, deleteBtn);
  const bar2 = el('div', { class: 'bar' },
    el('label', { class: 'inline' }, '글자 수 ', countInput),
    el('button', { class: 'btn', onclick: applyEven }, '균등 배치'),
    el('button', { class: 'btn', onclick: addSplitWidest }, '구분선 추가'),
    delSplitBtn,
    el('span', { class: 'spacer' }),
    el('label', { class: 'inline' }, '확대 ', zoomSelect));

  const overlay = el('div', { class: 'overlay' });
  const stageImg = el('img', { class: 'stage-img', src: img.src, alt: '', draggable: false });
  const stage = el('div', { class: 'stage' }, stageImg, overlay);
  const stageWrap = el('div', { class: 'stage-wrap' }, stage);
  const help = el('p', { class: 'hint' },
    '선을 끌어서 옮기세요. 선을 누른 뒤 방향키로 1px(Shift: 10px)씩 움직입니다. 글자 영역을 두 번 누르면 구분선이 생기고, Delete로 선택한 구분선을 지웁니다. 열 번호를 누르면 쓰지 않음으로 바뀝니다.');

  const fieldInputs = new Map();
  const numField = (label, sel) => {
    const input = el('input', { type: 'number', class: 'num', step: 1 });
    input.addEventListener('focus', () => selectLine(sel));
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) setValue(sel, v);
      else renderFields();
    });
    fieldInputs.set(keyOf(sel), { input, sel });
    return el('label', { class: 'field' }, el('span', {}, label), input);
  };
  const fixedFields = el('div', { class: 'fields' },
    numField('글자 위 y', { kind: 'top' }),
    numField('글자 아래 y', { kind: 'bottom' }),
    numField('시작 x', { kind: 'start' }),
    numField('끝 x', { kind: 'end' }));
  const splitFields = el('div', { class: 'fields splits' });

  const btnRow = el('div', { class: 'row-btns' });
  const recon = el('div', { class: 'recon' });
  const preview = el('div', { class: 'epreview' },
    el('h3', {}, '글자 버튼 (누르면 쓰지 않음 / 사용 전환)'), btnRow,
    el('p', { class: 'hint' }, '띄어쓰기는 따로 나눠서 쓰지 않음으로 숨기거나, 앞 글자 열에 포함하세요. 숨긴 열은 조립 화면에 버튼이 나오지 않습니다.'),
    el('h3', {}, '쓰는 글자만 원래 순서로 조립한 결과'), recon);

  work.append(bar1, bar2, stageWrap, help, fixedFields, el('h3', { class: 'sub' }, '구분선 x'), splitFields, preview);

  const lineEls = new Map();
  const labelEls = [];
  let band = null;

  function keyOf(sel) {
    return sel.kind === 'split' ? `split:${sel.i}` : sel.kind;
  }

  function isHorizontal(sel) {
    return sel.kind === 'top' || sel.kind === 'bottom';
  }

  function xs() {
    return [px.start, ...px.splits, px.end];
  }

  function valueOf(sel) {
    if (sel.kind === 'split') return px.splits[sel.i];
    return px[sel.kind];
  }

  function setValue(sel, raw) {
    const v = Math.round(raw);
    if (sel.kind === 'top') px.top = clamp(v, 0, px.bottom - MIN_GAP);
    else if (sel.kind === 'bottom') px.bottom = clamp(v, px.top + MIN_GAP, H);
    else {
      const arr = xs();
      const k = sel.kind === 'start' ? 0 : sel.kind === 'end' ? arr.length - 1 : sel.i + 1;
      const lo = k === 0 ? 0 : arr[k - 1] + MIN_GAP;
      const hi = k === arr.length - 1 ? W : arr[k + 1] - MIN_GAP;
      arr[k] = clamp(v, lo, Math.max(lo, hi));
      px.start = arr[0];
      px.end = arr[arr.length - 1];
      px.splits = arr.slice(1, -1);
    }
    commit();
  }

  function commit() {
    current.textTop = px.top / H;
    current.textBottom = px.bottom / H;
    current.xStart = px.start / W;
    current.xEnd = px.end / W;
    current.splits = px.splits.map((x) => x / W);
    current.skip = [...px.skip].filter((i) => i <= px.splits.length).sort((a, b) => a - b);
    positionOverlay();
    renderFields();
    schedulePreview();
    scheduleSave();
  }

  function structural() {
    countInput.value = px.splits.length + 1;
    buildOverlay();
    buildSplitFields();
    commit();
  }

  function selectLine(sel) {
    selected = sel;
    for (const [k, node] of lineEls) node.classList.toggle('selected', !!sel && k === keyOf(sel));
    for (const { input, sel: s } of fieldInputs.values()) {
      input.closest('.field').classList.toggle('selected', !!sel && keyOf(s) === keyOf(sel));
    }
    delSplitBtn.disabled = !(sel && sel.kind === 'split');
  }

  function buildOverlay() {
    overlay.replaceChildren();
    lineEls.clear();
    labelEls.length = 0;
    band = el('div', { class: 'band' });
    overlay.append(band);
    for (let i = 0; i < px.splits.length + 1; i++) {
      const shade = el('div', { class: 'skipcol' });
      const label = el('button', {
        class: 'clabel',
        title: '누르면 이 열을 쓰지 않음 / 사용으로 바꿉니다',
        onclick: (e) => {
          e.stopPropagation();
          toggleSkip(i);
        },
      }, String(i + 1));
      labelEls.push({ label, shade });
      overlay.append(shade, label);
    }
    const add = (sel, orient) => {
      const node = el('div', {
        class: `line ${orient} k-${sel.kind}`,
        dataset: { kind: sel.kind, i: sel.i ?? -1 },
        title: { top: '글자 위', bottom: '글자 아래', start: '시작', end: '끝', split: '구분선' }[sel.kind],
      });
      lineEls.set(keyOf(sel), node);
      overlay.append(node);
    };
    add({ kind: 'top' }, 'h');
    add({ kind: 'bottom' }, 'h');
    add({ kind: 'start' }, 'v');
    px.splits.forEach((_, i) => add({ kind: 'split', i }, 'v'));
    add({ kind: 'end' }, 'v');
    if (selected && !lineEls.has(keyOf(selected))) selected = null;
    selectLine(selected);
    positionOverlay();
  }

  function positionOverlay() {
    band.style.top = `${px.top * z}px`;
    band.style.height = `${(px.bottom - px.top) * z}px`;
    band.style.left = `${px.start * z}px`;
    band.style.width = `${(px.end - px.start) * z}px`;
    const arr = xs();
    labelEls.forEach(({ label, shade }, i) => {
      const skipped = px.skip.has(i);
      label.style.left = `${arr[i] * z}px`;
      label.style.width = `${(arr[i + 1] - arr[i]) * z}px`;
      label.style.top = `${px.top * z}px`;
      label.classList.toggle('skipped', skipped);
      label.textContent = skipped ? 'X' : String(i + 1);
      shade.hidden = !skipped;
      shade.style.left = `${arr[i] * z}px`;
      shade.style.width = `${(arr[i + 1] - arr[i]) * z}px`;
      shade.style.top = `${px.top * z}px`;
      shade.style.height = `${(px.bottom - px.top) * z}px`;
    });
    for (const node of lineEls.values()) {
      const kind = node.dataset.kind;
      const i = Number(node.dataset.i);
      if (kind === 'top' || kind === 'bottom') node.style.top = `${px[kind] * z}px`;
      else node.style.left = `${(kind === 'split' ? px.splits[i] : px[kind]) * z}px`;
    }
  }

  function buildSplitFields() {
    for (const k of [...fieldInputs.keys()]) if (k.startsWith('split:')) fieldInputs.delete(k);
    splitFields.replaceChildren(...px.splits.map((_, i) => numField(`${i + 1}|${i + 2}`, { kind: 'split', i })));
    if (!px.splits.length) splitFields.append(el('span', { class: 'hint' }, '구분선이 없습니다. 글자가 1개입니다.'));
    selectLine(selected);
  }

  function renderFields() {
    for (const { input, sel } of fieldInputs.values()) {
      if (document.activeElement !== input) input.value = valueOf(sel);
    }
  }

  function layoutStage() {
    if (zoomMode === 'fit') {
      const availW = Math.max(100, stageWrap.clientWidth - 24);
      const availH = Math.max(100, stageWrap.clientHeight - 24);
      z = Math.min(availW / W, availH / H);
    } else {
      z = Number(zoomMode);
    }
    stage.style.width = `${W * z}px`;
    stage.style.height = `${H * z}px`;
    positionOverlay();
  }

  function toggleSkip(i) {
    if (px.skip.has(i)) px.skip.delete(i);
    else px.skip.add(i);
    commit();
  }

  function remapSkip(fn) {
    const next = new Set();
    for (const i of px.skip) for (const j of fn(i)) next.add(j);
    px.skip = next;
  }

  function renderPreview() {
    const n = px.splits.length + 1;
    btnRow.replaceChildren(...Array.from({ length: n }, (_, i) => {
      const skipped = px.skip.has(i);
      return el('button', {
        class: `char toggle${skipped ? ' skipped' : ''}`,
        title: skipped ? `${i + 1}번째 열: 쓰지 않음 (누르면 사용)` : `${i + 1}번째 열: 사용 (누르면 쓰지 않음)`,
        onclick: () => toggleSkip(i),
      }, renderCharButton(img, current, i));
    }));
    const seq = Array.from({ length: n }, (_, i) => ({ presetId: current.id, index: i }));
    const map = new Map([[current.id, current]]);
    const L = computeLayout(buildSegments(seq, map));
    const canvas = renderComposite(L, new Map([[current.id, img]]), 'stretch', Math.min(1, 480 / L.height));
    recon.replaceChildren(canvas, el('span', { class: 'hint' }, `${L.width} × ${L.height}px`));
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 80);
  }

  function scheduleSave() {
    saveState.textContent = '저장 중…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 300);
  }

  async function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      await presets.save(current);
      saveState.textContent = '저장됨';
    } catch {
      saveState.textContent = '저장 실패';
      toast('프리셋을 저장하지 못했습니다.', 'error');
    }
  }

  function addSplitAt(x) {
    const v = Math.round(x);
    if (v <= px.start + MIN_GAP || v >= px.end - MIN_GAP) {
      toast('구분선은 시작과 끝 사이에만 넣을 수 있습니다.');
      return;
    }
    const arr = xs();
    for (let k = 0; k < arr.length - 1; k++) {
      if (v > arr[k] && v < arr[k + 1]) {
        if (v - arr[k] < MIN_GAP || arr[k + 1] - v < MIN_GAP) return;
        px.splits.splice(k, 0, v);
        remapSkip((i) => (i < k ? [i] : i === k ? [k, k + 1] : [i + 1]));
        selected = { kind: 'split', i: k };
        structural();
        return;
      }
    }
  }

  function addSplitWidest() {
    if (px.splits.length + 1 >= MAX_CHARS) return;
    const arr = xs();
    let best = 0;
    for (let k = 1; k < arr.length - 1; k++) if (arr[k + 1] - arr[k] > arr[best + 1] - arr[best]) best = k;
    addSplitAt((arr[best] + arr[best + 1]) / 2);
  }

  function deleteSelectedSplit() {
    if (!selected || selected.kind !== 'split') {
      toast('지울 구분선을 먼저 선택하세요.');
      return;
    }
    const m = selected.i;
    const merged = px.skip.has(m) && px.skip.has(m + 1);
    px.splits.splice(m, 1);
    remapSkip((i) => (i < m ? [i] : i > m + 1 ? [i - 1] : merged ? [m] : []));
    selected = null;
    structural();
  }

  function applyEven() {
    const n = clamp(Math.round(Number(countInput.value) || 1), 1, MAX_CHARS);
    px.splits = presets.evenSplits(px.start, px.end, n).map(Math.round);
    px.skip = new Set();
    selected = null;
    structural();
  }

  async function exportPreset() {
    await flushSave();
    downloadBlob(await presets.exportFile(current.id), `${safeFileName(current.name)}.fmpreset.json`);
  }

  async function deleteCurrent() {
    clearTimeout(saveTimer);
    saveTimer = null;
    await presets.remove(current.id);
    rememberPreset(null);
    toast('프리셋을 삭제했습니다.');
    if (location.hash === '#/editor') window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = '#/editor';
  }

  let dragging = null;
  function nearestLine(e) {
    const r = stage.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const touch = e.pointerType !== 'mouse';
    const reach = touch ? 22 : 8;
    if (touch && (y < px.top * z - 40 || y > px.bottom * z + 40)) return null;
    const candidates = [
      { sel: { kind: 'top' }, d: Math.abs(y - px.top * z) },
      { sel: { kind: 'bottom' }, d: Math.abs(y - px.bottom * z) },
      { sel: { kind: 'start' }, d: Math.abs(x - px.start * z) },
      { sel: { kind: 'end' }, d: Math.abs(x - px.end * z) },
      ...px.splits.map((v, i) => ({ sel: { kind: 'split', i }, d: Math.abs(x - v * z) })),
    ];
    let best = null;
    for (const c of candidates) if (c.d <= reach && (!best || c.d < best.d)) best = c;
    return best ? best.sel : null;
  }
  on(overlay, 'pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.clabel')) return;
    const sel = nearestLine(e);
    if (!sel) return;
    e.preventDefault();
    selectLine(sel);
    overlay.setPointerCapture(e.pointerId);
    dragging = { id: e.pointerId, sel };
  });
  on(overlay, 'touchmove', (e) => {
    if (dragging) e.preventDefault();
  }, { passive: false });
  on(overlay, 'pointermove', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const r = stage.getBoundingClientRect();
    const v = isHorizontal(dragging.sel) ? (e.clientY - r.top) / z : (e.clientX - r.left) / z;
    setValue(dragging.sel, v);
  });
  const stopDrag = (e) => {
    if (dragging && e.pointerId === dragging.id) dragging = null;
  };
  on(overlay, 'pointerup', stopDrag);
  on(overlay, 'pointercancel', stopDrag);
  on(stage, 'dblclick', (e) => {
    if (e.target.closest('.line, .clabel')) return;
    const r = stage.getBoundingClientRect();
    addSplitAt((e.clientX - r.left) / z);
  });
  on(stage, 'click', (e) => {
    if (!e.target.closest('.line, .clabel') && !nearestLine(e)) selectLine(null);
  });
  on(document, 'keydown', (e) => {
    if (!selected || isTyping(e.target)) return;
    const step = e.shiftKey ? 10 : 1;
    const h = isHorizontal(selected);
    let delta = 0;
    if (h && e.key === 'ArrowUp') delta = -step;
    else if (h && e.key === 'ArrowDown') delta = step;
    else if (!h && e.key === 'ArrowLeft') delta = -step;
    else if (!h && e.key === 'ArrowRight') delta = step;
    if (delta) {
      e.preventDefault();
      setValue(selected, valueOf(selected) + delta);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.kind === 'split') {
      e.preventDefault();
      deleteSelectedSplit();
    } else if (e.key === 'Escape') {
      selectLine(null);
    }
  });

  const ro = new ResizeObserver(() => {
    if (zoomMode === 'fit') layoutStage();
  });
  ro.observe(stageWrap);
  cleanups.push(() => ro.disconnect());

  beforeExport = flushSave;

  buildOverlay();
  buildSplitFields();
  renderFields();
  layoutStage();
  renderPreview();

  return () => {
    if (saveTimer) flushSave();
    clearTimeout(previewTimer);
    cleanups.forEach((fn) => fn());
  };
}
