'use strict';
/* =========================================================
   プレゼン原稿 — カンファ用原稿アプリ
   データは端末内(IndexedDB)に保存し、GitHub の非公開リポジトリへ
   端末内で暗号化(AES-GCM)してから同期する。
   ========================================================= */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- icons ---------------- */
const circ = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6L6 18M6 6l12 12',
  settings: `M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1${circ(14, 6, 2)}${circ(8, 12, 2)}${circ(17, 18, 2)}`,
  camera: `M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2${circ(12, 13, 3)}`,
  photo: 'M15 8h.01M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 16l5-5c.93-.9 2.07-.9 3 0l5 5M14 14l1-1c.93-.9 2.07-.9 3 0l3 3',
  book: 'M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6v13M12 6v13M21 6v13',
  dots: `${circ(5, 12, 1)}${circ(12, 12, 1)}${circ(19, 12, 1)}`,
  'chevron-left': 'M15 6l-6 6l6 6',
  'chevron-right': 'M9 6l6 6l-6 6',
  'chevron-down': 'M6 9l6 6l6-6',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3',
  user: `${circ(12, 7, 4)}M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2`,
  list: 'M9 6h11M9 12h11M9 18h11M5 6v.01M5 12v.01M5 18v.01',
  refresh: 'M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4',
  archive: 'M3 4h18v4H3zM5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4',
  notes: 'M5 3h14v18H5zM9 7h6M9 11h6M9 15h4',
  crop: 'M8 5v10a1 1 0 0 0 1 1h10M5 8h10a1 1 0 0 1 1 1v10',
  square: 'M4 4h16v16H4z',
  pin: 'M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5-1.5l1.5-4l4-4M9 15l-4.5 4.5M14.5 4l5.5 5.5',
  upload: 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 9l5-5l5 5M12 4v12',
  download: 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5l5-5M12 4v12',
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
function applyIcons(root = document) { $$('[data-icon]', root).forEach(el => { el.insertAdjacentHTML('afterbegin', ic(el.dataset.icon)); el.removeAttribute('data-icon'); }); }

/* ---------------- settings ---------------- */
const DEFAULTS = {
  editorFont: 17, presentFont: 26, cpm: 300, infoHidden: false, sidebarDocked: true, lastCase: null,
  ghOwner: '', ghRepo: '', ghToken: '', passphrase: '', geminiKey: '', geminiModel: 'gemini-flash-latest',
};
const S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('cp.settings') || '{}'));
/* 設定は localStorage と IndexedDB の両方に保存する（片方が消えても、もう片方から戻す） */
const saveSettings = () => {
  localStorage.setItem('cp.settings', JSON.stringify(S));
  if (DB.db) DB.put('meta', { ...S }, 'settings').catch(() => {});
};

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('case-presenter', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('cases', { keyPath: 'id' });
        d.createObjectStore('blobs', { keyPath: 'id' });
        d.createObjectStore('meta');
      };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      let out;
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  },
  all: s => DB.tx(s, 'readonly', st => st.getAll()),
  get: (s, k) => DB.tx(s, 'readonly', st => st.get(k)),
  put: (s, v, k) => DB.tx(s, 'readwrite', st => (k === undefined ? st.put(v) : st.put(v, k))),
  del: (s, k) => DB.tx(s, 'readwrite', st => st.delete(k)),
};
const getDeleted = async () => (await DB.get('meta', 'deleted')) || {};
const setDeleted = d => DB.put('meta', d, 'deleted');

/* ---------------- state ---------------- */
let cases = [];
let cur = null;
let tab = 'content';            // 'content' | 'images' | 'memo'
let query = '';
let showArchived = false;
const SHARED_ID = 'shared-memo';  // 症例共通メモ（症例と同じ仕組みで保存・同期する）
const isShared = c => !!c && c.id === SHARED_ID;
const realCases = () => cases.filter(c => !isShared(c));
let prevCaseId = null;
const urlCache = new Map();     // blob id -> object URL

function newCaseObj() {
  const now = Date.now();
  return { id: uid(), title: '', name: '', age: '', sex: '', date: '', archived: false, memoOn: false, content: '', memo: '', images: [], createdAt: now, updatedAt: now };
}
function normalizeCase(c) {
  return Object.assign(newCaseObj(), c, { images: Array.isArray(c.images) ? c.images : [] });
}

/* ---------------- sanitize ---------------- */
const ALLOWED = new Set(['H2', 'UL', 'OL', 'LI', 'DIV', 'P', 'BR', 'B', 'STRONG']);
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = n => {
    [...n.childNodes].forEach(c => {
      if (c.nodeType === 1) {
        if (/^(SCRIPT|STYLE|IMG|IFRAME|OBJECT|VIDEO|AUDIO|SVG|META|LINK)$/.test(c.tagName)) { c.remove(); return; }
        if (/^H[1-6]$/.test(c.tagName) && c.tagName !== 'H2') {
          const h = doc.createElement('h2'); h.append(...c.childNodes); c.replaceWith(h); walk(h); return;
        }
        walk(c);
        if (!ALLOWED.has(c.tagName)) { c.replaceWith(...c.childNodes); return; }
        [...c.attributes].forEach(a => c.removeAttribute(a.name));
      } else if (c.nodeType !== 3) c.remove();
    });
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
const htmlToText = html => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.innerText || d.textContent || ''; };

/* ---------------- helpers: case display ---------------- */
const sexLabel = s => (s === 'M' ? '男性' : s === 'F' ? '女性' : '');
const fmtDate = d => { if (!d) return ''; const [, m, dd] = d.split('-'); return `${+m}/${+dd}`; };
function caseTitle(c) { return (c.title || '').trim() || (c.name || '').trim(); }
function caseSub(c) {
  const parts = [];
  if ((c.title || '').trim() && (c.name || '').trim()) parts.push(c.name.trim());
  if (c.age) parts.push(`${c.age}歳`);
  if (c.sex) parts.push(sexLabel(c.sex));
  let s = parts.join(' ');
  if (c.date) s += (s ? ' · ' : '') + fmtDate(c.date);
  return s;
}
function sortCases(list) {
  return list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.updatedAt - a.updatedAt);
}

/* =========================================================
   UI: sidebar
   ========================================================= */
const wideMQ = matchMedia('(min-width: 900px)');
function isWide() { return wideMQ.matches; }
function applyLayout() {
  document.body.classList.toggle('wide', isWide());
  document.body.classList.toggle('sb-open', isWide() ? S.sidebarDocked : document.body.classList.contains('sb-open-narrow'));
}
function openSidebar() {
  if (isWide()) { S.sidebarDocked = true; saveSettings(); } else document.body.classList.add('sb-open-narrow');
  applyLayout();
}
function closeSidebar() {
  if (isWide()) { S.sidebarDocked = false; saveSettings(); } else document.body.classList.remove('sb-open-narrow');
  applyLayout();
}
const sidebarOpen = () => document.body.classList.contains('sb-open');
wideMQ.addEventListener('change', applyLayout);

function renderList() {
  const q = query.trim().toLowerCase();
  const match = c => !q || [c.title, c.name, htmlToText(c.content), htmlToText(c.memo)].join(' ').toLowerCase().includes(q);
  const active = sortCases(realCases().filter(c => !c.archived && match(c)));
  const archived = sortCases(realCases().filter(c => c.archived && match(c)));
  const item = c => {
    const t = caseTitle(c);
    return `<button class="ci${cur && cur.id === c.id ? ' on' : ''}" data-id="${c.id}">
      <div class="t${t ? '' : ' placeholder'}">${esc(t || '新しい症例')}</div>
      <div class="s">${esc(caseSub(c)) || '&nbsp;'}</div></button>`;
  };
  const sm = cases.find(isShared), smLine = sm ? htmlToText((sm.content || '').replace(/<\/(h2|div|p|li)>|<br>/g, '\n')).split('\n').map(x => x.trim()).find(Boolean) || '' : '';
  let html = `<button class="ci pin-ci${isShared(cur) ? ' on' : ''}" data-id="${SHARED_ID}"><div class="t">${ic('pin')}共通メモ</div><div class="s">${esc(smLine) || '&nbsp;'}</div></button>`;
  html += active.map(item).join('') || `<div class="list-empty">${q ? '見つかりません' : '症例がありません'}</div>`;
  if (archived.length || showArchived) {
    html += `<button class="arch-btn" id="archToggle">${ic(showArchived ? 'chevron-down' : 'chevron-right')}過去の症例（${archived.length}）</button>`;
    if (showArchived) html += archived.map(item).join('');
  }
  $('#caseList').innerHTML = html;
}
$('#caseList').addEventListener('click', e => {
  if (e.target.closest('#archToggle')) { showArchived = !showArchived; renderList(); return; }
  const b = e.target.closest('.ci'); if (!b) return;
  openCase(b.dataset.id);
  if (!isWide()) closeSidebar();
});
$('#search').addEventListener('input', e => { query = e.target.value; renderList(); });
$('#sbToggle').addEventListener('click', () => (sidebarOpen() ? closeSidebar() : openSidebar()));
$('#scrim').addEventListener('click', closeSidebar);
$('#newCase').addEventListener('click', createCase);

/* 共通メモ：ピンで開く／もう一度ピン・「戻る」・右スワイプで直前の原稿へ */
function closeShared() {
  const back = cases.find(c => c.id === prevCaseId && !isShared(c)) || sortCases(realCases().filter(c => !c.archived))[0];
  if (back) { openCase(back.id); return; }
  flushSave().then(() => { cur = null; S.lastCase = null; saveSettings(); renderAll(); });
}
$('#pinBtn').addEventListener('click', () => (isShared(cur) ? closeShared() : openCase(SHARED_ID)));
$('#sharedBack').addEventListener('click', closeShared);
$('#emptyNew').addEventListener('click', createCase);

/* 左端からスワイプで症例リストを出す / 左へスワイプで閉じる */
let swipe = null;
document.addEventListener('touchstart', e => {
  if (!$('#present').hidden || !$('#viewer').hidden || !$('#modal').hidden || e.touches.length !== 1) { swipe = null; return; }
  const t = e.touches[0];
  if (!sidebarOpen() && t.clientX < 30) swipe = { x: t.clientX, y: t.clientY, mode: 'open' };
  else if (sidebarOpen()) swipe = { x: t.clientX, y: t.clientY, mode: 'close' };
  else if (isShared(cur)) swipe = { x: t.clientX, y: t.clientY, mode: 'back' };
  else swipe = null;
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
  if (swipe.mode === 'open' && dx > 45) { openSidebar(); swipe = null; }
  else if (swipe.mode === 'close' && dx < -60) { closeSidebar(); swipe = null; }
  else if (swipe.mode === 'back' && dx > 90) { closeShared(); swipe = null; }
}, { passive: true });
document.addEventListener('touchend', () => { swipe = null; });

/* =========================================================
   UI: case / tabs
   ========================================================= */
async function createCase() {
  await flushSave();
  const c = newCaseObj();
  cases.push(c);
  await DB.put('cases', c);
  if (S.infoHidden) { S.infoHidden = false; saveSettings(); }
  openCase(c.id);
  if (!isWide()) closeSidebar();
  setTimeout(() => $('#fTitle').focus(), 50);
  scheduleSync();
}

async function openCase(id) {
  if (cur && cur.id !== id) await flushSave();
  if (id === SHARED_ID) {
    if (cur && !isShared(cur)) prevCaseId = cur.id;
    if (!cases.some(isShared)) {
      // 新しい端末では空で作る。updatedAt 0 なので、他の端末で書いた内容が同期で優先される
      const m = Object.assign(newCaseObj(), { id: SHARED_ID, title: '共通メモ', createdAt: 0, updatedAt: 0 });
      cases.push(m); await DB.put('cases', m);
    }
    tab = 'content';
  }
  cur = cases.find(c => c.id === id) || null;
  S.lastCase = cur ? cur.id : null; saveSettings();
  if (cur && tab === 'memo' && !cur.memoOn) tab = 'content';
  renderAll();
  $('#scroller').scrollTop = 0;
}

function renderAll() {
  renderList();
  const has = !!cur;
  document.body.classList.toggle('shared-mode', isShared(cur));
  $('#pinBtn').classList.toggle('on', isShared(cur));
  $('#emptyView').hidden = has;
  $('#editView').hidden = !has || tab === 'images';
  $('#imageView').hidden = !has || tab !== 'images';
  $('#readBtn').disabled = !has;
  $('#moreBtn').hidden = !has;
  renderTabs();
  if (!has) return;
  renderInfo();
  if (tab === 'images') renderImages(); else loadEditor();
}

function renderTabs() {
  if (!cur) { $('#tabs').innerHTML = ''; return; }
  const n = cur.images.length;
  let h = `<button class="tab${tab === 'content' ? ' on' : ''}" data-tab="content">${ic('notes')}原稿</button>
    <button class="tab${tab === 'images' ? ' on' : ''}" data-tab="images">${ic('photo')}画像${n ? `<span class="n">${n}</span>` : ''}</button>`;
  h += cur.memoOn
    ? `<button class="tab${tab === 'memo' ? ' on' : ''}" data-tab="memo">メモ</button>`
    : `<button class="tab add" data-tab="add-memo" title="メモタブを追加" aria-label="メモタブを追加">${ic('plus')}</button>`;
  $('#tabs').innerHTML = h;
}
$('#tabs').addEventListener('click', async e => {
  const b = e.target.closest('.tab'); if (!b || !cur) return;
  let t = b.dataset.tab;
  if (t === 'add-memo') { cur.memoOn = true; touch(); t = 'memo'; }
  await switchTab(t);
});
async function switchTab(t) {
  captureEditor();
  await flushSave();
  tab = t;
  renderAll();
}

/* info panel */
function renderInfo() {
  $('#fTitle').value = cur.title || '';
  $('#fName').value = cur.name || '';
  $('#fAge').value = cur.age || '';
  $('#fDate').value = cur.date || '';
  $$('#fSex button').forEach(b => b.classList.toggle('on', b.dataset.v === cur.sex));
  document.body.classList.toggle('info-hidden', S.infoHidden || tab === 'memo' || isShared(cur));
  $('#infoToggle').classList.toggle('on', !S.infoHidden);
  $('#infoToggle').hidden = tab === 'memo';
}
const bindField = (sel, key, fn = v => v) => $(sel).addEventListener('input', e => { if (!cur) return; cur[key] = fn(e.target.value); touch(); renderList(); });
bindField('#fTitle', 'title');
bindField('#fName', 'name');
bindField('#fAge', 'age', v => v.replace(/[^\d０-９]/g, '').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xFEE0)).slice(0, 3));
$('#fAge').addEventListener('blur', () => { if (cur) $('#fAge').value = cur.age; });
bindField('#fDate', 'date');
$('#fSex').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !cur) return;
  cur.sex = cur.sex === b.dataset.v ? '' : b.dataset.v;
  touch(); renderInfo(); renderList();
});
$('#infoToggle').addEventListener('click', () => { S.infoHidden = !S.infoHidden; saveSettings(); renderInfo(); });

/* more menu */
$('#moreBtn').addEventListener('click', e => {
  if (!cur) return;
  const items = [];
  items.push(cur.memoOn ? ['memo-off', 'notes', 'メモタブを消す'] : ['memo-on', 'notes', 'メモタブを追加']);
  items.push(cur.archived ? ['unarchive', 'archive', '過去の症例から戻す'] : ['archive', 'archive', '過去の症例にしまう']);
  items.push(['-']);
  items.push(['delete', 'trash', 'この症例を削除', 'danger-btn']);
  showMenu(e.currentTarget, items, async act => {
    if (act === 'memo-on') { cur.memoOn = true; touch(); await switchTab('memo'); }
    if (act === 'memo-off') {
      if (htmlToText(cur.memo).trim() && !confirm('メモの内容も消えます。よろしいですか？')) return;
      if (tab === 'memo') { tab = 'content'; }
      cur.memoOn = false; cur.memo = ''; touch(); renderAll();
    }
    if (act === 'archive' || act === 'unarchive') { cur.archived = act === 'archive'; touch(); renderList(); toast(cur.archived ? '過去の症例にしまいました' : '戻しました'); }
    if (act === 'delete') {
      if (!confirm(`「${caseTitle(cur) || '新しい症例'}」を削除します。画像も含めて、同期しているすべての端末から消えます。`)) return;
      await deleteCase(cur.id);
    }
  });
});

function showMenu(anchor, items, onPick) {
  const m = $('#menu');
  m.innerHTML = items.map(([a, i, label, cls]) => (a === '-' ? '<hr>' : `<button data-a="${a}" class="${cls || ''}">${ic(i)}${esc(label)}</button>`)).join('');
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 6}px`;
  m.style.left = `${Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8))}px`;
  const close = () => { m.hidden = true; document.removeEventListener('pointerdown', outside, true); };
  const outside = ev => { if (!m.contains(ev.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  m.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; close(); onPick(b.dataset.a); };
}

async function deleteCase(id) {
  const c = cases.find(x => x.id === id); if (!c) return;
  const del = await getDeleted(); del[id] = Date.now(); await setDeleted(del);
  await removeCaseLocal(id);
  cur = null;
  const next = sortCases(realCases().filter(x => !x.archived))[0];
  if (next) openCase(next.id); else renderAll();
  scheduleSync(1500);
}
async function removeCaseLocal(id) {
  const c = cases.find(x => x.id === id);
  if (c) for (const im of c.images) { await DB.del('blobs', im.id); revokeUrl(im.id); }
  await DB.del('cases', id);
  cases = cases.filter(x => x.id !== id);
}

/* =========================================================
   Editor
   ========================================================= */
const editor = $('#editor');
try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch {}
let savedRange = null;
document.addEventListener('selectionchange', () => {
  const sel = getSelection();
  if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
});
function restoreSel() {
  editor.focus({ preventScroll: true });
  if (savedRange && editor.contains(savedRange.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
}
function blockOf(node) {
  while (node && node !== editor) { if (node.nodeType === 1 && /^(H2|DIV|P|LI)$/.test(node.tagName)) return node; node = node.parentNode; }
  return null;
}
function loadEditor() {
  editor.classList.toggle('memo', tab === 'memo');
  editor.classList.toggle('shared', isShared(cur));
  editor.innerHTML = sanitize(cur[tab === 'memo' ? 'memo' : 'content']);
  savedRange = null;
  renderStats();
}
function captureEditor() {
  if (!cur || tab === 'images' || $('#editView').hidden) return;
  cur[tab === 'memo' ? 'memo' : 'content'] = sanitize(editor.innerHTML);
}
editor.addEventListener('input', () => { if (!cur) return; edited = true; touch(); renderStatsSoon(); });
editor.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    const b = blockOf(getSelection().anchorNode);
    if (b && b.tagName === 'H2') {
      setTimeout(() => {
        const nb = blockOf(getSelection().anchorNode);
        if (nb && nb.tagName === 'H2' && !nb.textContent.trim()) document.execCommand('formatBlock', false, '<div>');
      }, 0);
    }
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); }
});
editor.addEventListener('paste', e => {
  e.preventDefault();
  const t = (e.clipboardData || window.clipboardData).getData('text/plain');
  document.execCommand('insertText', false, t);
});
editor.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) e.preventDefault(); });

function keepFocus(btn, fn) {
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', fn);
}
keepFocus($('#btnH'), () => {
  restoreSel();
  const b = blockOf(getSelection().anchorNode);
  const inH = b && b.closest && b.closest('h2');
  document.execCommand('formatBlock', false, inH ? '<div>' : '<h2>');
  editor.dispatchEvent(new Event('input'));
});
keepFocus($('#btnList'), () => {
  restoreSel();
  document.execCommand('insertUnorderedList');
  editor.dispatchEvent(new Event('input'));
});
function applyFonts() {
  document.documentElement.style.setProperty('--fs', `${S.editorFont}px`);
  document.documentElement.style.setProperty('--pfs', `${S.editorFont}px`);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
keepFocus($('#fontDown'), () => { S.editorFont = clamp(S.editorFont - 1, 12, 32); saveSettings(); applyFonts(); });
keepFocus($('#fontUp'), () => { S.editorFont = clamp(S.editorFont + 1, 12, 32); saveSettings(); applyFonts(); });

/* stats: 文字数と発表時間の目安 */
let statsTimer = null;
function renderStatsSoon() { clearTimeout(statsTimer); statsTimer = setTimeout(renderStats, 300); }
function fmtDuration(sec) { sec = Math.round(sec); return `約${Math.floor(sec / 60)}分${sec % 60}秒`; }
function renderStats() {
  if (!cur) return;
  const text = tab === 'content' && !$('#editView').hidden ? editor.innerText : htmlToText(cur.content);
  const n = text.replace(/\s/g, '').length;
  const d = fmtDuration(n / S.cpm * 60);
  $('#stats').innerHTML = tab === 'memo' ? '' : `<span class="st-long">${d}（${n}字）</span><span class="st-short">${d.slice(1)} ${n}字</span>`;
}

/* save */
let saveTimer = null, edited = false;
function touch() {
  if (!cur) return;
  cur.updatedAt = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
  scheduleSync();
}
async function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!cur) return;
  if (edited) { captureEditor(); edited = false; }
  await DB.put('cases', cur);
}

/* =========================================================
   Images
   ========================================================= */
function revokeUrl(id) { const u = urlCache.get(id); if (u) { URL.revokeObjectURL(u); urlCache.delete(id); } }
async function imgUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const rec = await DB.get('blobs', id);
  if (!rec) return '';
  const u = URL.createObjectURL(rec.blob); urlCache.set(id, u); return u;
}
async function renderImages() {
  const g = $('#imgGrid');
  if (!cur.images.length) { g.innerHTML = '<div class="img-empty">検査値やレントゲンなどの画像を追加しておくと、<br>発表中に「画像」ボタンからすぐ出せます</div>'; return; }
  g.innerHTML = cur.images.map((im, i) => `<button class="img-card" data-i="${i}"><div class="th"><img data-id="${im.id}" alt=""></div><div class="nm">${esc(im.name)}</div></button>`).join('');
  for (const img of $$('img[data-id]', g)) { const u = await imgUrl(img.dataset.id); if (u) img.src = u; else img.closest('.th').textContent = '同期待ち'; }
}
$('#imgGrid').addEventListener('click', e => { const c = e.target.closest('.img-card'); if (c) openViewer(+c.dataset.i, true); });
$('#imgInput').addEventListener('change', async e => { await addImages([...e.target.files]); e.target.value = ''; });
const iv = $('#imageView');
iv.addEventListener('dragover', e => { e.preventDefault(); iv.classList.add('drag'); });
iv.addEventListener('dragleave', () => iv.classList.remove('drag'));
iv.addEventListener('drop', async e => { e.preventDefault(); iv.classList.remove('drag'); await addImages([...e.dataTransfer.files]); });

function loadImg(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), i = new Image();
    i.onload = () => { URL.revokeObjectURL(u); res(i); };
    i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('画像を読み込めませんでした')); };
    i.src = u;
  });
}
function canvasFrom(img, max) {
  const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement('canvas');
  c.width = Math.round((img.naturalWidth || img.width) * s); c.height = Math.round((img.naturalHeight || img.height) * s);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
const toBlob = (c, q = 0.85) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
async function addImages(files, targetCase = cur) {
  const imgs = files.filter(f => f.type.startsWith('image/') || /\.(heic|jpe?g|png|gif|webp)$/i.test(f.name));
  if (!imgs.length || !targetCase) return;
  toast('画像を追加しています…');
  for (const f of imgs) {
    try {
      const blob = await toBlob(canvasFrom(await loadImg(f), 2400));
      await storeImage(blob, `画像${targetCase.images.length + 1}`, targetCase);
    } catch (err) { toast(err.message); }
  }
  toast(`${imgs.length}枚追加しました`);
  if (targetCase === cur) { renderTabs(); if (tab === 'images') renderImages(); }
}
async function storeImage(blob, name, c = cur) {
  const id = uid();
  await DB.put('blobs', { id, blob });
  c.images.push({ id, name, type: 'image/jpeg', createdAt: Date.now() });
  c.updatedAt = Date.now();
  await DB.put('cases', c);
  scheduleSync();
}

/* viewer with pinch zoom */
let vList = [], vIdx = 0, vEditable = false;
const vz = { s: 1, x: 0, y: 0, ptrs: new Map(), start: null, lastTap: 0 };
async function openViewer(i, editable, list = cur.images) {
  vList = list; vIdx = i; vEditable = editable;
  $('#viewer').hidden = false;
  await showViewerImage();
}
async function showViewerImage() {
  const im = vList[vIdx]; if (!im) return closeViewer();
  resetZoom();
  $('#vImg').src = await imgUrl(im.id);
  $('#vName').value = im.name;
  $('#vName').readOnly = !vEditable;
  $('#vDelete').hidden = !vEditable;
  $('#vCount').textContent = vList.length > 1 ? `${vIdx + 1} / ${vList.length}` : '';
  $('#vPrev').hidden = vIdx === 0;
  $('#vNext').hidden = vIdx >= vList.length - 1;
}
function closeViewer() { $('#viewer').hidden = true; $('#vImg').removeAttribute('src'); if (cur && tab === 'images') renderImages(); }
function stepViewer(d) { const n = vIdx + d; if (n >= 0 && n < vList.length) { vIdx = n; showViewerImage(); } }
$('#vClose').addEventListener('click', closeViewer);
$('#vPrev').addEventListener('click', () => stepViewer(-1));
$('#vNext').addEventListener('click', () => stepViewer(1));
$('#vName').addEventListener('change', e => { const im = vList[vIdx]; if (!im || !vEditable) return; im.name = e.target.value.trim() || im.name; touch(); });
$('#vDelete').addEventListener('click', async () => {
  const im = vList[vIdx]; if (!im || !confirm(`「${im.name}」を削除しますか？`)) return;
  cur.images = cur.images.filter(x => x.id !== im.id);
  vList = cur.images;
  await DB.del('blobs', im.id); revokeUrl(im.id);
  touch(); renderTabs();
  if (!vList.length) closeViewer(); else { vIdx = Math.min(vIdx, vList.length - 1); showViewerImage(); }
});
function resetZoom() { vz.s = 1; vz.x = 0; vz.y = 0; applyZoom(); }
function applyZoom() { $('#vImg').style.transform = `translate(${vz.x}px, ${vz.y}px) scale(${vz.s})`; }
const stage = $('#vStage');
const mid = () => { const p = [...vz.ptrs.values()]; return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) }; };
stage.addEventListener('pointerdown', e => {
  stage.setPointerCapture(e.pointerId);
  vz.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  vz.start = { s: vz.s, x: vz.x, y: vz.y, px: e.clientX, py: e.clientY, m: vz.ptrs.size === 2 ? mid() : null, moved: false };
});
stage.addEventListener('pointermove', e => {
  if (!vz.ptrs.has(e.pointerId)) return;
  vz.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const st = vz.start; if (!st) return;
  if (vz.ptrs.size === 2 && st.m) {
    const m = mid();
    vz.s = clamp(st.s * m.d / st.m.d, 1, 6);
    vz.x = st.x + (m.x - st.m.x); vz.y = st.y + (m.y - st.m.y);
    st.moved = true; applyZoom();
  } else if (vz.ptrs.size === 1) {
    const dx = e.clientX - st.px, dy = e.clientY - st.py;
    if (Math.abs(dx) + Math.abs(dy) > 6) st.moved = true;
    if (vz.s > 1) { vz.x = st.x + dx; vz.y = st.y + dy; applyZoom(); }
  }
});
const endPtr = e => {
  const st = vz.start;
  vz.ptrs.delete(e.pointerId);
  if (vz.s <= 1.02) { vz.s = 1; vz.x = 0; vz.y = 0; applyZoom(); }
  if (st && vz.ptrs.size === 0) {
    const dx = e.clientX - st.px;
    if (st.s === 1 && vz.s === 1 && !st.m && Math.abs(dx) > 60) stepViewer(dx < 0 ? 1 : -1);
    else if (!st.moved && e.type === 'pointerup') {
      const now = Date.now();
      if (now - vz.lastTap < 300) { if (vz.s > 1) resetZoom(); else { vz.s = 2.5; applyZoom(); } vz.lastTap = 0; } else vz.lastTap = now;
    }
  }
  if (vz.ptrs.size === 1) { const p = [...vz.ptrs.values()][0]; vz.start = { s: vz.s, x: vz.x, y: vz.y, px: p.x, py: p.y, m: null, moved: true }; }
};
stage.addEventListener('pointerup', endPtr);
stage.addEventListener('pointercancel', endPtr);
stage.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey) { vz.s = clamp(vz.s * Math.exp(-e.deltaY / 100), 1, 6); }
  else if (vz.s > 1) { vz.x -= e.deltaX; vz.y -= e.deltaY; }
  if (vz.s <= 1.02) { vz.s = 1; vz.x = 0; vz.y = 0; }
  applyZoom();
}, { passive: false });

/* =========================================================
   Present mode
   ========================================================= */
let wakeLock = null, timer = { start: 0, acc: 0, run: false, h: null };
async function enterPresent() {
  if (!cur) return;
  captureEditor(); await flushSave();
  const info = [cur.name, cur.age ? `${cur.age}歳` : '', sexLabel(cur.sex)].filter(Boolean).join('　');
  $('#pBody').innerHTML = (info ? `<div class="p-info">${esc(info)}</div>` : '') + sanitize(cur.content);
  $('#pMemo').hidden = !cur.memoOn;
  $('#pImages').querySelector('span:last-child').textContent = cur.images.length ? `画像 ${cur.images.length}` : '画像';
  $('#present').hidden = false;
  $('#pScroll').scrollTop = 0;
  closeSidebar();
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
function exitPresent() {
  $('#present').hidden = true; $('#sheet').hidden = true;
  try { wakeLock?.release(); } catch {} wakeLock = null;
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && !$('#present').hidden && !wakeLock) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
});
$('#readBtn').addEventListener('click', enterPresent);
$('#pExit').addEventListener('click', exitPresent);
$('#pFontDown').addEventListener('click', () => { S.editorFont = clamp(S.editorFont - 1, 12, 32); saveSettings(); applyFonts(); });
$('#pFontUp').addEventListener('click', () => { S.editorFont = clamp(S.editorFont + 1, 12, 32); saveSettings(); applyFonts(); });
function timerText() {
  const ms = timer.acc + (timer.run ? Date.now() - timer.start : 0), s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function renderTimer() { const b = $('#pTimer'); b.textContent = timerText(); b.classList.toggle('run', timer.run); }
$('#pTimer').addEventListener('click', () => {
  if (timer.run) { timer.acc += Date.now() - timer.start; timer.run = false; clearInterval(timer.h); }
  else { timer.start = Date.now(); timer.run = true; timer.h = setInterval(renderTimer, 500); }
  renderTimer();
});
$('#pTimerReset').addEventListener('click', () => { clearInterval(timer.h); timer = { start: 0, acc: 0, run: false, h: null }; renderTimer(); });

async function openSheet(kind) {
  const body = $('#sheetBody');
  $('#sheet').hidden = false;
  if (kind === 'images') {
    $('#sheetTitle').textContent = '画像';
    body.className = 'grid';
    if (!cur.images.length) { body.innerHTML = '<div class="img-empty">画像はありません</div>'; return; }
    body.innerHTML = cur.images.map((im, i) => `<button class="img-card" data-i="${i}"><div class="th"><img data-id="${im.id}" alt=""></div><div class="nm">${esc(im.name)}</div></button>`).join('');
    for (const img of $$('img[data-id]', body)) { const u = await imgUrl(img.dataset.id); if (u) img.src = u; }
  } else {
    $('#sheetTitle').textContent = 'メモ';
    body.className = '';
    body.innerHTML = `<div class="memo-view">${sanitize(cur.memo) || '<span style="color:var(--muted)">メモはありません</span>'}</div>`;
  }
}
$('#pImages').addEventListener('click', () => openSheet('images'));
$('#pMemo').addEventListener('click', () => openSheet('memo'));
$('#sheetClose').addEventListener('click', () => { $('#sheet').hidden = true; });
$('.sheet-scrim').addEventListener('click', () => { $('#sheet').hidden = true; });
$('#sheetBody').addEventListener('click', e => { const c = e.target.closest('.img-card'); if (c) openViewer(+c.dataset.i, false); });

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#menu').hidden) { $('#menu').hidden = true; return; }
    if (!$('#viewer').hidden) { closeViewer(); return; }
    if (!$('#sheet').hidden) { $('#sheet').hidden = true; return; }
    if (!$('#present').hidden) { exitPresent(); return; }
  }
  if (!$('#viewer').hidden && document.activeElement !== $('#vName')) {
    if (e.key === 'ArrowLeft') stepViewer(-1);
    if (e.key === 'ArrowRight') stepViewer(1);
  }
});

/* =========================================================
   Modal / toast
   ========================================================= */
let modalUrl = null;
function openModal(html, cls = '') {
  const c = $('#modalCard');
  if (modalUrl) { URL.revokeObjectURL(modalUrl); modalUrl = null; }
  c.className = `modal-card ${cls}`; c.innerHTML = html; applyIcons(c); $('#modal').hidden = false; return c;
}
function closeModal() { $('#modal').hidden = true; $('#modalCard').innerHTML = ''; $('#modalCard').className = 'modal-card'; if (modalUrl) { URL.revokeObjectURL(modalUrl); modalUrl = null; } }
let toastTimer = null;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms); }

/* =========================================================
   OCR (Gemini)
   ========================================================= */
const OCR_PROMPT = `あなたは日本の医療現場の文書を文字起こしする専門家です。画像内の文字を正確に書き起こしてください。

ルール:
- 医学用語、薬剤名（商品名・一般名・剤形・規格・屋号）、検査項目名、単位、略語（HbA1c, eGFR, CKD, LDL-C, AST, ALT, CRP など）は、文字認識の誤りを医学的な文脈から正しく補正する（例: HbAlc→HbA1c, mg/dl→mg/dL, 0とO・1とl・カタカナの取り違え）
- 数値は画像のとおりに書き、推測で変えない。読めない箇所は「□」にする
- 書かれていない内容を追加・要約・解釈しない
- 改行・段落・箇条書きの構造を保つ。箇条書きは行頭を「・」にする。【】の見出しはそのまま
- 表は1行ごとに「項目 値 単位」のように半角スペース区切りで書く
- 患者の氏名・患者ID・生年月日・住所・電話番号と思われる文字列は書き起こさず「＊＊＊」に置き換える
- 電子カルテ画面の枠部分は書き起こさない：利用者名・ログインユーザー、端末名、記載日時・記録日時・更新日時、記載者・作成者、診療科・病棟などのヘッダー情報、画面タイトル、タブ、メニュー、ボタン、ページ番号。本文（診療記録・検査結果・処方などの中身）だけを書き起こす。ただし検査日や処方日など、本文の中にある日付は残す
- 出力は書き起こしたテキストのみ。前置き、説明、コードブロック記号は付けない`;

let ocrTarget = 'content';
$('#ocrBtn').addEventListener('mousedown', e => e.preventDefault());
$('#ocrBtn').addEventListener('click', () => {
  if (!S.geminiKey) { toast('設定で Gemini APIキーを入力してください', 3000); openSettings(); return; }
  ocrTarget = tab;
  // iPhone・iPad はアプリ内カメラ（シャッター音なし）。Mac などは写真を選ぶ
  if (matchMedia('(pointer: coarse)').matches && navigator.mediaDevices?.getUserMedia) openCamera();
  else $('#ocrInput').click();
});

/* アプリ内カメラ：映像の1コマを切り出すので、標準カメラのシャッター音が鳴らない */
async function openCamera() {
  const cam = document.createElement('div');
  cam.id = 'cam';
  cam.innerHTML = `
    <video id="camVideo" playsinline muted autoplay></video>
    <div class="cam-msg" id="camMsg">カメラを起動中…</div>
    <div class="cam-bar">
      <button class="cam-side" data-act="pick">写真から選ぶ</button>
      <button class="cam-shutter" data-act="shot" aria-label="撮影"></button>
      <button class="cam-side" data-act="close">キャンセル</button>
    </div>`;
  document.body.append(cam);
  const video = $('#camVideo', cam);
  let stream = null;
  const close = () => { stream?.getTracks().forEach(t => t.stop()); cam.remove(); };
  cam.addEventListener('click', async e => {
    const a = e.target.closest('button')?.dataset.act; if (!a) return;
    if (a === 'close') close();
    if (a === 'pick') { close(); $('#ocrInput').click(); }
    if (a === 'shot') {
      if (!video.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      cam.classList.add('flash');
      close();
      try { await openOcr(c); } catch (err) { toast(err.message); }
    }
  });
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }
    });
    if (!cam.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    $('#camMsg', cam).hidden = true;
  } catch (err) {
    $('#camMsg', cam).textContent = err.name === 'NotAllowedError'
      ? 'カメラの使用が許可されていません。設定アプリ →「Safari」→「カメラ」で許可するか、「写真から選ぶ」を使ってください。'
      : 'カメラを起動できませんでした。「写真から選ぶ」を使ってください。';
  }
}
$('#ocrInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { await openOcr(await loadImg(f)); } catch (err) { toast(err.message); }
});

async function openOcr(img) {
  const full = canvasFrom(img, 2400);
  const FW = full.width, FH = full.height;
  const card = openModal(`
    <h3>写真から文字起こし</h3>
    <div class="crop-tools">
      <button class="tb" data-mode="crop">${ic('crop')}切り抜き</button>
    </div>
    <div class="crop-wrap"><canvas id="cropCv"></canvas></div>
    <label class="check"><input type="checkbox" id="ocrKeep"> この画像を「画像」にも保存する</label>
    <div class="err" id="ocrErr"></div>
    <div class="actions"><button class="secondary" data-act="cancel">キャンセル</button><button class="primary" data-act="send">文字起こし</button></div>`, 'crop');

  const cv = $('#cropCv', card), ctx = cv.getContext('2d');
  const wrap = cv.parentElement;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const VW = Math.max(200, wrap.clientWidth), VH = Math.max(260, Math.min(innerHeight - 380, 900));
  cv.style.width = VW + 'px'; cv.style.height = VH + 'px';
  cv.width = Math.round(VW * dpr); cv.height = Math.round(VH * dpr);

  // 表示変換: 画面座標 = 画像座標 * z + (ox, oy)
  const fitZ = Math.min(VW / FW, VH / FH);
  let z, ox, oy;
  const fit = () => { z = fitZ; ox = (VW - FW * z) / 2; oy = (VH - FH * z) / 2; };
  fit();
  const clampView = () => {
    z = Math.max(fitZ, Math.min(fitZ * 10, z));
    const w = FW * z, h = FH * z;
    ox = w <= VW ? (VW - w) / 2 : Math.min(0, Math.max(VW - w, ox));
    oy = h <= VH ? (VH - h) / 2 : Math.min(0, Math.max(VH - h, oy));
  };
  const toImg = p => ({ x: (p.x - ox) / z, y: (p.y - oy) / z });
  const clampPt = p => ({ x: Math.max(0, Math.min(FW, p.x)), y: Math.max(0, Math.min(FH, p.y)) });
  const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  let mode = 'move', crop = null, masks = [], drag = null;
  const ops = [];

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, VW, VH);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    ctx.drawImage(full, 0, 0);
    ctx.fillStyle = '#000';
    masks.forEach(m => ctx.fillRect(m.x, m.y, m.w, m.h));
    if (drag?.kind === 'mask') { ctx.fillStyle = 'rgba(0,0,0,.8)'; ctx.fillRect(drag.r.x, drag.r.y, drag.r.w, drag.r.h); }
    const r = crop;
    if (r) {
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(0, 0, FW, r.y); ctx.fillRect(0, r.y + r.h, FW, FH - r.y - r.h);
      ctx.fillRect(0, r.y, r.x, r.h); ctx.fillRect(r.x + r.w, r.y, FW - r.x - r.w, r.h);
      // 枠と角は画面座標で描く（拡大しても線の太さが変わらない）
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = r.x * z + ox, y = r.y * z + oy, w = r.w * z, h = r.h * z;
      ctx.strokeStyle = '#2fc7a5'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
      if (mode === 'crop') {
        ctx.lineWidth = 5; const L = Math.min(22, w / 3, h / 3);
        [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([px, py, sx, sy]) => {
          ctx.beginPath(); ctx.moveTo(px + sx * L, py); ctx.lineTo(px, py); ctx.lineTo(px, py + sy * L); ctx.stroke();
        });
      }
    }
  };
  draw();

  // 枠のどこを掴んだか（画面座標で判定、指で掴みやすいよう余裕をとる）
  const hit = s => {
    if (!crop) return 'new';
    const t = 26, x = crop.x * z + ox, y = crop.y * z + oy, w = crop.w * z, h = crop.h * z;
    const inX = s.x > x - t && s.x < x + w + t, inY = s.y > y - t && s.y < y + h + t;
    let k = '';
    if (inX && Math.abs(s.y - y) < t) k += 'n'; else if (inX && Math.abs(s.y - (y + h)) < t) k += 's';
    if (inY && Math.abs(s.x - x) < t) k += 'w'; else if (inY && Math.abs(s.x - (x + w)) < t) k += 'e';
    if (k) return k;
    if (s.x > x && s.x < x + w && s.y > y && s.y < y + h) return 'move';
    return 'new';
  };

  const pts = new Map();
  let pinch = null;
  const scr = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const pinchInfo = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  const cancelDrag = () => {
    if (drag?.kind && drag.start !== undefined && drag.kind !== 'mask' && drag.kind !== 'pan') crop = drag.start;
    drag = null;
  };

  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {}
    pts.set(e.pointerId, scr(e));
    if (pts.size === 2) {
      cancelDrag();
      const { d, m } = pinchInfo();
      pinch = { d0: d, z0: z, anchor: toImg(m) };
      draw(); return;
    }
    if (pts.size > 2) return;
    const s = scr(e), p = clampPt(toImg(s));
    if (mode === 'move') drag = { kind: 'pan', s0: s, ox0: ox, oy0: oy };
    else if (mode === 'mask') drag = { kind: 'mask', o: p, r: norm(p, p) };
    else { const k = hit(s); drag = { kind: k, o: p, start: crop ? { ...crop } : null }; }
  });

  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) {
      if (mode === 'crop' && e.pointerType === 'mouse') { const k = hit(scr(e)); cv.style.cursor = k === 'move' ? 'move' : k === 'new' ? 'crosshair' : k + '-resize'; }
      return;
    }
    pts.set(e.pointerId, scr(e));
    if (pinch && pts.size >= 2) {
      const { d, m } = pinchInfo();
      z = pinch.z0 * d / pinch.d0;
      z = Math.max(fitZ, Math.min(fitZ * 10, z));
      ox = m.x - pinch.anchor.x * z; oy = m.y - pinch.anchor.y * z;
      clampView(); draw(); return;
    }
    if (!drag) return;
    const s = scr(e), p = clampPt(toImg(s));
    if (drag.kind === 'pan') { ox = drag.ox0 + s.x - drag.s0.x; oy = drag.oy0 + s.y - drag.s0.y; clampView(); }
    else if (drag.kind === 'mask') drag.r = norm(drag.o, p);
    else if (drag.kind === 'new') { const r = norm(drag.o, p); if (r.w * z > 12 && r.h * z > 12) { crop = r; drag.drew = true; } }
    else {
      const s0 = drag.start, dx = p.x - drag.o.x, dy = p.y - drag.o.y, MIN = 20 / z;
      if (drag.kind === 'move') {
        crop = { ...s0, x: Math.max(0, Math.min(FW - s0.w, s0.x + dx)), y: Math.max(0, Math.min(FH - s0.h, s0.y + dy)) };
      } else {
        let l = s0.x, t = s0.y, r = s0.x + s0.w, b = s0.y + s0.h;
        if (drag.kind.includes('w')) l = Math.min(r - MIN, Math.max(0, l + dx));
        if (drag.kind.includes('e')) r = Math.max(l + MIN, Math.min(FW, r + dx));
        if (drag.kind.includes('n')) t = Math.min(b - MIN, Math.max(0, t + dy));
        if (drag.kind.includes('s')) b = Math.max(t + MIN, Math.min(FH, b + dy));
        crop = { x: l, y: t, w: r - l, h: b - t };
      }
    }
    draw();
  });

  const up = e => {
    pts.delete(e.pointerId);
    if (pinch) { if (pts.size < 2) pinch = null; return; }
    if (!drag) return;
    if (drag.kind === 'mask') { const r = drag.r; if (r.w * z > 8 && r.h * z > 8) { masks.push(r); ops.push({ t: 'mask' }); } }
    else if (drag.kind === 'new' && !drag.drew && drag.start) { crop = null; ops.push({ t: 'crop', prev: drag.start }); }
    else if (drag.kind !== 'pan' && JSON.stringify(drag.start) !== JSON.stringify(crop)) ops.push({ t: 'crop', prev: drag.start });
    drag = null; draw();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  // Mac: トラックパッドのピンチ（ctrl+ホイール）で拡大、2本指スクロールで移動
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const s = scr(e);
    if (e.ctrlKey) { const a = toImg(s); z = z * Math.exp(-e.deltaY / 100); z = Math.max(fitZ, Math.min(fitZ * 10, z)); ox = s.x - a.x * z; oy = s.y - a.y * z; }
    else { ox -= e.deltaX; oy -= e.deltaY; }
    clampView(); draw();
  }, { passive: false });
  // Safari のジェスチャーでページ全体が拡大されないようにする
  ['gesturestart', 'gesturechange'].forEach(t => cv.addEventListener(t, e => e.preventDefault()));
  // ダブルタップで全体表示に戻す（ピンチや移動の指離しは数えない）
  let lastTap = 0, tap = null, multi = false;
  cv.addEventListener('pointerdown', e => {
    if (pts.size > 1) multi = true;
    tap = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
  });
  cv.addEventListener('pointerup', e => {
    const was = multi; if (pts.size === 0) multi = false;
    if (mode !== 'move' || e.pointerType === 'mouse' || was || !tap) { lastTap = 0; return; }
    const still = Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10 && Date.now() - tap.t < 300;
    tap = null;
    if (!still) { lastTap = 0; return; }
    const now = Date.now(); if (now - lastTap < 350) { fit(); draw(); lastTap = 0; } else lastTap = now;
  });

  card.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mode) {
      mode = mode === b.dataset.mode ? 'move' : b.dataset.mode;
      $$('[data-mode]', card).forEach(x => x.classList.toggle('on', x.dataset.mode === mode));
      cv.style.cursor = mode === 'move' ? 'grab' : 'crosshair';
      draw(); return;
    }
    const a = b.dataset.act;
    if (a === 'undo') { const op = ops.pop(); if (op?.t === 'crop') crop = op.prev; else if (op?.t === 'mask') masks.pop(); draw(); }
    if (a === 'reset') { crop = null; masks = []; ops.length = 0; fit(); draw(); }
    if (a === 'cancel') closeModal();
    if (a === 'send') {
      const work = document.createElement('canvas'); work.width = FW; work.height = FH;
      const wx = work.getContext('2d'); wx.drawImage(full, 0, 0); wx.fillStyle = '#000';
      masks.forEach(m => wx.fillRect(m.x, m.y, m.w, m.h));
      let out = work;
      if (crop && crop.w > 4 && crop.h > 4) {
        out = document.createElement('canvas'); out.width = Math.round(crop.w); out.height = Math.round(crop.h);
        out.getContext('2d').drawImage(work, crop.x, crop.y, crop.w, crop.h, 0, 0, out.width, out.height);
      }
      const keep = $('#ocrKeep', card).checked;
      if (keep && cur) await storeImage(await toBlob(out, 0.9), `文字起こし元${cur.images.length + 1}`);
      // 送信用は長辺1600pxに縮小（文字は十分読めて、AIの処理が速くなる）
      runOcr(await toBlob(canvasFrom(out, 1600), 0.85));
    }
  });
}

async function runOcr(blob) {
  const card = openModal(`<h3>写真から文字起こし</h3><div class="spinner">文字を読み取っています… <span id="ocrSec"></span></div>`);
  const t0 = Date.now();
  const tick = setInterval(() => { const el = $('#ocrSec', card); if (el) el.textContent = `${Math.floor((Date.now() - t0) / 1000)}秒`; }, 500);
  try {
    const text = await geminiOcr(blob, s => { const sp = $('.spinner', card); if (sp && sp.firstChild) sp.firstChild.textContent = `${s} `; });
    clearInterval(tick);
    showOcrResult(text, blob);
  } catch (err) {
    clearInterval(tick);
    card.innerHTML = `<h3>写真から文字起こし</h3><div class="err">${esc(err.message)}</div>
      <div class="actions"><button class="secondary" id="ocrClose">閉じる</button><button class="primary" id="ocrRetry">再試行</button></div>`;
    $('#ocrClose', card).onclick = closeModal;
    $('#ocrRetry', card).onclick = () => runOcr(blob);
  }
}
async function blobToB64(blob) { return b64enc(new Uint8Array(await blob.arrayBuffer())); }
/* AIの「考える時間」を最小にして速くする。モデルの世代で指定方法が違うので、通る設定を順に試して覚えておく */
const THINK_OPTIONS = [{ thinkingBudget: 0 }, { thinkingLevel: 'minimal' }, { thinkingLevel: 'low' }, null];
/* 混雑(503など)の時は少し待って再試行し、それでもだめなら軽量モデルに切り替える */
const FALLBACK_MODEL = 'gemini-flash-lite-latest';
const RETRYABLE = s => s === 500 || s === 502 || s === 503 || s === 504;
async function geminiOcr(blob, onStatus = () => {}) {
  const data = await blobToB64(blob);
  const main = (S.geminiModel || 'gemini-flash-latest').trim();
  const models = [...new Set([main, FALLBACK_MODEL])];
  let lastErr;
  for (const model of models) {
    if (model !== main) onStatus('混雑しているため、軽量モデルで読み取っています…');
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await geminiOnce(model, data); }
      catch (e) {
        lastErr = e;
        if (RETRYABLE(e.status) && attempt < 2) { onStatus('混雑しているため再試行しています…'); await sleep(1500 * (attempt + 1)); continue; }
        if (RETRYABLE(e.status) || e.status === 429) break;   // 次のモデルへ
        throw e;
      }
    }
  }
  throw lastErr;
}
async function geminiOnce(model, data) {
  const key = `${model}`;
  let idx = S.geminiThink?.[key] ?? 0;
  let r, msg = '';
  for (; idx < THINK_OPTIONS.length; idx++) {
    const cfg = { temperature: 0, ...(THINK_OPTIONS[idx] ? { thinkingConfig: THINK_OPTIONS[idx] } : {}) };
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.geminiKey.normalize('NFKC').replace(/[^\x21-\x7e]/g, '') },
      body: JSON.stringify({ contents: [{ parts: [{ text: OCR_PROMPT }, { inline_data: { mime_type: 'image/jpeg', data } }] }], generationConfig: cfg }),
    });
    if (r.ok) break;
    msg = ''; try { msg = (await r.json()).error?.message || ''; } catch {}
    if (!(r.status === 400 && /think/i.test(msg))) break;   // 「考える設定」が原因の時だけ次を試す
  }
  if (r.ok && (S.geminiThink?.[key] ?? -1) !== idx) { S.geminiThink = { ...(S.geminiThink || {}), [key]: idx }; saveSettings(); }
  if (!r.ok) {
    const err = m => Object.assign(new Error(m), { status: r.status });
    if (r.status === 429) throw err('無料枠の利用上限に達しました。1〜2分おいて再試行してください。\n' + msg);
    if (RETRYABLE(r.status)) throw err('Googleのサーバーが混雑しています。少し待ってから「再試行」を押してください。');
    if (r.status === 400 || r.status === 403) throw err('APIキーまたはモデル名を確認してください。\n' + msg);
    if (r.status === 404) throw err(`モデル「${model}」が見つかりません。設定でモデル名を変更してください。\n` + msg);
    throw err(`文字起こしに失敗しました（${r.status}）\n${msg}`);
  }
  const j = await r.json();
  const text = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!text) throw new Error('文字を読み取れませんでした');
  return text.replace(/^```[a-z]*\n?|\n?```$/g, '');
}
function showOcrResult(text, blob) {
  const card = openModal(`
    <div class="ocr-head"><h3>読み取り結果</h3><span class="note">間違いがあれば直してから挿入してください。行頭「・」は箇条書き、【】の行は見出しになります。</span></div>
    <div class="ocr-body">
      ${blob ? '<div class="ocr-src"><img id="ocrImg" alt="読み取った画像"></div>' : ''}
      <textarea id="ocrText" spellcheck="false"></textarea>
    </div>
    <div class="actions"><button class="secondary" id="ocrCancel">キャンセル</button><button class="secondary" id="ocrCopy">コピー</button><button class="primary" id="ocrInsert">${ocrTarget === 'memo' ? 'メモ' : '原稿'}に挿入</button></div>`, 'big');
  if (blob) { modalUrl = URL.createObjectURL(blob); $('#ocrImg', card).src = modalUrl; $('#ocrImg', card).onclick = () => $('.ocr-src', card).classList.toggle('zoom'); }
  $('#ocrText', card).value = text;
  $('#ocrCancel', card).onclick = closeModal;
  $('#ocrCopy', card).onclick = async () => { try { await navigator.clipboard.writeText($('#ocrText', card).value); toast('コピーしました'); } catch { toast('コピーできませんでした'); } };
  $('#ocrInsert', card).onclick = async () => {
    const t = $('#ocrText', card).value;
    closeModal();
    if (tab !== ocrTarget) await switchTab(ocrTarget);
    insertTextBlocks(t);
  };
}
function textToHtml(t) {
  const lines = t.replace(/\r/g, '').split('\n');
  let html = '', inList = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = line.match(/^\s*[・•\-*]\s*(.*)$/);
    if (m) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${esc(m[1]) || '<br>'}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (/^\s*【[^】]+】\s*$/.test(line)) html += `<h2>${esc(line.trim())}</h2>`;
    else html += `<div>${esc(line) || '<br>'}</div>`;
  }
  if (inList) html += '</ul>';
  return html;
}
function insertTextBlocks(t) {
  const html = textToHtml(t);
  editor.focus({ preventScroll: true });
  if (savedRange && editor.contains(savedRange.startContainer)) { restoreSel(); document.execCommand('insertHTML', false, html); }
  else { editor.insertAdjacentHTML('beforeend', html); }
  edited = true; touch(); renderStats();
  toast('挿入しました');
}

/* =========================================================
   Crypto + GitHub sync
   ========================================================= */
const te = new TextEncoder(), td = new TextDecoder();
function b64enc(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function b64dec(s) { const bin = atob(s.replace(/\s/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
let cryptoKey = null, keyFor = '';
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encrypt(u8) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, u8));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
}
async function decrypt(u8) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, cryptoKey, u8.slice(12))); }
const encJSON = async o => encrypt(te.encode(JSON.stringify(o)));
const decJSON = async u8 => JSON.parse(td.decode(await decrypt(u8)));

const GH = {
  url: p => `https://api.github.com/repos/${encodeURIComponent(S.ghOwner.trim())}/${encodeURIComponent(S.ghRepo.trim())}/contents/${p}`,
  headers: accept => ({ Authorization: `Bearer ${S.ghToken.normalize('NFKC').replace(/[^\x21-\x7e]/g, '')}`, Accept: accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }),
  async err(r) {
    let m = ''; try { m = (await r.json()).message || ''; } catch {}
    const map = { 401: 'GitHubトークンが無効です', 403: 'GitHubトークンの権限が足りないか、利用制限中です', 404: 'リポジトリが見つかりません（名前とトークンの権限を確認）' };
    const e = new Error(map[r.status] ? `${map[r.status]}（${m}）` : `GitHub ${r.status} ${m}`); e.status = r.status; return e;
  },
  async getJSON(p) {
    const r = await fetch(`${GH.url(p)}?_=${Date.now()}`, { headers: GH.headers(), cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw await GH.err(r);
    return r.json();
  },
  /* 暗号化したバイト列は base64 の「ASCII文字列」として保存する。
     バイナリのまま置くと、GitHub が文字コードを推測して変換したものを返すことがあり、復号できなくなるため。 */
  async getRaw(p) {
    const r = await fetch(`${GH.url(p)}?_=${Date.now()}`, { headers: GH.headers('application/vnd.github.raw+json'), cache: 'no-store' });
    if (!r.ok) throw await GH.err(r);
    return unwrapText(new Uint8Array(await r.arrayBuffer()));
  },
  async put(p, u8, sha) {
    const r = await fetch(GH.url(p), { method: 'PUT', headers: { ...GH.headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'sync', content: b64enc(te.encode(b64enc(u8))), ...(sha ? { sha } : {}) }) });
    if (!r.ok) throw await GH.err(r);
    return (await r.json()).content.sha;
  },
  async putSafe(p, u8, sha) {
    try { return await GH.put(p, u8, sha); } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      const meta = await GH.getJSON(p);
      return GH.put(p, u8, meta?.sha);
    }
  },
  async del(p, sha) {
    try {
      const r = await fetch(GH.url(p), { method: 'DELETE', headers: { ...GH.headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'sync', sha }) });
      if (!r.ok && r.status !== 404) throw await GH.err(r);
    } catch (e) { console.warn('delete failed', p, e); }
  },
};

const syncConfigured = () => !!(S.ghOwner.trim() && S.ghRepo.trim() && S.ghToken.trim() && S.passphrase);
let syncing = null, syncAgain = false, syncTimer = null, lastSyncAt = 0;
function scheduleSync(ms = 6000) { if (!syncConfigured()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
function setSync(state, msg = '') {
  const b = $('#syncBtn'); b.className = `sync ${state}`;
  const t = { off: '同期オフ（設定してください）', busy: '同期中…', ok: `同期済み ${new Date(lastSyncAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}`, err: `同期エラー：${msg}` }[state];
  $('#syncText').textContent = t; b.title = t;
}
function syncNow() {
  if (!syncConfigured()) { setSync('off'); return Promise.resolve(); }
  if (syncing) { syncAgain = true; return syncing; }
  clearTimeout(syncTimer);
  syncing = (async () => {
    try {
      setSync('busy');
      await flushSave();
      await doSync();
      lastSyncAt = Date.now();
      setSync('ok');
    } catch (e) {
      console.error(e);
      const m = !navigator.onLine ? 'オフラインです'
        : e instanceof TypeError ? `通信できませんでした（${e.message}）。トークンを貼り直すか、通信環境を確認してください`
        : e.message;
      setSync('err', m);
    } finally {
      syncing = null;
      if (syncAgain) { syncAgain = false; setTimeout(syncNow, 300); }
    }
  })();
  return syncing;
}
/* 目録(manifest.enc) = base64("CP03" + salt(16) + 暗号文) */
const MAGIC = te.encode('CP03');
const passErr = () => new Error(`暗号化パスワードが他の端末と違います（この端末のパスワードは${S.passphrase.length}文字）`);
const oldFormatErr = () => new Error('同期データが古い形式のため読めません。下の「同期データを作り直す」を押してください（暗号化パスワードの確認も）');
function unwrapText(u8) {
  const s = td.decode(u8).trim();
  if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) throw oldFormatErr();
  return b64dec(s);
}
const keyCache = new Map();
async function useSalt(salt) {
  const k = `${b64enc(salt)}|${S.passphrase}`;
  if (!keyCache.has(k)) keyCache.set(k, await deriveKey(S.passphrase, salt));
  cryptoKey = keyCache.get(k);
}
const hasMagic = u8 => u8.length > 20 && MAGIC.every((b, i) => u8[i] === b);
const concatU8 = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; a.forEach(x => { o.set(x, p); p += x.length; }); return o; };
async function getRawOrNull(p) { try { return await GH.getRaw(p); } catch (e) { if (e.status === 404) return null; throw e; } }

async function doSync() {
  const mf = await GH.getJSON('manifest.enc');
  let remote = { cases: {}, blobs: {}, deleted: {} }, mSha = null, salt;
  if (mf) {
    mSha = mf.sha;
    const raw = mf.content ? unwrapText(b64dec(mf.content)) : await GH.getRaw('manifest.enc');
    if (!hasMagic(raw)) throw oldFormatErr();
    salt = raw.slice(4, 20);
    const body = raw.slice(20);
    await useSalt(salt);
    try { remote = await decJSON(body); } catch { throw passErr(); }
    remote.cases ||= {}; remote.blobs ||= {}; remote.deleted ||= {};
  } else {
    salt = crypto.getRandomValues(new Uint8Array(16));
    await useSalt(salt);
  }
  let changed = !mf, localChanged = false;

  // 1) 削除の反映
  const deleted = await getDeleted();
  for (const [id, t] of Object.entries(deleted)) if (!remote.deleted[id]) { remote.deleted[id] = t; changed = true; }
  for (const [id, t] of Object.entries(remote.deleted)) if (!deleted[id]) deleted[id] = t;
  await setDeleted(deleted);
  for (const id of Object.keys(remote.deleted)) {
    if (cases.some(c => c.id === id)) { await removeCaseLocal(id); if (cur?.id === id) cur = null; localChanged = true; }
    if (remote.cases[id]) { await GH.del(`c/${id}.enc`, remote.cases[id].sha); delete remote.cases[id]; changed = true; }
  }

  // 2) 症例本文
  for (const [id, info] of Object.entries(remote.cases)) {
    const lc = cases.find(c => c.id === id);
    if (!lc || info.u > lc.updatedAt) {
      const raw = await getRawOrNull(`c/${id}.enc`);
      if (!raw) { delete remote.cases[id]; changed = true; continue; }
      const data = normalizeCase(await decJSON(raw));
      data.updatedAt = info.u;
      await DB.put('cases', data);
      cases = cases.filter(c => c.id !== id).concat(data);
      if (cur?.id === id) { cur = data; curReplaced = true; }
      localChanged = true;
    }
  }
  for (const lc of [...cases]) {
    const info = remote.cases[lc.id];
    if (!info || lc.updatedAt > info.u) {
      const snap = JSON.parse(JSON.stringify(lc));
      const sha = await GH.putSafe(`c/${lc.id}.enc`, await encJSON(snap), info?.sha);
      remote.cases[lc.id] = { u: snap.updatedAt, sha };
      changed = true;
    }
  }

  // 3) 画像
  const refd = new Map();
  cases.forEach(c => c.images.forEach(im => refd.set(im.id, im)));
  for (const [id, im] of refd) {
    const has = await DB.get('blobs', id);
    if (!has && remote.blobs[id]) {
      const raw = await getRawOrNull(`b/${id}.enc`);
      if (!raw) { delete remote.blobs[id]; changed = true; continue; }
      const u8 = await decrypt(raw);
      await DB.put('blobs', { id, blob: new Blob([u8], { type: im.type || 'image/jpeg' }) });
      localChanged = true;
    } else if (has && !remote.blobs[id]) {
      const u8 = new Uint8Array(await has.blob.arrayBuffer());
      remote.blobs[id] = { sha: await GH.putSafe(`b/${id}.enc`, await encrypt(u8)) };
      changed = true;
    }
  }
  for (const id of Object.keys(remote.blobs)) if (!refd.has(id)) { await GH.del(`b/${id}.enc`, remote.blobs[id].sha); delete remote.blobs[id]; changed = true; }

  // 4) 目録を更新
  if (changed) {
    try { await GH.put('manifest.enc', concatU8(MAGIC, salt, await encJSON(remote)), mSha); }
    catch (e) { if (e.status === 409 || e.status === 422) { syncAgain = true; return; } throw e; }
  }
  if (localChanged) refreshAfterSync();
}
let curReplaced = false;
function refreshAfterSync() {
  if (!cur || !cases.some(c => c.id === cur.id)) {
    const next = cases.find(c => c.id === S.lastCase) || sortCases(realCases().filter(c => !c.archived))[0];
    cur = next || null; curReplaced = true;
  }
  if (curReplaced) {
    curReplaced = false;
    const editing = document.activeElement === editor;
    if (tab === 'memo' && cur && !cur.memoOn) tab = 'content';
    renderAll();
    if (editing) toast('他の端末での変更を読み込みました');
  } else {
    renderList(); renderTabs();
    if (tab === 'images' && cur) renderImages();
  }
}
$('#syncBtn').addEventListener('click', () => { if (!syncConfigured()) openSettings(); else syncNow(); });

/* =========================================================
   Settings
   ========================================================= */
$('#settingsBtn').addEventListener('click', openSettings);
function openSettings() {
  const card = openModal(`
    <h3>設定</h3>
    <h4>端末間の同期（GitHub・暗号化）</h4>
    <div class="note">原稿と画像は、この端末の中で下の「暗号化パスワード」を使って暗号化してから GitHub の<b>非公開リポジトリ</b>に保存します。GitHub上の中身は読めません。<b>すべての端末で同じ設定を入力</b>してください。</div>
    <label class="fld">GitHubユーザー名<input id="sOwner" autocomplete="off" autocapitalize="off" placeholder="your-name"></label>
    <label class="fld">データ用リポジトリ名（非公開）<input id="sRepo" autocomplete="off" autocapitalize="off" placeholder="case-presenter-data"></label>
    <label class="fld">GitHubアクセストークン<input id="sToken" type="text" class="secret" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_..."></label>
    <div class="note"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">トークンを作成</a>：Repository access で上のリポジトリだけを選び、Permissions の <b>Contents</b> を <b>Read and write</b> にします。</div>
    <label class="fld">暗号化パスワード<input id="sPass" type="text" class="secret" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-lpignore="true"></label>
    <label class="check"><input type="checkbox" id="sShow"> 入力内容を表示する（打ち間違いの確認用）<span id="sPassLen" style="margin-left:auto;color:var(--sub);font-size:12px"></span></label>
    <div class="note">忘れるとデータを復元できません。一度決めたら変更しないでください。Safariの「強力なパスワード」の提案は使わず、自分で決めたものを入力してください。</div>
    <h4>写真の文字起こし（Gemini）</h4>
    <label class="fld">Gemini APIキー<input id="sGemini" type="text" class="secret" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="AIza..."></label>
    <div class="note"><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio でAPIキーを取得</a>（無料枠あり）。無料枠では送信した画像がGoogleのサービス改善に使われることがあるため、<b>個人情報が写った画像は送らない</b>でください。</div>
    <label class="fld">モデル名<input id="sModel" autocomplete="off" autocapitalize="off"></label>
    <h4>原稿</h4>
    <label class="fld">話す速さ（1分あたりの文字数、時間の目安に使用）<input id="sCpm" inputmode="numeric"></label>
    <h4>バックアップ</h4>
    <div class="actions" style="justify-content:flex-start;margin-top:0">
      <button class="secondary" id="sExport">${ic('download')} 書き出し</button>
      <label class="secondary" style="cursor:pointer">${ic('upload')} 読み込み<input type="file" id="sImport" accept=".json,application/json" hidden></label>
    </div>
    <div class="err" id="sErr"></div>
    <div class="actions"><button class="secondary" id="sCancel">閉じる</button><button class="primary" id="sSave">保存して同期</button></div>`);
  $('#sOwner', card).value = S.ghOwner; $('#sRepo', card).value = S.ghRepo; $('#sToken', card).value = S.ghToken;
  $('#sPass', card).value = S.passphrase; $('#sGemini', card).value = S.geminiKey; $('#sModel', card).value = S.geminiModel; $('#sCpm', card).value = S.cpm;
  $('#sShow', card).onchange = e => { $$('.secret', card).forEach(el => el.classList.toggle('shown', e.target.checked)); };
  const passLen = () => { const v = $('#sPass', card).value; $('#sPassLen', card).textContent = v ? `${v.length}文字` : ''; };
  $('#sPass', card).addEventListener('input', passLen); passLen();
  $('#sCancel', card).onclick = closeModal;
  $('#sSave', card).onclick = async () => {
    // 貼り付け時に混じる空白・改行・見えない文字・全角文字を除く（ヘッダーに入ると Safari が "Type error" を出す）
    const clean = v => v.normalize('NFKC').replace(/[^\x21-\x7e]/g, '');
    S.ghOwner = clean($('#sOwner', card).value); S.ghRepo = clean($('#sRepo', card).value); S.ghToken = clean($('#sToken', card).value);
    S.passphrase = $('#sPass', card).value; S.geminiKey = clean($('#sGemini', card).value);
    S.geminiModel = $('#sModel', card).value.trim() || DEFAULTS.geminiModel;
    S.cpm = clamp(parseInt($('#sCpm', card).value, 10) || 300, 100, 800);
    saveSettings(); cryptoKey = null; renderStats();
    if (!syncConfigured()) { closeModal(); setSync('off'); toast('保存しました'); return; }
    $('#sSave', card).textContent = '同期中…';
    await syncNow();
    if ($('#syncBtn').classList.contains('err')) {
      const msg = $('#syncText').textContent;
      $('#sErr', card).textContent = msg; $('#sSave', card).textContent = '保存して同期';
      if (msg.includes('暗号化パスワード') && !$('#sReset', card)) {
        $('#sErr', card).insertAdjacentHTML('afterend', `<div class="warn" style="margin-top:10px">GitHub上の同期データが、別のパスワードで作られています。<br>この端末のパスワードで<b>同期データを作り直す</b>ことができます。この端末の症例はそのまま残り、作り直した同期データにアップロードされます（GitHub上にある、ほかの端末からのデータは消えます）。
          <div class="actions" style="justify-content:flex-start"><button class="secondary danger-btn" id="sReset">同期データを作り直す</button></div></div>`);
        $('#sReset', card).onclick = async () => {
          if (!confirm('GitHub上の同期データを消して、この端末のパスワードで作り直します。よろしいですか？')) return;
          $('#sReset', card).textContent = '作り直し中…';
          try { await resetRemote(); await syncNow(); } catch (e) { $('#sErr', card).textContent = e.message; return; }
          if ($('#syncBtn').classList.contains('err')) { $('#sErr', card).textContent = $('#syncText').textContent; $('#sReset', card).textContent = '同期データを作り直す'; }
          else { closeModal(); toast('同期データを作り直しました'); }
        };
      }
    }
    else { closeModal(); toast('同期しました'); }
  };
  $('#sExport', card).onclick = exportBackup;
  $('#sImport', card).onchange = async e => { const f = e.target.files[0]; if (f) await importBackup(f); };
}

/* 同期データ（GitHub上の暗号化ファイル）を全部消して作り直す。端末内のデータは残す */
async function resetRemote() {
  if (syncing) await syncing;
  const files = [];
  for (const dir of ['c', 'b']) { const list = await GH.getJSON(dir); if (Array.isArray(list)) list.forEach(f => files.push([f.path, f.sha])); }
  for (const p of ['manifest.enc', 'salt.json']) { const f = await GH.getJSON(p); if (f) files.push([p, f.sha]); }
  for (const [p, sha] of files) await GH.del(p, sha);
  await setDeleted({});
  cryptoKey = null; keyFor = '';
}

async function exportBackup() {
  await flushSave();
  const blobs = {};
  for (const c of cases) for (const im of c.images) { const r = await DB.get('blobs', im.id); if (r) blobs[im.id] = await blobToB64(r.blob); }
  const data = JSON.stringify({ app: 'case-presenter', v: 1, exportedAt: Date.now(), cases, blobs });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `presen-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'case-presenter') throw new Error('このアプリのバックアップではありません');
    let n = 0;
    for (const raw of d.cases) {
      const c = normalizeCase(raw);
      const ex = cases.find(x => x.id === c.id);
      if (ex && ex.updatedAt >= c.updatedAt) continue;
      for (const im of c.images) if (d.blobs[im.id]) await DB.put('blobs', { id: im.id, blob: new Blob([b64dec(d.blobs[im.id])], { type: im.type || 'image/jpeg' }) });
      c.updatedAt = Date.now();
      await DB.put('cases', c);
      cases = cases.filter(x => x.id !== c.id).concat(c); n++;
    }
    closeModal(); renderAll(); toast(`${n}件読み込みました`); scheduleSync(1000);
  } catch (e) { toast(`読み込めませんでした：${e.message}`, 4000); }
}

/* =========================================================
   Boot
   ========================================================= */
async function boot() {
  applyIcons();
  applyFonts();
  applyLayout();
  await DB.open();
  const backup = await DB.get('meta', 'settings');
  if (!localStorage.getItem('cp.settings') && backup) { Object.assign(S, backup); localStorage.setItem('cp.settings', JSON.stringify(S)); }
  else saveSettings();
  cases =(await DB.all('cases')).map(normalizeCase);
  const first = cases.find(c => c.id === S.lastCase) || sortCases(realCases().filter(c => !c.archived))[0];
  cur = first || null;
  renderAll();
  setSync(syncConfigured() ? 'ok' : 'off');
  if (syncConfigured()) { $('#syncText').textContent = '同期を確認中…'; syncNow(); }
  try { navigator.storage?.persist?.(); } catch {}
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { captureEditor(); flushSave().then(() => { if (syncConfigured() && (saveTimer || syncTimer)) syncNow(); }); }
  else if (syncConfigured() && Date.now() - lastSyncAt > 20000) syncNow();
});
window.addEventListener('online', () => { if (syncConfigured()) syncNow(); });
window.addEventListener('pagehide', () => { captureEditor(); if (cur) DB.put('cases', cur); });
setInterval(() => { if (syncConfigured() && document.visibilityState === 'visible' && !syncing && Date.now() - lastSyncAt > 90000) syncNow(); }, 30000);

boot();
