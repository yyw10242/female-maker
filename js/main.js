import * as presets from './presets.js';
import { mountComposer } from './composer.js';
import { mountEditor } from './editor.js';
import { toast } from './ui.js';

const view = document.getElementById('view');

function applyBrandLanguage() {
  const lang = (navigator.languages?.[0] || navigator.language || 'ko').toLowerCase();
  const ko = lang.startsWith('ko');
  document.documentElement.dataset.brand = ko ? 'ko' : 'en';
  document.title = ko ? '암컷 메이커' : 'FEMALE MAKER';
}

applyBrandLanguage();
let cleanup = null;

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  const debug = params.has('debug') || new URLSearchParams(location.search).has('debug');
  return { name: parts[0] || 'compose', id: parts[1] ? decodeURIComponent(parts[1]) : null, debug };
}

function route() {
  const r = parseRoute();
  if (cleanup) cleanup();
  cleanup = null;
  view.replaceChildren();
  view.className = `view-${r.name}`;
  for (const a of document.querySelectorAll('nav a')) {
    a.classList.toggle('active', a.dataset.route === r.name);
  }
  if (r.name === 'editor') cleanup = mountEditor(view, r);
  else cleanup = mountComposer(view, r);
}

async function start() {
  try {
    await presets.load();
  } catch {
    toast('브라우저 저장소를 열 수 없습니다. 프리셋이 저장되지 않습니다.', 'error');
  }
  window.addEventListener('hashchange', route);
  route();
}

start();
