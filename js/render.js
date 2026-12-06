import { charRect } from './layout.js';

const BLUR_PX = 18;

function fillGap(ctx, img, strip, x, fill) {
  const g = strip.gap;
  if (g <= 0.01 || fill === 'none') return;
  ctx.drawImage(img, strip.sx, 0, strip.sw, 1, x, 0, strip.dw, g + 1);
  if (fill === 'blur' && 'filter' in ctx) {
    const srcH = Math.min(strip.sh, g / strip.scale);
    const pad = BLUR_PX * 2;
    ctx.save();
    ctx.filter = `blur(${BLUR_PX}px)`;
    ctx.translate(x, g);
    ctx.scale(1, -1);
    ctx.drawImage(img, strip.sx, 0, strip.sw, srcH, -pad, -pad, strip.dw + pad * 2, srcH * strip.scale + pad * 2);
    ctx.restore();
  } else if (fill === 'mirror') {
    const srcH = Math.min(strip.sh, g / strip.scale);
    ctx.save();
    ctx.translate(x, g);
    ctx.scale(1, -1);
    ctx.drawImage(img, strip.sx, 0, strip.sw, srcH, 0, 0, strip.dw, srcH * strip.scale);
    ctx.restore();
  }
}

export function drawStrip(ctx, img, strip, height, fill, offsetX = 0) {
  const x = strip.dx - offsetX;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, 0, strip.dw, height);
  ctx.clip();
  fillGap(ctx, img, strip, x, fill);
  ctx.drawImage(img, strip.sx, 0, strip.sw, strip.sh, x, strip.dy, strip.dw, strip.dh);
  ctx.restore();
}

function context(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

export function renderComposite(layout, images, fill, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  const ctx = context(canvas);
  ctx.scale(scale, scale);
  for (const strip of layout.strips) {
    const img = images.get(strip.presetId);
    if (img) drawStrip(ctx, img, strip, layout.height, fill);
  }
  return canvas;
}

export function renderStrip(strip, img, height, fill, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(strip.dw * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = context(canvas);
  ctx.scale(canvas.width / strip.dw, canvas.height / height);
  drawStrip(ctx, img, strip, height, fill, strip.dx);
  return canvas;
}

export function renderCharButton(img, preset, index, pixelHeight = 96) {
  const r = charRect(preset, index);
  const k = Math.min(2, pixelHeight / r.sh);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(r.sw * k));
  canvas.height = Math.max(1, Math.round(r.sh * k));
  const ctx = context(canvas);
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const SITE_URL = 'https://yyw10242.github.io/female-maker/';
export const PNG_TEXT = [
  ['tEXt', 'Software', `FEMALE MAKER ${SITE_URL}`],
  ['iTXt', 'Comment', `암컷 메이커로 만든 이미지입니다. ${SITE_URL}`],
];

let crcTable = null;

function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const enc = new TextEncoder();
  const body = new Uint8Array(4 + data.length);
  body.set(enc.encode(type), 0);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return out;
}

function textChunk(kind, key, value) {
  const enc = new TextEncoder();
  const parts = kind === 'iTXt'
    ? [enc.encode(key), [0, 0, 0], enc.encode('ko'), [0, 0], enc.encode(value)]
    : [enc.encode(key), [0], enc.encode(value)];
  const size = parts.reduce((n, p) => n + p.length, 0);
  const data = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.length;
  }
  return pngChunk(kind, data);
}

export async function withPngText(blob, entries = PNG_TEXT) {
  const src = new Uint8Array(await blob.arrayBuffer());
  const ihdrEnd = 8 + 12 + new DataView(src.buffer).getUint32(8);
  const chunks = entries.map(([kind, key, value]) => textChunk(kind, key, value));
  return new Blob([src.subarray(0, ihdrEnd), ...chunks, src.subarray(ihdrEnd)], { type: 'image/png' });
}

export function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/png');
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
