import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { withPngText, PNG_TEXT } from '../js/render.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function chunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  for (let at = 8; at < bytes.length;) {
    const len = view.getUint32(at);
    const body = bytes.subarray(at + 4, at + 8 + len);
    out.push({ type: new TextDecoder().decode(body.subarray(0, 4)), data: body.subarray(4), crcOk: crc32(body) === view.getUint32(at + 8 + len) });
    at += 12 + len;
  }
  return out;
}

test('text chunks are inserted after IHDR with valid checksums', async () => {
  const blob = new Blob([Buffer.from(PNG_1X1, 'base64')], { type: 'image/png' });
  const out = new Uint8Array(await (await withPngText(blob)).arrayBuffer());
  const list = chunks(out);
  assert.deepEqual(list.map((c) => c.type), ['IHDR', 'tEXt', 'iTXt', 'IDAT', 'IEND']);
  assert.ok(list.every((c) => c.crcOk));
  const itxt = new TextDecoder().decode(list[2].data);
  assert.ok(itxt.startsWith('Comment\0'));
  assert.ok(itxt.endsWith(PNG_TEXT[1][2]));
});
