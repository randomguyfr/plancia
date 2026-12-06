// Tooltip, popover, helpers
import { icon } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
export function btn(ic, tip, onclick, opts = {}) {
  return h('button', { class: 'ib' + (opts.cls ? ' ' + opts.cls : ''), 'data-tip': tip, 'data-key': opts.key, onclick, html: icon(ic, opts.size || 18), 'aria-label': tip });
}

// --- tooltip
let tipEl, tipTimer, tipWarm = 0, tipFor = null;
export function initTooltips() {
  tipEl = h('div', { class: 'tip' }); document.body.append(tipEl);
  document.addEventListener('pointerover', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t === tipFor) return;
    hideTip();
    if (!t || e.pointerType === 'touch') return;
    tipFor = t;
    const delay = Date.now() - tipWarm < 600 ? 0 : 450;
    tipTimer = setTimeout(() => showTip(t), delay);
  });
  document.addEventListener('pointerdown', () => hideTip(true), true);
}
function showTip(t) {
  if (!t.isConnected) return;
  const k = t.dataset.key;
  tipEl.innerHTML = '';
  tipEl.append(h('span', {}, t.dataset.tip));
  if (k) tipEl.append(h('kbd', {}, k));
  tipEl.classList.add('on');
  const r = t.getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
  let x = r.left + r.width / 2 - tr.width / 2, y = r.top - tr.height - 8;
  if (y < 6) y = r.bottom + 8;
  x = Math.max(6, Math.min(innerWidth - tr.width - 6, x));
  tipEl.style.transform = `translate(${x}px,${y}px)`;
}
export function hideTip(cool) {
  clearTimeout(tipTimer);
  if (tipEl?.classList.contains('on')) tipWarm = cool ? 0 : Date.now();
  tipEl?.classList.remove('on'); tipFor = null;
}

// --- popover
let pop = null;
export function popover(anchor, content, { place = 'top', cls = '', onClose } = {}) {
  closePopover();
  const el = h('div', { class: 'pop ' + cls }, content);
  document.body.append(el);
  const r = anchor.getBoundingClientRect(), pr = el.getBoundingClientRect();
  let x = r.left + r.width / 2 - pr.width / 2, y = place === 'top' ? r.top - pr.height - 8 : r.bottom + 8;
  if (y < 8) y = r.bottom + 8;
  if (y + pr.height > innerHeight - 8) y = r.top - pr.height - 8;
  x = Math.max(8, Math.min(innerWidth - pr.width - 8, x));
  el.style.left = x + 'px'; el.style.top = y + 'px';
  anchor.classList.add('open');
  const off = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); closePopover(); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true));
  document.addEventListener('keydown', esc, true);
  pop = { el, anchor, close: () => { el.remove(); anchor.classList.remove('open'); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', esc, true); onClose?.(); } };
  requestAnimationFrame(() => el.classList.add('on'));
  return el;
}
export function closePopover() { if (pop) { const p = pop; pop = null; p.close(); } }
export const popoverOpen = () => !!pop;

export function toast(ic, msg) {
  const t = h('div', { class: 'toast', html: icon(ic, 16) }, msg ? h('span', {}, msg) : null);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('on'));
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 250); }, msg && msg.length > 30 ? 4500 : 1600);
}

export function pickFiles(accept, multiple = true) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, multiple });
    i.onchange = () => res([...i.files]);
    i.click();
  });
}
export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'ora';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h';
  if (s < 86400 * 7) return Math.floor(s / 86400) + ' g';
  return new Date(ts).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: s > 86400 * 300 ? '2-digit' : undefined });
}
