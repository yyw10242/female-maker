import * as store from './store.js';
import { isUsable } from './layout.js';

const images = new Map();
let presets = [];
let loaded = null;

export function decodeBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

async function ensureImage(id) {
  if (images.has(id)) return images.get(id);
  const blob = await store.getImage(id);
  if (!blob) return null;
  try {
    const img = await decodeBlob(blob);
    images.set(id, img);
    return img;
  } catch {
    return null;
  }
}

export function load() {
  if (!loaded) {
    loaded = (async () => {
      const list = await store.listPresets();
      await Promise.all(list.map((p) => ensureImage(p.id)));
      presets = list.filter((p) => images.has(p.id));
      return presets;
    })();
  }
  return loaded;
}

export function all() {
  return presets;
}

export function byId() {
  return new Map(presets.map((p) => [p.id, p]));
}

export function get(id) {
  return presets.find((p) => p.id === id) ?? null;
}

export function image(id) {
  return images.get(id) ?? null;
}

export function imageMap() {
  return images;
}

export function evenSplits(xStart, xEnd, count) {
  const n = Math.max(1, Math.floor(count));
  const out = [];
  for (let k = 1; k < n; k++) out.push(xStart + ((xEnd - xStart) * k) / n);
  return out;
}

export async function createFromBlob(blob, name) {
  const img = await decodeBlob(blob);
  const id = store.newId();
  const xStart = 0.05;
  const xEnd = 0.95;
  const preset = {
    id,
    name: name || '새 프리셋',
    w: img.naturalWidth,
    h: img.naturalHeight,
    textTop: 0.82,
    textBottom: 0.94,
    xStart,
    xEnd,
    splits: evenSplits(xStart, xEnd, 5),
    skip: [],
    createdAt: Date.now(),
  };
  await store.putImage(id, blob);
  await store.putPreset(preset);
  images.set(id, img);
  presets.push(preset);
  return preset;
}

export async function save(preset) {
  await store.putPreset(preset);
  const i = presets.findIndex((p) => p.id === preset.id);
  if (i >= 0) presets[i] = preset;
}

export async function remove(id) {
  await store.deletePreset(id);
  presets = presets.filter((p) => p.id !== id);
  const img = images.get(id);
  if (img) URL.revokeObjectURL(img.src);
  images.delete(id);
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function entryFor(id) {
  return { preset: get(id), image: await blobToDataUrl(await store.getImage(id)) };
}

export async function exportFile(id) {
  const data = { format: 'female-maker-preset', version: 1, ...(await entryFor(id)) };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function exportAllFile() {
  const entries = [];
  for (const p of presets) entries.push(await entryFor(p.id));
  const data = { format: 'female-maker-presets', version: 1, presets: entries };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

async function importEntry(entry) {
  if (!entry?.preset || !entry.image) throw new Error('format');
  const blob = await (await fetch(entry.image)).blob();
  const img = await decodeBlob(blob);
  const id = entry.preset.id || store.newId();
  const existing = get(id);
  const preset = { ...entry.preset, id, w: img.naturalWidth, h: img.naturalHeight, createdAt: existing?.createdAt ?? Date.now() };
  await store.putImage(id, blob);
  await store.putPreset(preset);
  const old = images.get(id);
  if (old) URL.revokeObjectURL(old.src);
  images.set(id, img);
  if (existing) presets[presets.indexOf(existing)] = preset;
  else presets.push(preset);
  return preset;
}

export async function loadSamples() {
  const res = await fetch('samples/presets.json', { cache: 'no-cache' });
  const data = await res.json();
  const loaded = [];
  for (const entry of data.presets) loaded.push(await importEntry(entry));
  return { presets: loaded, example: data.example ?? null };
}

export async function importFile(file) {
  const data = JSON.parse(await file.text());
  if (data?.format === 'female-maker-presets' && Array.isArray(data.presets)) {
    const out = [];
    for (const entry of data.presets) out.push(await importEntry(entry));
    return out;
  }
  if (data?.format === 'female-maker-preset') return [await importEntry(data)];
  throw new Error('format');
}

export function sanitizeSequence(sequence) {
  const map = byId();
  return sequence.filter((item) => {
    const p = map.get(item.presetId);
    return p && isUsable(p, item.index);
  });
}
