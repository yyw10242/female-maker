const DB_NAME = 'female-maker';
const DB_VERSION = 1;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(storeName, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function listPresets() {
  return run('presets', 'readonly', (s) => s.getAll()).then((list) =>
    (list ?? []).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)),
  );
}

export function putPreset(preset) {
  return run('presets', 'readwrite', (s) => s.put(preset));
}

export async function deletePreset(id) {
  await run('presets', 'readwrite', (s) => s.delete(id));
  await run('images', 'readwrite', (s) => s.delete(id));
}

export function putImage(id, blob) {
  return run('images', 'readwrite', (s) => s.put(blob, id));
}

export function getImage(id) {
  return run('images', 'readonly', (s) => s.get(id));
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
