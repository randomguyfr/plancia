import { api } from './api.js';
import { icon } from './icons.js';
import { h, btn, popover, closePopover, popoverOpen, toast, pickFiles, download, hideTip } from './ui.js';
import { CONNECTABLE, SIDE_NAMES, rectOf, unionRect, intersects, contains, sidePoint, connGeom, connEnds, arrowHead, smoothPath, shapePath } from './geom.js';
import { PALETTE, STROKES, SIZES, DEFAULTS, colorKind, paletteFor, getColor, setColor, inkOn, shapeStroke } from './theme.js';
import { renderToCanvas } from './render-canvas.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const uid = () => Math.random().toString(36).slice(2, 12);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TEXTUAL = new Set(['sticky', 'shape', 'text']);
const BLUE = '#0d99ff';
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';
const PLAIN = (() => { const d = document.createElement('div'); d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true'; })();
const URL_RE = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i;

const TOOLS = [
  ['select', 'select', 'Seleziona', 'V'], ['hand', 'hand', 'Mano', 'H'], null,
  ['sticky', 'sticky', 'Sticky note', 'S'], ['shape', 'rect', 'Forma', 'R'], ['text', 'text', 'Testo', 'T'],
  ['connector', 'connector', 'Connettore', 'L'], ['pen', 'pen', 'Penna', 'P'], ['eraser', 'eraser', 'Gomma', 'E'], ['frame', 'frame', 'Sezione', 'F'], null,
  ['image', 'image', 'Immagine', 'I'], ['link', 'link', 'Link', 'K'],
];
const SHAPES = [['rect', 'rect', 'Rettangolo'], ['ellipse', 'ellipse', 'Ellisse'], ['diamond', 'diamond', 'Rombo'], ['triangle', 'triangle', 'Triangolo']];

export class Board {
  constructor(root, project) {
    this.root = root;
    this.p = project;
    this.items = (project.items || []).filter(i => i && i.id && i.type);
    this.view = Object.assign({ x: innerWidth / 2, y: innerHeight / 2, z: 1 }, project.view || {});
    if (!this.items.length) this.view = { x: innerWidth / 2, y: innerHeight / 2, z: 1 };
    this.sel = new Set();
    this.tool = 'select';
    this.opts = { sticky: '#ffd75e', shape: 'rect', pen: '#e8e8ea', penW: 3 };
    this.nodes = new Map();
    this.dirty = new Set();
    this.allDirty = true; this.orderDirty = true; this.ovDirty = true; this.ctxDirty = true; this.viewDirty = true;
    this.hist = [JSON.stringify(this.items)]; this.hi = 0;
    this.L = [];
    this.lastPt = null;
    this.touches = new Map();
    this.reindex();
    this.buildDOM();
    this.bind();
    document.title = this.p.name + ' — Plancia';
    if (!project.view && this.items.length) requestAnimationFrame(() => this.fitAll(false));
    this.schedule();
  }

  // ---------- infra
  on(t, ev, fn, o) { t.addEventListener(ev, fn, o); this.L.push([t, ev, fn, o]); }
  reindex() { this.byId = new Map(this.items.map(i => [i.id, i])); }
  touch(id) { this.dirty.add(id); this.ovDirty = true; this.schedule(); }
  schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => this.flush()); }
  toWorld(cx, cy) { const r = this.vpRect; return { x: (cx - r.left - this.view.x) / this.view.z, y: (cy - r.top - this.view.y) / this.view.z }; }
  get vpRect() { return this._vpr || (this._vpr = this.vp.getBoundingClientRect()); }

  async destroy() {
    this.endEdit();
    closePopover();
    cancelAnimationFrame(this.raf);
    for (const [t, ev, fn, o] of this.L) t.removeEventListener(ev, fn, o);
    if (this.saveT) { clearTimeout(this.saveT); await this.save(); }
    if (this.thumbDirty) await this.makeThumb();
    this.el.remove();
  }

  // ---------- DOM
  buildDOM() {
    this.el = h('div', { class: 'board' });
    this.vp = h('div', { class: 'vp tool-select' });
    this.world = h('div', { class: 'world' });
    this.lFrames = h('div', { class: 'l-frames' });
    this.lItems = h('div', { class: 'l-items' });
    this.lConn = S('svg', { class: 'l-conn' });
    this.lLabels = h('div', { class: 'l-labels' });
    this.lTemp = S('svg', { class: 'l-temp' });
    this.world.append(this.lFrames, this.lItems, this.lConn, this.lLabels, this.lTemp);
    this.ov = S('svg', { class: 'ov' });
    this.vp.append(this.world, this.ov);
    this.ctx = h('div', { class: 'ctxbar hidden' });
    this.ctx.addEventListener('mousedown', e => e.preventDefault());

    // top left
    this.nameIn = h('input', { class: 'name-in', value: this.p.name, spellcheck: 'false' });
    const fitName = () => { this.nameIn.style.width = Math.min(360, Math.max(40, this.measureName())) + 'px'; };
    this.nameIn.addEventListener('input', () => { fitName(); });
    this.nameIn.addEventListener('change', () => { this.p.name = this.nameIn.value.trim() || 'Senza titolo'; this.nameIn.value = this.p.name; fitName(); document.title = this.p.name + ' — Plancia'; this.scheduleSave(); });
    this.nameIn.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.nameIn.blur(); });
    this.status = h('span', { class: 'status', 'data-tip': 'Salvato', html: icon('saved', 16) });
    const tl = h('div', { class: 'panel tl' },
      btn('grid', 'Archivio', () => { location.hash = '#/'; }),
      h('span', { class: 'sep' }), this.nameIn, this.status);
    setTimeout(fitName);

    // top right
    this.undoB = btn('undo', 'Annulla', () => this.undo(), { key: MOD + ' Z' });
    this.redoB = btn('redo', 'Ripeti', () => this.redo(), { key: MOD + ' ⇧ Z' });
    this.zoomB = h('button', { class: 'ib zoom', 'data-tip': 'Zoom', onclick: e => this.zoomMenu(e.currentTarget) }, '100%');
    const tr = h('div', { class: 'panel tr' },
      this.undoB, this.redoB, h('span', { class: 'sep' }),
      btn('download', 'Esporta', e => this.exportMenu(e.currentTarget)),
      btn('keys', 'Scorciatoie', e => this.keysPanel(e.currentTarget), { key: '?' }),
      h('span', { class: 'sep' }), this.zoomB);

    // toolbar
    this.toolbar = h('div', { class: 'panel toolbar' });
    this.toolBtns = {};
    for (const t of TOOLS) {
      if (!t) { this.toolbar.append(h('span', { class: 'sep v' })); continue; }
      const [id, ic, tip, key] = t;
      const b = btn(ic, tip, () => this.toolClick(id, b), { key, cls: 'tool' });
      this.toolBtns[id] = b; this.toolbar.append(b);
    }
    this.subbar = h('div', { class: 'panel subbar hidden' });
    const bottom = h('div', { class: 'bottom' }, this.subbar, this.toolbar);
    for (const p of [tl, tr, bottom]) p.addEventListener('mousedown', e => { if (!e.target.closest('input')) e.preventDefault(); });

    this.fileDrop = h('div', { class: 'dropzone', html: icon('image', 32, 1.3) });
    this.el.append(this.vp, this.ctx, tl, tr, bottom, this.fileDrop);
    this.root.append(this.el);
    this.updateToolbar();
    this.updateHistBtns();
  }
  measureName() {
    const c = this._mc || (this._mc = document.createElement('canvas').getContext('2d'));
    c.font = getComputedStyle(this.nameIn).font;
    return c.measureText(this.nameIn.value || ' ').width + 14;
  }

  // ---------- events
  bind() {
    const vp = this.vp;
    this.on(vp, 'pointerdown', e => this.onDown(e));
    this.on(vp, 'mousedown', e => { if (!e.target.closest('[contenteditable="true"],[contenteditable="plaintext-only"]')) e.preventDefault(); });
    this.on(vp, 'pointermove', e => this.onMove(e));
    this.on(vp, 'pointerup', e => this.onUp(e));
    this.on(vp, 'pointercancel', e => this.onUp(e, true));
    this.on(vp, 'wheel', e => this.onWheel(e), { passive: false });
    this.on(vp, 'contextmenu', e => e.preventDefault());
    this.on(vp, 'gesturestart', e => { e.preventDefault(); this.gz = this.view.z; });
    this.on(vp, 'gesturechange', e => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, this.gz * e.scale); });
    this.on(window, 'resize', () => { this._vpr = null; this.viewDirty = true; this.schedule(); });
    this.on(window, 'keydown', e => this.onKey(e));
    this.on(window, 'keyup', e => { if (e.code === 'Space') { this.space = false; this.updateCursor(); } });
    this.on(window, 'blur', () => { this.space = false; this.updateCursor(); });
    this.on(document, 'copy', e => this.onCopy(e));
    this.on(document, 'cut', e => { if (this.onCopy(e)) { this.removeItems([...this.sel]); this.commit(); } });
    this.on(document, 'paste', e => this.onPaste(e));
    this.on(window, 'beforeunload', () => { if (this.saveT) { clearTimeout(this.saveT); api.save(this.p.id, this.payload(), true); } });
    let dragN = 0;
    this.on(this.el, 'dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { dragN++; this.fileDrop.classList.add('on'); } });
    this.on(this.el, 'dragleave', () => { if (--dragN <= 0) { dragN = 0; this.fileDrop.classList.remove('on'); } });
    this.on(this.el, 'dragover', e => e.preventDefault());
    this.on(this.el, 'drop', e => {
      e.preventDefault(); dragN = 0; this.fileDrop.classList.remove('on');
      const pt = this.toWorld(e.clientX, e.clientY);
      const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
      if (files.length) return this.addImages(files, pt);
      const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split('\n')[0].trim();
      if (url && URL_RE.test(url)) this.addLink(url, pt);
    });
  }

  // ---------- view
  zoomAt(cx, cy, z) {
    z = clamp(z, 0.04, 8);
    const r = this.vpRect, px = cx - r.left, py = cy - r.top;
    const wx = (px - this.view.x) / this.view.z, wy = (py - this.view.y) / this.view.z;
    this.view.z = z; this.view.x = px - wx * z; this.view.y = py - wy * z;
    this.viewChanged();
  }
  viewChanged() { this.viewDirty = true; this.ovDirty = true; this.schedule(); this.scheduleViewSave(); this.gesturing(); }
  gesturing() {
    this.world.classList.add('moving');
    clearTimeout(this.gT); this.gT = setTimeout(() => this.world.classList.remove('moving'), 140);
  }
  animateTo(t, ms = 260) {
    cancelAnimationFrame(this.animR);
    const f = { ...this.view }, t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      // interpolate in log-zoom for smoothness
      const z = Math.exp(Math.log(f.z) + (Math.log(t.z) - Math.log(f.z)) * e);
      const r = this.vpRect, cx = r.width / 2, cy = r.height / 2;
      const fc = { x: (cx - f.x) / f.z, y: (cy - f.y) / f.z }, tc = { x: (cx - t.x) / t.z, y: (cy - t.y) / t.z };
      const wx = fc.x + (tc.x - fc.x) * e, wy = fc.y + (tc.y - fc.y) * e;
      this.view = { z, x: cx - wx * z, y: cy - wy * z };
      this.viewChanged();
      if (k < 1) this.animR = requestAnimationFrame(step);
    };
    this.animR = requestAnimationFrame(step);
  }
  zoomBy(f) { const r = this.vpRect; const z = clamp(this.view.z * f, 0.04, 8); const cx = r.width / 2, cy = r.height / 2; const wx = (cx - this.view.x) / this.view.z, wy = (cy - this.view.y) / this.view.z; this.animateTo({ z, x: cx - wx * z, y: cy - wy * z }, 180); }
  zoomTo1() { this.zoomBy(1 / this.view.z); }
  fitRect(b, anim = true, maxZ = 1) {
    if (!b) return;
    const r = this.vpRect, pad = 96;
    const z = clamp(Math.min((r.width - pad * 2) / Math.max(b.w, 1), (r.height - pad * 2 - 60) / Math.max(b.h, 1), maxZ), 0.04, 8);
    const t = { z, x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z - 10 };
    anim ? this.animateTo(t) : (this.view = t, this.viewChanged());
  }
  fitAll(anim = true) { this.fitRect(this.boundsOf(this.items), anim); }
  fitSel() { if (this.sel.size) this.fitRect(this.boundsOf([...this.sel].map(i => this.byId.get(i))), true, 4); }
  boundsOf(list) {
    const rs = [];
    for (const it of list) {
      if (!it) continue;
      if (it.type === 'connector') { const g = connGeom(it, this.byId); rs.push({ x: Math.min(g.a.x, g.b.x), y: Math.min(g.a.y, g.b.y), w: Math.abs(g.a.x - g.b.x), h: Math.abs(g.a.y - g.b.y) }); }
      else rs.push(rectOf(it));
    }
    return unionRect(rs);
  }
  viewCenter() { const r = this.vpRect; return this.toWorld(r.left + r.width / 2, r.top + r.height / 2); }

  onWheel(e) {
    e.preventDefault();
    if (this.drag && this.drag.kind === 'pinch') return;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 16; dy *= 16; }
    if (e.ctrlKey || e.metaKey) {
      const notch = Math.abs(dy) >= 40 && Number.isInteger(dy);
      const f = notch ? (dy < 0 ? 1.2 : 1 / 1.2) : Math.exp(-clamp(dy, -30, 30) * 0.011);
      this.zoomAt(e.clientX, e.clientY, this.view.z * f);
    } else {
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      this.view.x -= dx; this.view.y -= dy;
      this.viewChanged();
    }
    if (this.drag && this.drag.kind !== 'pan') this.onMove(this.lastEv || e);
  }

  // ---------- render
  flush() {
    this.raf = 0;
    if (this.viewDirty) this.applyView();
    if (this.allDirty) {
      this.allDirty = false;
      for (const [id, n] of this.nodes) if (!this.byId.has(id)) { n.el.remove(); n.label?.remove(); this.nodes.delete(id); }
      for (const it of this.items) this.dirty.add(it.id);
    }
    const measure = [];
    let any = false;
    for (const id of this.dirty) {
      any = true;
      const it = this.byId.get(id);
      const n = this.nodes.get(id);
      if (!it) { if (n) { n.el.remove(); n.label?.remove(); this.nodes.delete(id); } continue; }
      this.renderItem(it);
      if (it.type === 'text' || it.type === 'link') measure.push(it);
    }
    this.dirty.clear();
    for (const it of measure) {
      const n = this.nodes.get(it.id);
      const w = n.el.offsetWidth, hh = n.el.offsetHeight;
      if (it.type === 'text' && it.aw && Math.abs(it.w - w) > 0.5) { it.w = w; }
      if (Math.abs(it.h - hh) > 0.5) it.h = hh;
    }
    if (this.orderDirty) this.reorder();
    if (any) this.renderConnectors();
    if (this.ctxDirty) this.buildCtx();
    if (this.ovDirty) { this.ovDirty = false; this.renderOverlay(); this.placeCtx(); }
  }

  applyView() {
    this.viewDirty = false;
    const { x, y, z } = this.view;
    this.world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
    this.world.style.setProperty('--iz', 1 / z);
    let step = 24; while (step * z < 12) step *= 4;
    const s = step * z;
    this.vp.style.backgroundSize = `${s}px ${s}px`;
    this.vp.style.backgroundPosition = `${x}px ${y}px`;
    this.vp.classList.toggle('nogrid', z < 0.1);
    this.zoomB.textContent = Math.round(z * 100) + '%';
    this.ovDirty = true;
  }

  createNode(it) {
    const n = {};
    const t = it.type;
    if (t === 'connector') {
      n.el = S('g', { 'data-id': it.id, class: 'conn' });
      n.hit = S('path', { class: 'c-hit' }); n.line = S('path', { class: 'c-line' });
      n.h1 = S('path', { class: 'c-head' }); n.h2 = S('path', { class: 'c-head' });
      n.el.append(n.hit, n.line, n.h1, n.h2);
      n.label = h('div', { class: 'clabel', 'data-id': it.id });
      this.lLabels.append(n.label);
      this.lConn.append(n.el);
      return n;
    }
    if (t === 'frame') {
      n.el = h('div', { class: 'fr' });
      n.title = h('div', { class: 'fr-title', 'data-id': it.id });
      n.el.append(n.title);
      this.lFrames.append(n.el);
      return n;
    }
    n.el = h('div', { class: 'it ' + t, 'data-id': it.id });
    if (t === 'sticky' || t === 'text') { n.txt = h('div', { class: 'txt' }); n.el.append(n.txt); }
    else if (t === 'shape') { n.svg = S('svg', { class: 'shp' }); n.path = S('path'); n.svg.append(n.path); n.txt = h('div', { class: 'txt' }); n.el.append(n.svg, n.txt); }
    else if (t === 'image') { n.img = h('img', { draggable: 'false', alt: '' }); n.el.append(n.img); }
    else if (t === 'link') { n.el.innerHTML = `<div class="lk-img"><img draggable="false" alt="" referrerpolicy="no-referrer"></div><div class="lk-b"><div class="lk-t"></div><div class="lk-d"></div><div class="lk-s">${icon('link', 12)}<span></span></div></div>`; }
    else if (t === 'path') { n.svg = S('svg', { class: 'pth' }); n.hitp = S('path', { class: 'p-hit', 'data-id': it.id }); n.path = S('path', { class: 'p-line' }); n.svg.append(n.hitp, n.path); n.el.append(n.svg); }
    this.lItems.append(n.el);
    return n;
  }

  renderItem(it) {
    let n = this.nodes.get(it.id);
    if (!n) { n = this.createNode(it); this.nodes.set(it.id, n); this.orderDirty = true; }
    const t = it.type;
    if (t === 'connector') return;
    const st = n.el.style;
    st.transform = `translate(${it.x}px,${it.y}px)`;
    n.el.classList.toggle('locked', !!it.locked);
    if (t === 'frame') {
      st.width = it.w + 'px'; st.height = it.h + 'px'; st.background = it.fill;
      if (this.editing !== it.id && n.title.textContent !== it.name) n.title.textContent = it.name || '';
      return;
    }
    if (t === 'text' || t === 'link') { st.width = it.type === 'text' && it.aw ? '' : it.w + 'px'; st.height = ''; }
    else { st.width = it.w + 'px'; st.height = it.h + 'px'; }
    if (n.txt) {
      if (this.editing !== it.id && n.txt.textContent !== (it.text || '')) n.txt.textContent = it.text || '';
      n.txt.style.textAlign = it.align || 'center';
      n.txt.style.fontWeight = it.bold ? 700 : '';
    }
    if (t === 'sticky') {
      st.background = it.fill; st.color = inkOn(it.fill);
      this.fitSticky(it, n);
    } else if (t === 'shape') {
      n.svg.setAttribute('viewBox', `0 0 ${it.w} ${it.h}`);
      n.svg.setAttribute('width', it.w); n.svg.setAttribute('height', it.h);
      n.path.setAttribute('d', shapePath(it.shape, it.w, it.h));
      n.path.setAttribute('fill', it.fill === 'transparent' ? 'transparent' : it.fill);
      const sk = shapeStroke(it);
      n.path.setAttribute('stroke', sk); n.path.setAttribute('stroke-width', sk === 'none' ? 0 : 2);
      st.color = inkOn(it.fill); n.txt.style.fontSize = it.fs + 'px';
    } else if (t === 'text') {
      st.color = it.color; n.txt.style.fontSize = it.fs + 'px';
      n.el.classList.toggle('aw', !!it.aw);
    } else if (t === 'image') {
      if (n.img.getAttribute('src') !== it.src) n.img.src = it.src;
    } else if (t === 'link') {
      const img = n.el.querySelector('.lk-img');
      img.style.display = it.image ? '' : 'none';
      const im = img.firstChild; if (it.image && im.getAttribute('src') !== it.image) { im.src = it.image; im.onerror = () => { img.style.display = 'none'; it.image = ''; }; }
      n.el.querySelector('.lk-t').textContent = it.title || it.url;
      n.el.querySelector('.lk-d').textContent = it.desc || '';
      n.el.querySelector('.lk-d').style.display = it.desc ? '' : 'none';
      n.el.querySelector('.lk-s span').textContent = it.site || '';
      n.el.classList.toggle('loading', !!it.loading);
    } else if (t === 'path') {
      st.width = it.w + 'px'; st.height = it.h + 'px';
      const ow = Math.max(it.ow || it.w, 0.01), oh = Math.max(it.oh || it.h, 0.01);
      n.svg.setAttribute('viewBox', `0 0 ${ow} ${oh}`);
      n.svg.setAttribute('width', Math.max(it.w, 0.01)); n.svg.setAttribute('height', Math.max(it.h, 0.01));
      const d = smoothPath(it.pts);
      n.path.setAttribute('d', d); n.hitp.setAttribute('d', d);
      n.path.setAttribute('stroke', it.color); n.path.setAttribute('stroke-width', it.sw);
      n.hitp.setAttribute('stroke-width', it.sw + 14 / this.view.z);
    }
  }

  fitSticky(it, n) {
    const key = `${it.text}|${it.w}|${it.h}|${it.fs}|${it.bold}`;
    if (n.fitKey === key) return;
    n.fitKey = key;
    const t = n.txt; let fs = it.fs;
    t.style.fontSize = fs + 'px';
    const max = it.h - 28;
    while (fs > 7 && t.scrollHeight > max) { fs -= fs > 24 ? 2 : 1; t.style.fontSize = fs + 'px'; }
    Object.defineProperty(it, '_fit', { value: fs, writable: true, configurable: true, enumerable: false });
  }

  reorder() {
    this.orderDirty = false;
    for (const it of this.items) {
      const n = this.nodes.get(it.id); if (!n) continue;
      const parent = it.type === 'frame' ? this.lFrames : it.type === 'connector' ? this.lConn : this.lItems;
      parent.appendChild(n.el);
    }
  }

  renderConnectors() {
    for (const it of this.items) {
      if (it.type !== 'connector') continue;
      const n = this.nodes.get(it.id); if (!n) continue;
      const g = connGeom(it, this.byId);
      n.hit.setAttribute('d', g.d);
      n.line.setAttribute('d', g.d);
      n.line.setAttribute('stroke', it.color); n.line.setAttribute('stroke-width', it.sw);
      n.line.setAttribute('stroke-dasharray', it.dash ? `${it.sw * 4} ${it.sw * 3}` : '');
      n.hit.setAttribute('stroke-width', 14 / this.view.z + it.sw);
      n.h1.setAttribute('d', it.end ? arrowHead(g.b, g.endDir, it.sw) : '');
      n.h2.setAttribute('d', it.start ? arrowHead(g.a, g.startDir, it.sw) : '');
      n.h1.setAttribute('fill', it.color); n.h2.setAttribute('fill', it.color);
      const showL = !!it.label || this.editing === it.id;
      n.label.style.display = showL ? '' : 'none';
      n.label.style.transform = `translate(${g.mid.x}px,${g.mid.y}px) translate(-50%,-50%)`;
      if (this.editing !== it.id && n.label.textContent !== (it.label || '')) n.label.textContent = it.label || '';
      n.g = g;
    }
  }

  // ---------- overlay (screen space)
  selItems() { return [...this.sel].map(id => this.byId.get(id)).filter(Boolean); }
  renderOverlay() {
    const { x: vx, y: vy, z } = this.view;
    const X = v => v * z + vx, Y = v => v * z + vy;
    const d = this.drag;
    const busy = d && d.moved && ['move', 'resize', 'marquee', 'pan', 'pinch'].includes(d.kind);
    let w = `<g transform="translate(${vx} ${vy}) scale(${z})">`;
    let s = '';
    // hover
    const hv = this.hover && this.byId.get(this.hover);
    if (hv && !this.sel.has(hv.id) && !busy && (!d || d.kind === 'conn' || d.kind === 'connEnd')) {
      if (hv.type === 'connector') { const g = this.nodes.get(hv.id)?.g; if (g) w += `<path d="${g.d}" class="o-hl" />`; }
      else w += `<rect x="${hv.x}" y="${hv.y}" width="${hv.w}" height="${hv.h}" class="o-hl" />`;
    }
    const sel = this.selItems();
    for (const it of sel) {
      if (it.type === 'connector') { const g = this.nodes.get(it.id)?.g; if (g) w += `<path d="${g.d}" class="o-sel" />`; }
      else if (sel.length > 1) w += `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" class="o-thin" />`;
    }
    if (d && d.target) { const t = d.target; w += `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" class="o-sel" />`; }
    if (d && d.guides) for (const gd of d.guides) w += `<line x1="${gd[0]}" y1="${gd[1]}" x2="${gd[2]}" y2="${gd[3]}" class="o-guide" />`;
    w += '</g>';

    // selection box
    const boxItems = sel.filter(i => i.type !== 'connector');
    if (boxItems.length && !(d && d.kind === 'move' && d.moved)) {
      const b = unionRect(boxItems.map(rectOf));
      const x1 = X(b.x), y1 = Y(b.y), x2 = X(b.x + b.w), y2 = Y(b.y + b.h);
      s += `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" class="o-box" />`;
      const locked = boxItems.some(i => i.locked);
      if (!locked && !this.editing && this.tool === 'select') {
        const onlyText = boxItems.length === 1 && boxItems[0].type === 'text';
        const edges = onlyText ? [['e', x2, y1, x2, y2], ['w', x1, y1, x1, y2]] : [['n', x1, y1, x2, y1], ['s', x1, y2, x2, y2], ['e', x2, y1, x2, y2], ['w', x1, y1, x1, y2]];
        for (const [k, a, b1, c, e] of edges) s += `<line data-h="r-${k}" x1="${a}" y1="${b1}" x2="${c}" y2="${e}" class="hd h-edge" />`;
        for (const [k, cx, cy] of [['nw', x1, y1], ['ne', x2, y1], ['sw', x1, y2], ['se', x2, y2]]) s += `<rect data-h="r-${k}" x="${cx - 4}" y="${cy - 4}" width="8" height="8" rx="1.5" class="hd h-corner" />`;
      }
      if (d && d.kind === 'resize' && d.moved) {
        const lbl = `${Math.round(b.w)} × ${Math.round(b.h)}`;
        const tw = lbl.length * 6.6 + 14;
        s += `<g class="o-dim" transform="translate(${(x1 + x2) / 2 - tw / 2} ${y2 + 8})"><rect width="${tw}" height="20" rx="4" /><text x="${tw / 2}" y="14">${lbl}</text></g>`;
      }
      // plus buttons
      if (!d && boxItems.length === 1 && sel.length === 1 && CONNECTABLE.has(boxItems[0].type) && !locked && !this.editing && this.tool === 'select') {
        const it = boxItems[0];
        const used = new Set();
        for (const c of this.items) if (c.type === 'connector') {
          const g = this.nodes.get(c.id)?.g; if (!g) continue;
          for (const [end, pt] of [[c.from, g.a], [c.to, g.b]]) if (end.id === it.id) for (const sd of SIDE_NAMES) { const q = sidePoint(it, sd); if (Math.abs(q.x - pt.x) < 0.5 && Math.abs(q.y - pt.y) < 0.5) used.add(sd); }
        }
        if (it.w * z > 24 && it.h * z > 24) for (const side of SIDE_NAMES) {
          if (used.has(side)) continue;
          const p = sidePoint(it, side); const px = X(p.x) + p.nx * 26, py = Y(p.y) + p.ny * 26;
          s += `<g data-h="plus-${side}" data-for="${it.id}" class="hd h-plus" transform="translate(${px} ${py})"><circle r="11" /><path d="M-4.5 0H4.5M0 -4.5V4.5" /></g>`;
        }
      }
    }
    // connector endpoints
    if (!d && sel.length === 1 && sel[0].type === 'connector') {
      const g = this.nodes.get(sel[0].id)?.g;
      if (g) for (const [k, p] of [['from', g.a], ['to', g.b]]) s += `<circle data-h="ce-${k}" cx="${X(p.x)}" cy="${Y(p.y)}" r="5.5" class="hd h-end" />`;
    }
    // anchors on hover
    const showAnchors = hv && CONNECTABLE.has(hv.type) && !hv.locked && (this.tool === 'select' || this.tool === 'connector') && !this.editing &&
      (!d || ((d.kind === 'conn' || d.kind === 'connEnd') && d.target)) && !(this.sel.has(hv.id) && this.sel.size === 1 && this.tool === 'select');
    if (showAnchors) {
      for (const side of SIDE_NAMES) {
        const p = sidePoint(hv, side);
        const active = d && d.toSide === side;
        s += `<circle data-h="an-${side}" data-for="${hv.id}" cx="${X(p.x) + p.nx * 12}" cy="${Y(p.y) + p.ny * 12}" r="${active ? 6 : 4.5}" class="hd h-anchor${active ? ' on' : ''}" />`;
      }
    }
    if (d && d.kind === 'marquee' && d.moved) {
      const r = d.rect;
      s += `<rect x="${X(r.x)}" y="${Y(r.y)}" width="${r.w * z}" height="${r.h * z}" class="o-marq" />`;
    }
    this.ov.innerHTML = w + s;
  }

  // ---------- context bar
  buildCtx() {
    this.ctxDirty = false;
    const items = this.selItems();
    const c = this.ctx; c.innerHTML = '';
    if (!items.length) { c.classList.add('hidden'); return; }
    const groups = [];
    const add = (...els) => groups.push(els);
    const types = new Set(items.map(i => i.type));
    const only = t => types.size === 1 && types.has(t);
    const locked = items.every(i => i.locked);

    // color
    const colorable = items.filter(i => colorKind(i));
    if (colorable.length && new Set(colorable.map(colorKind)).size === 1) {
      const kind = colorKind(colorable[0]);
      const cur = getColor(colorable[0]);
      const sw = h('button', { class: 'ib swatch-b', 'data-tip': 'Colore' }, h('span', { class: 'sw' + (cur === 'transparent' ? ' none' : ''), style: { background: cur === 'transparent' ? '' : cur } }));
      sw.onclick = () => popover(sw, this.paletteEl(paletteFor(kind), cur, col => { for (const it of colorable) { setColor(it, col); this.touch(it.id); } this.commit(); this.ctxDirty = true; closePopover(); }));
      add(sw);
    }
    if (only('shape')) {
      const cur = items[0].shape;
      const b = btn(cur, 'Forma', () => popover(b, h('div', { class: 'row' }, SHAPES.map(([k, ic, n]) => btn(ic, n, () => { for (const it of items) { it.shape = k; this.touch(it.id); } this.commit(); this.ctxDirty = true; closePopover(); }, { cls: k === cur ? 'on' : '' })))));
      add(b);
    }
    const textual = items.filter(i => TEXTUAL.has(i.type));
    if (textual.length && textual.length === items.filter(i => i.type !== 'connector').length) {
      const cur = textual[0].fs;
      const b = btn('size', 'Dimensione testo', () => popover(b, h('div', { class: 'row' }, SIZES.map(s => h('button', { class: 'ib txt' + (s.v === cur ? ' on' : ''), onclick: () => { for (const it of textual) { it.fs = s.v; this.touch(it.id); } this.commit(); closePopover(); } }, s.n)))));
      const al = textual[0].align || 'center';
      const nextA = { left: 'center', center: 'right', right: 'left' }[al];
      const a = btn({ left: 'taL', center: 'taC', right: 'taR' }[al], 'Allineamento testo', () => { for (const it of textual) { it.align = nextA; this.touch(it.id); } this.commit(); this.ctxDirty = true; });
      const bold = btn('bold', 'Grassetto', () => { const v = !textual.every(i => i.bold); for (const it of textual) { it.bold = v; this.touch(it.id); } this.commit(); this.ctxDirty = true; }, { cls: textual.every(i => i.bold) ? 'on' : '', key: MOD + ' B' });
      add(b, a, bold);
    }
    const conns = items.filter(i => i.type === 'connector');
    if (conns.length) {
      const st = conns[0].style;
      const set = (fn) => { for (const it of conns) { fn(it); this.touch(it.id); } this.commit(); this.ctxDirty = true; };
      add(...[['curve', 'Curvo'], ['elbow', 'Ortogonale'], ['straight', 'Dritto']].map(([k, n]) => btn(k, n, () => set(it => it.style = k), { cls: st === k ? 'on' : '' })));
      add(btn('arrowStart', 'Freccia iniziale', () => { const v = !conns[0].start; set(it => it.start = v); }, { cls: conns[0].start ? 'on' : '' }),
        btn('arrowEnd', 'Freccia finale', () => { const v = !conns[0].end; set(it => it.end = v); }, { cls: conns[0].end ? 'on' : '' }),
        btn('dashed', 'Tratteggio', () => { const v = !conns[0].dash; set(it => it.dash = v); }, { cls: conns[0].dash ? 'on' : '' }));
    }
    if (only('path')) {
      const cur = items[0].sw;
      add(...[[2, 'w1'], [4, 'w2'], [8, 'w3']].map(([v, ic]) => btn(ic, 'Spessore', () => { for (const it of items) { it.sw = v; this.touch(it.id); } this.commit(); this.ctxDirty = true; }, { cls: cur === v ? 'on' : '' })));
    }
    if (only('link') && items.length === 1) add(btn('open', 'Apri link', () => window.open(items[0].url, '_blank', 'noopener')));
    const boxable = items.filter(i => i.type !== 'connector');
    if (boxable.length > 1) {
      const b = btn('alL', 'Allinea', () => popover(b, h('div', { class: 'grid4' },
        ...[['alL', 'left', 'Sinistra'], ['alCX', 'cx', 'Centro orizzontale'], ['alR', 'right', 'Destra'], ['disH', 'dh', 'Distribuisci orizzontale'],
          ['alT', 'top', 'Alto'], ['alCY', 'cy', 'Centro verticale'], ['alB', 'bottom', 'Basso'], ['disV', 'dv', 'Distribuisci verticale']]
          .map(([ic, k, n]) => btn(ic, n, () => this.align(k), { cls: (k === 'dh' || k === 'dv') && boxable.length < 3 ? 'dis' : '' })))));
      add(b);
    }
    add(btn('front', 'Porta in primo piano', () => this.order(1), { key: ']' }), btn('back', 'Porta in fondo', () => this.order(-1), { key: '[' }));
    add(btn(locked ? 'lock' : 'unlock', locked ? 'Sblocca' : 'Blocca', () => { const v = !locked; for (const it of items) it.locked = v; for (const it of items) this.touch(it.id); this.commit(); this.ctxDirty = true; }, { cls: locked ? 'on' : '', key: MOD + ' ⇧ L' }),
      btn('dup', 'Duplica', () => this.duplicate(), { key: MOD + ' D' }),
      btn('trash', 'Elimina', () => { this.removeItems([...this.sel]); this.commit(); }, { key: '⌫' }));
    groups.forEach((g, i) => { if (i) c.append(h('span', { class: 'sep' })); c.append(...g); });
    c.classList.remove('hidden');
    this.placeCtx();
  }
  paletteEl(pal, cur, fn) {
    return h('div', { class: 'palette' }, pal.map(p => h('button', { class: 'pal' + (p.c === cur ? ' on' : '') + (p.c === 'transparent' ? ' none' : ''), 'data-tip': p.n, style: { '--c': p.c }, onclick: () => fn(p.c) })));
  }
  placeCtx() {
    const c = this.ctx;
    const items = this.selItems();
    const d = this.drag;
    if (!items.length || (d && d.moved && d.kind !== 'pan' && d.kind !== 'pinch')) { c.classList.add('fade'); if (!items.length) c.classList.add('hidden'); return; }
    c.classList.remove('fade');
    const b = this.boundsOf(items); if (!b) return;
    const { x: vx, y: vy, z } = this.view;
    const cw = c.offsetWidth, ch = c.offsetHeight, R = this.vpRect;
    let x = (b.x + b.w / 2) * z + vx - cw / 2;
    const gap = items.length === 1 && CONNECTABLE.has(items[0].type) && this.tool === 'select' ? 46 : 16;
    let y = b.y * z + vy - ch - gap;
    if (y < 64) y = (b.y + b.h) * z + vy + gap;
    if (y + ch > R.height - 80) y = Math.max(64, Math.min(y, R.height - 80 - ch));
    x = clamp(x, 8, R.width - cw - 8);
    c.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }

  // ---------- tools
  toolClick(id, b) {
    if (id === 'image') { this.setTool('select'); return this.pickImages(); }
    if (id === 'link') return this.linkPopover(b);
    this.setTool(id);
  }
  setTool(t) {
    if (this.editing) this.endEdit();
    this.tool = t;
    if (t !== 'select' && t !== 'hand') { this.hover = null; }
    this.updateToolbar(); this.updateCursor(); this.ovDirty = true; this.schedule();
  }
  updateCursor() { this.vp.className = 'vp tool-' + (this.space ? 'hand' : this.tool) + (this.drag && this.drag.kind === 'pan' ? ' panning' : '') + (this.view.z < 0.1 ? ' nogrid' : ''); }
  updateToolbar() {
    for (const [id, b] of Object.entries(this.toolBtns)) b.classList.toggle('on', id === this.tool);
    this.toolBtns.shape.innerHTML = icon(this.opts.shape, 18);
    const sb = this.subbar; sb.innerHTML = '';
    let show = true;
    if (this.tool === 'sticky') sb.append(this.paletteEl(PALETTE.slice(1), this.opts.sticky, c => { this.opts.sticky = c; this.updateToolbar(); }));
    else if (this.tool === 'shape') sb.append(...SHAPES.map(([k, ic, n]) => btn(ic, n, () => { this.opts.shape = k; this.updateToolbar(); }, { cls: this.opts.shape === k ? 'on' : '' })));
    else if (this.tool === 'pen') {
      sb.append(this.paletteEl(STROKES, this.opts.pen, c => { this.opts.pen = c; this.updateToolbar(); }), h('span', { class: 'sep' }),
        ...[[2, 'w1'], [4, 'w2'], [8, 'w3']].map(([v, ic]) => btn(ic, 'Spessore', () => { this.opts.penW = v; this.updateToolbar(); }, { cls: this.opts.penW === v ? 'on' : '' })));
    } else show = false;
    sb.classList.toggle('hidden', !show);
  }

  // ---------- pointer
  hitItem(el) {
    const n = el && el.closest && el.closest('[data-id]');
    if (!n || !this.world.contains(n)) return null;
    return this.byId.get(n.dataset.id) || null;
  }
  connectableAt(cx, cy, exclude) {
    for (const el of document.elementsFromPoint(cx, cy)) {
      if (el === this.vp) break;
      if (!this.world.contains(el)) continue;
      const it = this.hitItem(el);
      if (it && CONNECTABLE.has(it.type) && it.id !== exclude) return it;
    }
    return null;
  }

  onDown(e) {
    hideTip(true);
    if (popoverOpen()) closePopover();
    if (this.editing) {
      if (e.target.closest('[contenteditable="true"],[contenteditable="plaintext-only"]')) return;
      this.endEdit();
    }
    if (e.button === 2) return;
    this._vpr = null;
    this.lastEv = e;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        if (this.drag && this.drag.kind === 'pen') this.lTemp.innerHTML = '';
        const [a, b] = [...this.touches.values()];
        this.drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...this.view }, moved: true };
        return;
      }
    }
    this.vp.setPointerCapture(e.pointerId);
    const pt = this.toWorld(e.clientX, e.clientY);
    const base = { p0: pt, c0: { x: e.clientX, y: e.clientY }, moved: false };
    if (e.button === 1 || this.space || this.tool === 'hand') { this.drag = { ...base, kind: 'pan', v0: { ...this.view } }; this.updateCursor(); return; }
    const hEl = e.target.closest('[data-h]');
    if (hEl && (this.tool === 'select' || (this.tool === 'connector' && hEl.dataset.h.startsWith('an-')))) { this.lastDown = null; return this.startHandle(hEl, e, pt, base); }
    const hit = this.hitItem(e.target);

    // double click detection
    const now = performance.now();
    const dbl = this.lastDown && now - this.lastDown.t < 380 && Math.hypot(e.clientX - this.lastDown.x, e.clientY - this.lastDown.y) < 6 && this.lastDown.id === (hit && hit.id);
    this.lastDown = { t: now, x: e.clientX, y: e.clientY, id: hit && hit.id };
    if (dbl && hit && this.tool === 'select') { this.lastDown = null; return this.onDbl(hit, pt); }

    switch (this.tool) {
      case 'select': {
        if (hit) {
          if (e.shiftKey) { this.sel.has(hit.id) ? this.sel.delete(hit.id) : this.sel.add(hit.id); this.selChanged(); if (!this.sel.has(hit.id)) return; }
          else if (!this.sel.has(hit.id)) { this.sel = new Set([hit.id]); this.selChanged(); }
          this.startMove(e, base, hit);
        } else {
          this.drag = { ...base, kind: 'marquee', base: e.shiftKey ? new Set(this.sel) : new Set(), rect: { x: pt.x, y: pt.y, w: 0, h: 0 } };
          if (!e.shiftKey && this.sel.size) { this.sel.clear(); this.selChanged(); }
        }
        break;
      }
      case 'sticky': {
        const it = this.addItem('sticky', { x: pt.x - 100, y: pt.y - 100, fill: this.opts.sticky });
        this.sel = new Set([it.id]); this.selChanged();
        this.setTool('select');
        this.startMove(e, base, it); this.drag.editAfter = it.id;
        break;
      }
      case 'shape': case 'frame': {
        this.drag = { ...base, kind: 'create', type: this.tool };
        break;
      }
      case 'text': {
        const it = this.addItem('text', { x: pt.x, y: pt.y - 14 });
        this.setTool('select');
        this.sel = new Set([it.id]); this.selChanged();
        this.flush();
        this.startEdit(it.id);
        this.drag = null;
        break;
      }
      case 'pen': this.drag = { ...base, kind: 'pen', pts: [[pt.x, pt.y]] }; this.drawTemp(); break;
      case 'eraser': this.drag = { ...base, kind: 'erase', erased: false }; this.eraseAt(e); break;
      case 'connector': {
        const from = this.connectableAt(e.clientX, e.clientY);
        this.drag = { ...base, kind: 'conn', from: from ? { id: from.id } : { x: pt.x, y: pt.y } };
        break;
      }
    }
    this.schedule();
  }

  startHandle(hEl, e, pt, base) {
    const k = hEl.dataset.h;
    if (k.startsWith('r-')) {
      const items = this.selItems().filter(i => i.type !== 'connector');
      const sb = unionRect(items.map(rectOf));
      this.drag = { ...base, kind: 'resize', hd: k.slice(2), sb, orig: items.map(i => ({ it: i, r: rectOf(i), fs: i.fs })) };
    } else if (k.startsWith('ce-')) {
      const c = this.selItems()[0];
      this.drag = { ...base, kind: 'connEnd', conn: c, end: k.slice(3), before: JSON.stringify(c) };
    } else if (k.startsWith('plus-') || k.startsWith('an-')) {
      const side = k.split('-')[1];
      this.drag = { ...base, kind: 'conn', from: { id: hEl.dataset.for, side }, plus: k.startsWith('plus-') ? side : null };
    }
    this.schedule();
  }

  startMove(e, base, hit) {
    let ids = [...this.sel].filter(id => { const it = this.byId.get(id); return it && !it.locked; });
    if (e.altKey && ids.length) { ids = this.cloneItems(ids.map(id => this.byId.get(id)), 0, 0); this.sel = new Set(ids); this.selChanged(); }
    const moving = new Set(ids.filter(id => this.byId.get(id).type !== 'connector'));
    // frames carry their content
    for (const id of [...moving]) {
      const f = this.byId.get(id);
      if (f.type !== 'frame') continue;
      for (const o of this.items) if (o.type !== 'connector' && !moving.has(o.id) && o.id !== id && !o.locked && contains(rectOf(f), rectOf(o))) moving.add(o.id);
    }
    // free connectors in selection
    const freeConns = ids.map(id => this.byId.get(id)).filter(c => c.type === 'connector');
    const start = new Map();
    for (const id of moving) { const it = this.byId.get(id); start.set(id, { x: it.x, y: it.y }); }
    const cstart = freeConns.map(c => ({ c, from: { ...c.from }, to: { ...c.to } }));
    const selRects = ids.map(id => this.byId.get(id)).filter(i => i.type !== 'connector').map(rectOf);
    const sb = unionRect(selRects);
    // snap candidates (visible items)
    const R = this.vpRect, vw = { x: -this.view.x / this.view.z, y: -this.view.y / this.view.z, w: R.width / this.view.z, h: R.height / this.view.z };
    const cand = [];
    for (const o of this.items) if (o.type !== 'connector' && o.type !== 'path' && !moving.has(o.id) && intersects(rectOf(o), vw)) cand.push(rectOf(o));
    this.drag = { ...base, kind: 'move', start, cstart, sb, cand, hit };
  }

  onMove(e) {
    this.lastEv = e;
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d = this.drag;
      if (d && d.kind === 'pinch' && this.touches.size >= 2) {
        const [a, b] = [...this.touches.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y), c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const z = clamp(d.v0.z * dist / d.d0, 0.04, 8), R = this.vpRect;
        const wx = (d.c0.x - R.left - d.v0.x) / d.v0.z, wy = (d.c0.y - R.top - d.v0.y) / d.v0.z;
        this.view = { z, x: c.x - R.left - wx * z, y: c.y - R.top - wy * z };
        this.viewChanged();
        return;
      }
    }
    const pt = this.toWorld(e.clientX, e.clientY);
    this.lastPt = pt;
    const d = this.drag;
    if (!d) return this.updateHover(e, pt);
    if (!d.moved && Math.hypot(e.clientX - d.c0.x, e.clientY - d.c0.y) < 3) return;
    const first = !d.moved;
    d.moved = true;
    if (first && d.kind !== 'pan') this.ctx.classList.add('fade');
    const z = this.view.z;
    switch (d.kind) {
      case 'pan':
        this.view.x = d.v0.x + e.clientX - d.c0.x; this.view.y = d.v0.y + e.clientY - d.c0.y;
        this.viewChanged(); break;
      case 'move': {
        let dx = pt.x - d.p0.x, dy = pt.y - d.p0.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        d.guides = [];
        if (d.sb && !(e.ctrlKey || e.metaKey)) {
          const th = 6 / z;
          const xs = [d.sb.x, d.sb.x + d.sb.w / 2, d.sb.x + d.sb.w], ys = [d.sb.y, d.sb.y + d.sb.h / 2, d.sb.y + d.sb.h];
          let bx = null, by = null;
          for (const c of d.cand) {
            const cx = [c.x, c.x + c.w / 2, c.x + c.w], cy = [c.y, c.y + c.h / 2, c.y + c.h];
            for (const a of xs) for (const b of cx) { const diff = b - (a + dx); if (Math.abs(diff) < th && (!bx || Math.abs(diff) < Math.abs(bx.diff))) bx = { diff, x: b, c }; }
            for (const a of ys) for (const b of cy) { const diff = b - (a + dy); if (Math.abs(diff) < th && (!by || Math.abs(diff) < Math.abs(by.diff))) by = { diff, y: b, c }; }
          }
          if (bx && !(e.shiftKey && dx === 0)) dx += bx.diff;
          if (by && !(e.shiftKey && dy === 0)) dy += by.diff;
          const nb = { x: d.sb.x + dx, y: d.sb.y + dy, w: d.sb.w, h: d.sb.h };
          if (bx) { const all = d.cand.filter(c => [c.x, c.x + c.w / 2, c.x + c.w].some(v => Math.abs(v - bx.x) < 0.5)).concat([nb]); d.guides.push([bx.x, Math.min(...all.map(r => r.y)) - 8, bx.x, Math.max(...all.map(r => r.y + r.h)) + 8]); }
          if (by) { const all = d.cand.filter(c => [c.y, c.y + c.h / 2, c.y + c.h].some(v => Math.abs(v - by.y) < 0.5)).concat([nb]); d.guides.push([Math.min(...all.map(r => r.x)) - 8, by.y, Math.max(...all.map(r => r.x + r.w)) + 8, by.y]); }
        }
        for (const [id, s] of d.start) { const it = this.byId.get(id); it.x = s.x + dx; it.y = s.y + dy; this.dirty.add(id); }
        for (const { c, from, to } of d.cstart) {
          if (!from.id) c.from = { x: from.x + dx, y: from.y + dy };
          if (!to.id) c.to = { x: to.x + dx, y: to.y + dy };
          this.dirty.add(c.id);
        }
        this.ovDirty = true; this.schedule();
        break;
      }
      case 'marquee': {
        const r = { x: Math.min(d.p0.x, pt.x), y: Math.min(d.p0.y, pt.y), w: Math.abs(pt.x - d.p0.x), h: Math.abs(pt.y - d.p0.y) };
        d.rect = r;
        const s = new Set(d.base);
        for (const it of this.items) {
          if (it.locked) continue;
          if (it.type === 'connector') { const g = this.nodes.get(it.id)?.g; if (g && contains(r, { x: g.mid.x, y: g.mid.y, w: 0, h: 0 }) && contains(r, { x: g.a.x, y: g.a.y, w: 0, h: 0 }) && contains(r, { x: g.b.x, y: g.b.y, w: 0, h: 0 })) s.add(it.id); }
          else if (it.type === 'frame' ? contains(r, rectOf(it)) : intersects(r, rectOf(it))) s.add(it.id);
        }
        const changed = s.size !== this.sel.size || [...s].some(id => !this.sel.has(id));
        this.sel = s;
        if (changed) this.ctxDirty = true;
        this.ovDirty = true; this.schedule();
        break;
      }
      case 'resize': this.doResize(e, pt); break;
      case 'create': {
        const r = { x: Math.min(d.p0.x, pt.x), y: Math.min(d.p0.y, pt.y), w: Math.abs(pt.x - d.p0.x), h: Math.abs(pt.y - d.p0.y) };
        if (e.shiftKey) { const s = Math.max(r.w, r.h); r.w = r.h = s; if (pt.x < d.p0.x) r.x = d.p0.x - s; if (pt.y < d.p0.y) r.y = d.p0.y - s; }
        if (!d.item) { d.item = this.addItem(d.type, { ...r, ...(d.type === 'shape' ? { shape: this.opts.shape } : {}) }); this.sel = new Set([d.item.id]); this.selChanged(); }
        Object.assign(d.item, { x: r.x, y: r.y, w: Math.max(r.w, 2), h: Math.max(r.h, 2) });
        this.touch(d.item.id);
        break;
      }
      case 'pen': {
        const l = d.pts[d.pts.length - 1];
        if (Math.hypot(pt.x - l[0], pt.y - l[1]) * z > 1.5) { d.pts.push([pt.x, pt.y]); this.drawTemp(); }
        break;
      }
      case 'erase': this.eraseAt(e); break;
      case 'conn': case 'connEnd': {
        const excl = d.kind === 'conn' ? d.from.id : (d.conn[d.end === 'from' ? 'to' : 'from'].id);
        const t = this.connectableAt(e.clientX, e.clientY, excl);
        let end, toSide;
        if (t) {
          let best = null;
          for (const sd of SIDE_NAMES) { const p = sidePoint(t, sd); const dd = Math.hypot(p.x - pt.x, p.y - pt.y) * z; if (dd < 18 && (!best || dd < best.d)) best = { sd, d: dd }; }
          toSide = best ? best.sd : undefined;
          end = { id: t.id, ...(toSide ? { side: toSide } : {}) };
        } else end = { x: pt.x, y: pt.y };
        d.target = t ? rectOf(t) : null; d.toSide = toSide;
        this.hover = t ? t.id : null;
        if (d.kind === 'conn') { d.to = end; this.drawTemp(); }
        else { d.conn[d.end] = end; this.touch(d.conn.id); }
        this.ovDirty = true; this.schedule();
        break;
      }
    }
  }

  doResize(e, pt) {
    const d = this.drag, sb = d.sb, hd = d.hd;
    const dx = pt.x - d.p0.x, dy = pt.y - d.p0.y;
    const single = d.orig.length === 1 ? d.orig[0].it : null;
    const isText = single && single.type === 'text';
    const min = 8;
    let x1 = sb.x, y1 = sb.y, x2 = sb.x + sb.w, y2 = sb.y + sb.h;
    if (hd.includes('w')) x1 = Math.min(sb.x + dx, x2 - min);
    if (hd.includes('e')) x2 = Math.max(sb.x + sb.w + dx, x1 + min);
    if (!isText) {
      if (hd.includes('n')) y1 = Math.min(sb.y + dy, y2 - min);
      if (hd.includes('s')) y2 = Math.max(sb.y + sb.h + dy, y1 + min);
    }
    let w = x2 - x1, hh = y2 - y1;
    const aspectDefault = single && (single.type === 'image' || single.type === 'sticky');
    const lock = hd.length === 2 && !isText && (aspectDefault !== e.shiftKey);
    if (lock) {
      const s = Math.max(w / sb.w, hh / sb.h);
      w = sb.w * s; hh = sb.h * s;
      if (hd.includes('w')) x1 = x2 - w; else x2 = x1 + w;
      if (hd.includes('n')) y1 = y2 - hh; else y2 = y1 + hh;
    }
    const sx = w / sb.w, sy = hh / sb.h;
    for (const { it, r } of d.orig) {
      if (isText) { it.x = x1; it.w = w; it.aw = false; }
      else if (it.type === 'text') { it.x = x1 + (r.x - sb.x) * sx; it.y = y1 + (r.y - sb.y) * sy; }
      else { it.x = x1 + (r.x - sb.x) * sx; it.y = y1 + (r.y - sb.y) * sy; it.w = Math.max(1, r.w * sx); it.h = Math.max(1, r.h * sy); }
      this.dirty.add(it.id);
    }
    this.ovDirty = true; this.schedule();
  }

  onUp(e, cancel) {
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.drag && this.drag.kind === 'pinch') { if (this.touches.size < 2) this.drag = null; return; }
    }
    const d = this.drag;
    this.drag = null;
    if (d && d.moved) this.lastDown = null;
    try { this.vp.releasePointerCapture(e.pointerId); } catch {}
    if (!d) return;
    switch (d.kind) {
      case 'pan': this.updateCursor(); break;
      case 'move':
        if (d.moved) { this.commit(); }
        else if (!e.shiftKey && d.hit && this.sel.size > 1) { this.sel = new Set([d.hit.id]); this.selChanged(); }
        if (d.editAfter) { this.commit(); this.flush(); this.startEdit(d.editAfter); }
        break;
      case 'marquee': if (!d.moved && !e.shiftKey) { this.sel.clear(); } this.selChanged(); break;
      case 'resize':
        if (d.moved) {
          for (const { it } of d.orig) if (it.type === 'path' && (it.w !== it.ow || it.h !== it.oh)) {
            const sx = it.w / (it.ow || 1), sy = it.h / (it.oh || 1);
            it.pts = it.pts.map(([a, b]) => [+(a * sx).toFixed(1), +(b * sy).toFixed(1)]); it.ow = it.w; it.oh = it.h; this.dirty.add(it.id);
          }
          this.commit();
        }
        break;
      case 'create': {
        let it = d.item;
        if (!it) {
          const def = d.type === 'frame' ? { w: 800, h: 560 } : { w: 200, h: this.opts.shape === 'rect' ? 120 : 200 };
          it = this.addItem(d.type, { x: d.p0.x - def.w / 2, y: d.p0.y - def.h / 2, ...def, ...(d.type === 'shape' ? { shape: this.opts.shape } : {}) });
          this.sel = new Set([it.id]); this.selChanged();
        } else if (it.w < 16 && it.h < 16) {
          Object.assign(it, d.type === 'frame' ? { w: 800, h: 560 } : { w: 200, h: 120 }); this.touch(it.id);
        }
        if (d.type === 'frame') { this.items.splice(this.items.indexOf(it), 1); this.items.unshift(it); this.orderDirty = true; }
        this.setTool('select');
        this.commit();
        if (d.type === 'frame') { this.flush(); this.startEdit(it.id, true); }
        break;
      }
      case 'pen': {
        this.lTemp.innerHTML = '';
        if (cancel) break;
        const xs = d.pts.map(p => p[0]), ys = d.pts.map(p => p[1]);
        const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(Math.max(...xs) - x, 1), hh = Math.max(Math.max(...ys) - y, 1);
        const pts = d.pts.map(([a, b]) => [+(a - x).toFixed(1), +(b - y).toFixed(1)]);
        this.addItem('path', { x, y, w, h: hh, ow: w, oh: hh, pts, color: this.opts.pen, sw: this.opts.penW });
        this.commit();
        break;
      }
      case 'erase': if (d.erased) this.commit(); break;
      case 'conn': {
        this.lTemp.innerHTML = '';
        if (cancel) break;
        if (!d.moved) { if (d.plus) this.quickAdd(d.plus); break; }
        const to = d.to || { x: this.lastPt.x, y: this.lastPt.y };
        if (!to.id && !d.from.id) { const dist = Math.hypot(to.x - d.from.x, to.y - d.from.y) * this.view.z; if (dist < 8) break; }
        const c = this.addItem('connector', { from: d.from, to });
        this.sel = new Set([c.id]); this.selChanged();
        if (this.tool === 'connector') this.setTool('select');
        this.commit();
        break;
      }
      case 'connEnd': if (d.moved) this.commit(); break;
    }
    this.ctx.classList.remove('fade');
    this.ovDirty = true; this.ctxDirty = true; this.schedule();
  }

  updateHover(e, pt) {
    if (e.target.closest && e.target.closest('[data-h]')) return;
    let hit = this.hitItem(e.target);
    if (hit && hit.type === 'frame') hit = null;
    let id = hit ? hit.id : null;
    if (!id && this.hover) {
      const hv = this.byId.get(this.hover);
      const pad = 30 / this.view.z;
      if (hv && hv.type !== 'connector' && contains({ x: hv.x - pad, y: hv.y - pad, w: hv.w + pad * 2, h: hv.h + pad * 2 }, { x: pt.x, y: pt.y, w: 0, h: 0 })) id = hv.id;
    }
    if (id !== this.hover) { this.hover = id; this.ovDirty = true; this.schedule(); }
  }

  drawTemp() {
    const d = this.drag;
    if (d.kind === 'pen') {
      this.lTemp.innerHTML = `<path d="${smoothPath(d.pts)}" fill="none" stroke="${this.opts.pen}" stroke-width="${this.opts.penW}" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else if (d.kind === 'conn') {
      const tmp = { ...DEFAULTS.connector(), from: d.from, to: d.to || { x: d.p0.x, y: d.p0.y } };
      const g = connGeom(tmp, this.byId);
      this.lTemp.innerHTML = `<path d="${g.d}" fill="none" stroke="${BLUE}" stroke-width="${2 / this.view.z}" stroke-linecap="round"/><path d="${arrowHead(g.b, g.endDir, 2 / this.view.z)}" fill="${BLUE}"/>`;
    }
  }

  eraseAt(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const it = this.hitItem(el);
    if (it && (it.type === 'path') && !it.locked) { this.removeItems([it.id]); this.drag.erased = true; }
  }

  onDbl(hit) {
    if (hit.type === 'link') return window.open(hit.url, '_blank', 'noopener');
    if (hit.locked) return;
    if (TEXTUAL.has(hit.type) || hit.type === 'frame' || hit.type === 'connector') { this.sel = new Set([hit.id]); this.selChanged(); this.startEdit(hit.id, hit.type === 'frame' || hit.type === 'connector'); }
  }

  // ---------- text editing
  startEdit(id, selectAll = false) {
    const it = this.byId.get(id); const n = this.nodes.get(id);
    if (!it || !n) return;
    const el = it.type === 'frame' ? n.title : it.type === 'connector' ? n.label : n.txt;
    if (!el) return;
    const key = it.type === 'frame' ? 'name' : it.type === 'connector' ? 'label' : 'text';
    this.editing = id; this.editKey = key; this.editBefore = it[key] || '';
    if (it.type === 'connector') { n.label.style.display = ''; }
    n.el.classList.add('editing');
    el.contentEditable = PLAIN;
    el.spellcheck = false;
    el.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(el); if (!selectAll) r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    el.oninput = () => { it[key] = el.innerText.replace(/\n$/, ''); this.dirty.add(id); this.ovDirty = true; this.schedule(); };
    el.onblur = () => this.endEdit();
    el.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) || (ev.key === 'Enter' && !ev.shiftKey && key !== 'text')) { ev.preventDefault(); el.blur(); }
      if (ev.key === 'Tab') { ev.preventDefault(); }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'b' && key === 'text') { ev.preventDefault(); it.bold = !it.bold; this.touch(id); this.ctxDirty = true; }
    };
    if (PLAIN !== 'plaintext-only') el.onpaste = ev => { ev.preventDefault(); document.execCommand('insertText', false, ev.clipboardData.getData('text/plain')); };
    this.ovDirty = true; this.ctxDirty = true; this.schedule();
  }
  endEdit() {
    const id = this.editing; if (!id) return;
    this.editing = null;
    const it = this.byId.get(id); const n = this.nodes.get(id);
    if (n) {
      n.el.classList.remove('editing');
      for (const el of [n.txt, n.title, n.label]) if (el) { el.contentEditable = 'false'; el.oninput = el.onblur = el.onkeydown = null; }
    }
    getSelection().removeAllRanges();
    if (it) {
      const k = this.editKey;
      it[k] = (it[k] || '').replace(/\s+$/, '');
      if (k === 'name' && !it[k]) it[k] = 'Sezione';
      if (it.type === 'text' && !it.text.trim()) { this.removeItems([id]); }
      this.touch(id);
    }
    this.commit();
    this.ctxDirty = true; this.schedule();
  }

  // ---------- items
  addItem(type, props = {}) {
    const it = { id: uid(), type, x: 0, y: 0, ...DEFAULTS[type](), ...props };
    this.items.push(it); this.byId.set(it.id, it);
    this.touch(it.id);
    return it;
  }
  removeItems(ids) {
    const del = new Set(ids);
    if (this.editing && del.has(this.editing)) { this.editing = null; }
    for (const c of this.items) {
      if (c.type !== 'connector' || del.has(c.id)) continue;
      const fa = c.from.id && del.has(c.from.id), fb = c.to.id && del.has(c.to.id);
      if (fa && fb) { del.add(c.id); continue; }
      if (fa || fb) {
        const { a, b } = connEnds(c, this.byId);
        if (fa) c.from = { x: a.x, y: a.y };
        if (fb) c.to = { x: b.x, y: b.y };
        this.dirty.add(c.id);
      }
    }
    this.items = this.items.filter(i => !del.has(i.id));
    for (const id of del) { this.byId.delete(id); this.dirty.add(id); this.sel.delete(id); }
    if (this.hover && del.has(this.hover)) this.hover = null;
    this.selChanged();
  }
  cloneItems(list, dx, dy, scanBoard = true) {
    const map = new Map();
    for (const it of list) if (it.type !== 'connector') map.set(it.id, uid());
    // include connectors between cloned items
    const conns = new Set(list.filter(i => i.type === 'connector'));
    if (scanBoard) for (const c of this.items) if (c.type === 'connector' && map.has(c.from.id) && map.has(c.to.id)) conns.add(c);
    for (const c of conns) map.set(c.id, uid());
    const out = [];
    const src = [...list.filter(i => i.type !== 'connector'), ...conns];
    for (const it of src) {
      const cp = JSON.parse(JSON.stringify(it));
      cp.id = map.get(it.id);
      if (cp.type === 'connector') {
        const { a, b } = connEnds(it, this.byId);
        cp.from = it.from.id && map.has(it.from.id) ? { ...it.from, id: map.get(it.from.id) } : { x: a.x + dx, y: a.y + dy };
        cp.to = it.to.id && map.has(it.to.id) ? { ...it.to, id: map.get(it.to.id) } : { x: b.x + dx, y: b.y + dy };
      } else { cp.x += dx; cp.y += dy; cp.locked = false; }
      if (cp.type === 'frame') this.items.unshift(cp); else this.items.push(cp);
      this.byId.set(cp.id, cp); this.dirty.add(cp.id); out.push(cp.id);
    }
    this.orderDirty = true; this.schedule();
    return out;
  }
  duplicate() {
    const list = this.selItems(); if (!list.length) return;
    const ids = this.cloneItems(list, 24, 24);
    this.sel = new Set(ids); this.selChanged(); this.commit();
  }
  order(dir) {
    const s = this.sel; if (!s.size) return;
    const a = this.items.filter(i => s.has(i.id)), b = this.items.filter(i => !s.has(i.id));
    this.items = dir > 0 ? [...b, ...a] : [...a, ...b];
    this.orderDirty = true; this.commit(); this.schedule();
  }
  align(k) {
    const list = this.selItems().filter(i => i.type !== 'connector' && !i.locked);
    if (list.length < 2) return;
    const b = unionRect(list.map(rectOf));
    if (k === 'dh' || k === 'dv') {
      if (list.length < 3) return;
      const hz = k === 'dh';
      const sorted = [...list].sort((p, q) => hz ? p.x - q.x : p.y - q.y);
      const total = sorted.reduce((s, i) => s + (hz ? i.w : i.h), 0);
      const gap = ((hz ? b.w : b.h) - total) / (sorted.length - 1);
      let pos = hz ? b.x : b.y;
      for (const it of sorted) { if (hz) it.x = pos; else it.y = pos; pos += (hz ? it.w : it.h) + gap; }
    } else for (const it of list) {
      if (k === 'left') it.x = b.x; if (k === 'right') it.x = b.x + b.w - it.w; if (k === 'cx') it.x = b.x + b.w / 2 - it.w / 2;
      if (k === 'top') it.y = b.y; if (k === 'bottom') it.y = b.y + b.h - it.h; if (k === 'cy') it.y = b.y + b.h / 2 - it.h / 2;
    }
    for (const it of list) this.dirty.add(it.id);
    this.ovDirty = true; this.commit(); this.schedule();
  }
  quickAdd(side) {
    const src = this.byId.get([...this.sel][0]); if (!src) return;
    const type = src.type === 'sticky' || src.type === 'shape' ? src.type : 'shape';
    const w = type === src.type ? src.w : 200, hh = type === src.type ? src.h : 120;
    const gap = 96;
    let x = src.x + src.w / 2 - w / 2, y = src.y + src.h / 2 - hh / 2;
    if (side === 'right') x = src.x + src.w + gap; if (side === 'left') x = src.x - gap - w;
    if (side === 'bottom') y = src.y + src.h + gap; if (side === 'top') y = src.y - gap - hh;
    const horiz = side === 'left' || side === 'right';
    for (let i = 0; i < 8; i++) {
      const r = { x, y, w, h: hh };
      if (!this.items.some(o => o.type !== 'connector' && o.type !== 'frame' && intersects(r, rectOf(o)))) break;
      if (horiz) y += hh + 40; else x += w + 40;
    }
    const props = type === src.type ? { fill: src.fill, shape: src.shape, fs: src.fs, align: src.align, bold: src.bold } : {};
    for (const k in props) if (props[k] === undefined) delete props[k];
    const it = this.addItem(type, { x, y, w, h: hh, ...props, text: '' });
    const opp = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[side];
    this.addItem('connector', { from: { id: src.id, side }, to: { id: it.id, side: opp }, style: 'curve' });
    this.sel = new Set([it.id]); this.selChanged();
    this.commit();
    // keep in view
    const R = this.vpRect, z = this.view.z;
    const sx = x * z + this.view.x, sy = y * z + this.view.y;
    if (sx < 40 || sy < 70 || sx + w * z > R.width - 40 || sy + hh * z > R.height - 110) {
      const nx = this.view.x + (sx < 40 ? 40 - sx + 40 : sx + w * z > R.width - 40 ? R.width - 80 - (sx + w * z) : 0);
      const ny = this.view.y + (sy < 70 ? 110 - sy : sy + hh * z > R.height - 110 ? R.height - 150 - (sy + hh * z) : 0);
      this.animateTo({ z, x: nx, y: ny }, 220);
    }
    this.flush(); this.startEdit(it.id);
  }
  selChanged() { this.ctxDirty = true; this.ovDirty = true; this.schedule(); }

  // ---------- media & links
  async pickImages() {
    const files = await pickFiles('image/*');
    if (files.length) this.addImages(files, this.viewCenter());
  }
  async addImages(files, pt) {
    this.setStatus('saving');
    const loaded = [];
    for (const f of files) {
      try {
        const { url } = await api.upload(f);
        const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
        let w = im.naturalWidth || 400, hh = im.naturalHeight || 300;
        const s = Math.min(1, 560 / Math.max(w, hh)); w *= s; hh *= s;
        loaded.push({ url, w, h: hh });
      } catch { toast('x', f.name); }
    }
    if (!loaded.length) return this.setStatus('saved');
    const gap = 24, total = loaded.reduce((s, l) => s + l.w, 0) + gap * (loaded.length - 1);
    let x = pt.x - total / 2; const ids = [];
    for (const l of loaded) { const it = this.addItem('image', { x, y: pt.y - l.h / 2, w: l.w, h: l.h, src: l.url }); ids.push(it.id); x += l.w + gap; }
    this.sel = new Set(ids); this.selChanged(); this.commit();
  }
  addLink(url, pt) {
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let site = url; try { site = new URL(url).hostname.replace(/^www\./, ''); } catch {}
    const it = this.addItem('link', { x: pt.x - 160, y: pt.y - 60, url, site, title: '', desc: '', image: '', loading: true });
    this.sel = new Set([it.id]); this.selChanged(); this.commit();
    api.unfurl(url).then(m => {
      Object.assign(it, { title: m.title || '', desc: m.desc || '', image: m.image || '', site: m.site || site });
    }).catch(() => {}).finally(() => { delete it.loading; if (this.byId.has(it.id)) { this.touch(it.id); this.commit(true); } });
  }
  linkPopover(b) {
    const inp = h('input', { class: 'pop-in', placeholder: 'https://', spellcheck: 'false' });
    const go = () => { const v = inp.value.trim(); if (!v) return; closePopover(); this.addLink(v, this.viewCenter()); };
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); if (e.key === 'Escape') closePopover(); });
    popover(b, h('div', { class: 'row' }, h('span', { class: 'pop-ic', html: icon('link', 16) }), inp, btn('check', 'Aggiungi', go)));
    setTimeout(() => inp.focus(), 30);
  }

  // ---------- clipboard
  onCopy(e) {
    if (this.editing || e.target.closest?.('input,textarea')) return false;
    const list = this.selItems(); if (!list.length) return false;
    const ids = new Set(list.map(i => i.id));
    const extra = this.items.filter(c => c.type === 'connector' && !ids.has(c.id) && ids.has(c.from.id) && ids.has(c.to.id));
    const data = JSON.stringify({ plancia: 1, items: [...list, ...extra] });
    e.clipboardData.setData('text/plain', data);
    e.preventDefault();
    this.clip = data;
    return true;
  }
  onPaste(e) {
    if (this.editing || e.target.closest?.('input,textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')) return;
    e.preventDefault();
    const cd = e.clipboardData;
    const pt = this.lastPt && this.lastEv ? this.lastPt : this.viewCenter();
    const files = [...cd.files].filter(f => f.type.startsWith('image/'));
    if (files.length) return this.addImages(files, pt);
    const txt = cd.getData('text/plain');
    if (!txt) return;
    if (txt.startsWith('{"plancia"')) {
      try {
        const data = JSON.parse(txt);
        const list = data.items;
        const tmp = new Map(list.map(i => [i.id, i]));
        const b = unionRect(list.filter(i => i.type !== 'connector').map(rectOf)) || { x: 0, y: 0, w: 0, h: 0 };
        // resolve connectors against pasted items only
        const saved = this.byId; this.byId = new Map([...saved, ...tmp]);
        const R = this.vpRect, z = this.view.z;
        const vis = { x: -this.view.x / z, y: -this.view.y / z, w: R.width / z, h: R.height / z };
        let dx, dy;
        if (this.items.some(i => tmp.has(i.id)) && intersects(b, vis)) { this.pasteN = (this.pasteN || 0) + 1; dx = dy = 24 * this.pasteN; }
        else { const c = this.viewCenter(); dx = c.x - (b.x + b.w / 2); dy = c.y - (b.y + b.h / 2); this.pasteN = 0; }
        const ids = this.cloneItems(list, dx, dy, false);
        this.byId = saved; for (const id of ids) { const it = this.items.find(i => i.id === id); this.byId.set(id, it); }
        this.sel = new Set(ids); this.selChanged(); this.commit();
      } catch {}
      return;
    }
    const t = txt.trim();
    if (URL_RE.test(t)) return this.addLink(t, pt);
    const it = this.addItem('sticky', { x: pt.x - 100, y: pt.y - 100, text: t.slice(0, 2000), fill: this.opts.sticky });
    this.sel = new Set([it.id]); this.selChanged(); this.commit();
  }

  // ---------- keyboard
  onKey(e) {
    const tgt = e.target;
    if (tgt.closest && tgt.closest('input,textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); if (!this.space) { this.space = true; this.updateCursor(); } return; }
    if (mod) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (k === 'y') { e.preventDefault(); this.redo(); return; }
      if (k === 'd') { e.preventDefault(); this.duplicate(); return; }
      if (k === 'a') { e.preventDefault(); this.sel = new Set(this.items.filter(i => !i.locked).map(i => i.id)); this.selChanged(); return; }
      if (k === '=' || k === '+') { e.preventDefault(); this.zoomBy(1.5); return; }
      if (k === '-') { e.preventDefault(); this.zoomBy(1 / 1.5); return; }
      if (k === '0') { e.preventDefault(); this.zoomTo1(); return; }
      if (k === 'l' && e.shiftKey) { e.preventDefault(); const l = this.selItems(); const v = !l.every(i => i.locked); for (const i of l) { i.locked = v; this.touch(i.id); } this.commit(); this.ctxDirty = true; return; }
      if (k === 'b') { e.preventDefault(); const l = this.selItems().filter(i => TEXTUAL.has(i.type)); const v = !l.every(i => i.bold); for (const i of l) { i.bold = v; this.touch(i.id); } this.commit(); this.ctxDirty = true; return; }
      return;
    }
    if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); return this.fitAll(); }
    if (e.shiftKey && e.code === 'Digit2') { e.preventDefault(); return this.fitSel(); }
    if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); return this.zoomTo1(); }
    if (k === 'backspace' || k === 'delete') { if (this.sel.size) { e.preventDefault(); this.removeItems([...this.sel].filter(id => !this.byId.get(id)?.locked)); this.commit(); } return; }
    if (k === 'escape') { if (popoverOpen()) return closePopover(); if (this.tool !== 'select') this.setTool('select'); else if (this.sel.size) { this.sel.clear(); this.selChanged(); } return; }
    if (k === 'enter') { const l = this.selItems(); if (l.length === 1 && !l[0].locked && (TEXTUAL.has(l[0].type) || l[0].type === 'frame' || l[0].type === 'connector')) { e.preventDefault(); this.startEdit(l[0].id, true); } return; }
    if (k.startsWith('arrow')) {
      const l = this.selItems().filter(i => i.type !== 'connector' && !i.locked); if (!l.length) return;
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      const dx = k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, dy = k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0;
      for (const i of l) { i.x += dx; i.y += dy; this.dirty.add(i.id); }
      this.ovDirty = true; this.schedule();
      clearTimeout(this.nudgeT); this.nudgeT = setTimeout(() => this.commit(), 400);
      return;
    }
    if (k === ']') return this.order(1);
    if (k === '[') return this.order(-1);
    if (e.key === '?') return this.keysPanel(this.el.querySelector('[data-tip="Scorciatoie"]'));
    const map = { v: 'select', h: 'hand', s: 'sticky', r: 'shape', o: 'shape', t: 'text', l: 'connector', x: 'connector', p: 'pen', e: 'eraser', f: 'frame' };
    if (k === 'o') this.opts.shape = 'ellipse';
    if (k === 'r') this.opts.shape = 'rect';
    if (map[k]) { this.setTool(map[k]); return; }
    if (k === 'i') { this.pickImages(); return; }
    if (k === 'k') { this.linkPopover(this.toolBtns.link); return; }
  }

  // ---------- history & persistence
  commit(merge = false) {
    const s = JSON.stringify(this.items);
    if (s === this.hist[this.hi]) return;
    if (merge) this.hist[this.hi] = s;
    else {
      this.hist = this.hist.slice(0, this.hi + 1);
      this.hist.push(s);
      if (this.hist.length > 150) this.hist.shift();
      this.hi = this.hist.length - 1;
    }
    this.updateHistBtns();
    this.scheduleSave();
  }
  undo() { if (this.editing) this.endEdit(); if (this.hi > 0) { this.hi--; this.restore(); } }
  redo() { if (this.editing) this.endEdit(); if (this.hi < this.hist.length - 1) { this.hi++; this.restore(); } }
  restore() {
    this.items = JSON.parse(this.hist[this.hi]);
    this.reindex();
    for (const id of [...this.sel]) if (!this.byId.has(id)) this.sel.delete(id);
    this.allDirty = true; this.orderDirty = true; this.selChanged();
    this.updateHistBtns(); this.scheduleSave();
  }
  updateHistBtns() { this.undoB.disabled = this.hi <= 0; this.redoB.disabled = this.hi >= this.hist.length - 1; }

  payload() { return { name: this.p.name, view: this.view, items: this.items }; }
  setStatus(s) {
    const m = { saving: ['saving', 'Salvataggio…'], saved: ['saved', 'Salvato'], offline: ['offline', 'Non salvato — nuovo tentativo'] }[s];
    this.status.innerHTML = icon(m[0], 16); this.status.dataset.tip = m[1]; this.status.className = 'status ' + s;
  }
  scheduleSave() { this.setStatus('saving'); clearTimeout(this.saveT); this.saveT = setTimeout(() => this.save(), 1200); this.thumbDirty = true; }
  scheduleViewSave() { if (this.saveT) return; clearTimeout(this.vsT); this.vsT = setTimeout(() => { if (!this.saveT) api.save(this.p.id, this.payload()).catch(() => {}); }, 1500); }
  async save() {
    this.saveT = 0;
    try {
      await api.save(this.p.id, this.payload());
      this.setStatus('saved');
      clearTimeout(this.thumbT); this.thumbT = setTimeout(() => this.makeThumb(), 8000);
    } catch { this.setStatus('offline'); this.saveT = setTimeout(() => this.save(), 4000); }
  }
  async makeThumb() {
    this.thumbDirty = false;
    try {
      const cv = await renderToCanvas(this.items, { maxW: 560, maxH: 350 });
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82));
      if (blob) await api.thumb(this.p.id, blob);
    } catch {}
  }

  // ---------- menus
  zoomMenu(b) {
    const row = (ic, txt, key, fn) => h('button', { class: 'mi', onclick: () => { closePopover(); fn(); } }, h('span', { class: 'mi-ic', html: icon(ic, 16) }), h('span', {}, txt), h('kbd', {}, key));
    popover(b, h('div', { class: 'menu' },
      row('zoomIn', 'Zoom +', MOD + ' +', () => this.zoomBy(1.5)),
      row('zoomOut', 'Zoom −', MOD + ' −', () => this.zoomBy(1 / 1.5)),
      row('fit', 'Adatta', '⇧ 1', () => this.fitAll()),
      row('fitSel', 'Selezione', '⇧ 2', () => this.fitSel()),
      row('search', '100%', '⇧ 0', () => this.zoomTo1())), { place: 'bottom' });
  }
  exportMenu(b) {
    const row = (ic, txt, fn) => h('button', { class: 'mi', onclick: () => { closePopover(); fn(); } }, h('span', { class: 'mi-ic', html: icon(ic, 16) }), h('span', {}, txt));
    const name = this.p.name.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'plancia';
    popover(b, h('div', { class: 'menu' },
      row('png', 'PNG', async () => {
        const list = this.sel.size ? this.selItems() : this.items;
        if (!list.length) return;
        const ids = new Set(list.map(i => i.id));
        const extra = this.items.filter(i => i.type !== 'connector' && !ids.has(i.id) && list.some(c => c.type === 'connector' && (c.from.id === i.id || c.to.id === i.id)));
        const cv = await renderToCanvas([...extra, ...list], { scale: 2, fit: false, pad: 48 });
        try { cv.toBlob(bl => bl ? download(bl, name + '.png') : toast('x', 'Export non riuscito'), 'image/png'); } catch { toast('x', 'Export non riuscito'); }
      }),
      row('json', 'JSON', () => download(new Blob([JSON.stringify({ plancia: 1, ...this.payload() }, null, 1)], { type: 'application/json' }), name + '.json'))), { place: 'bottom' });
  }
  keysPanel(b) {
    if (!b) return;
    const rows = [
      ['select', 'V'], ['hand', 'H · Space'], ['sticky', 'S'], ['rect', 'R'], ['ellipse', 'O'], ['text', 'T'], ['connector', 'L'], ['pen', 'P'], ['eraser', 'E'], ['frame', 'F'], ['image', 'I'], ['link', 'K'],
      ['undo', MOD + ' Z'], ['redo', MOD + ' ⇧ Z'], ['dup', MOD + ' D'], ['copy', MOD + ' C / V'], ['trash', '⌫'], ['lock', MOD + ' ⇧ L'], ['bold', MOD + ' B'],
      ['front', ']'], ['back', '['], ['fit', '⇧ 1'], ['fitSel', '⇧ 2'], ['zoomIn', MOD + ' + / −'], ['rename', 'Enter · doppio clic'],
    ];
    popover(b, h('div', { class: 'keys' }, rows.map(([ic, k]) => h('div', { class: 'k' }, h('span', { html: icon(ic, 16) }), h('kbd', {}, k)))), { place: 'bottom' });
  }
}
