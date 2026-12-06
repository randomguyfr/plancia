import { api } from './api.js';
import { icon } from './icons.js';
import { h, btn, popover, closePopover, pickFiles, toast, ago } from './ui.js';

export class Archive {
  constructor(root) {
    this.root = root; this.q = ''; this.list = [];
    this.el = h('div', { class: 'archive' });
    root.append(this.el);
    this.build();
    this.load();
    this.onKey = e => {
      if (e.target.closest('input,[contenteditable="true"],[contenteditable="plaintext-only"]')) return;
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key === 'f')) { e.preventDefault(); this.search.focus(); }
      if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); this.create(); }
    };
    addEventListener('keydown', this.onKey);
  }
  destroy() { removeEventListener('keydown', this.onKey); closePopover(); this.el.remove(); }

  build() {
    this.search = h('input', { class: 'search-in', placeholder: 'Cerca', spellcheck: 'false', oninput: e => { this.q = e.target.value.trim().toLowerCase(); this.renderGrid(); } });
    const head = h('header', { class: 'a-head' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }), h('span', {}, 'Plancia')),
      h('label', { class: 'search', html: icon('search', 16) }, this.search),
      h('div', { class: 'a-actions' },
        btn('import', 'Importa progetto (.json)', () => this.importJSON()),
        btn('plus', 'Nuovo progetto', () => this.create(), { cls: 'primary', key: 'N' })));
    this.grid = h('div', { class: 'grid' });
    this.el.append(head, h('main', { class: 'a-main' }, this.grid));
  }

  async load() {
    try { this.list = await api.list(); }
    catch (e) { this.list = []; toast('offline', e && e.message && !/fetch/i.test(e.message) ? e.message : 'Server non raggiungibile'); }
    this.renderGrid();
  }

  renderGrid() {
    const items = this.list.filter(p => !this.q || p.name.toLowerCase().includes(this.q));
    this.grid.innerHTML = '';
    if (!this.q) this.grid.append(h('button', { class: 'card new', 'data-tip': 'Nuovo progetto', 'data-key': 'N', onclick: () => this.create(), html: icon('plus', 28, 1.4) }));
    for (const p of items) this.grid.append(this.card(p));
  }

  card(p) {
    const thumb = h('div', { class: 'thumb' });
    if (p.thumb) thumb.append(h('img', { src: api.thumbUrl(p.id, p.thumb), alt: '', loading: 'lazy', draggable: 'false' }));
    else thumb.append(h('div', { class: 'thumb-empty', html: icon('grid', 22, 1.3) }));
    const name = h('div', { class: 'c-name' }, p.name);
    const el = h('div', { class: 'card', tabindex: 0 },
      thumb,
      h('div', { class: 'c-meta' }, name, h('span', { class: 'c-date' }, ago(p.updated))),
      h('div', { class: 'c-tools' },
        btn('rename', 'Rinomina', e => { e.stopPropagation(); this.rename(p, name); }, { size: 15 }),
        btn('dup', 'Duplica', async e => { e.stopPropagation(); await api.duplicate(p.id); this.load(); }, { size: 15 }),
        btn('trash', 'Elimina', e => { e.stopPropagation(); this.confirmDelete(p, e.currentTarget); }, { size: 15, cls: 'danger' })));
    el.addEventListener('click', () => { if (!name.isContentEditable) location.hash = '#/p/' + p.id; });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === el) location.hash = '#/p/' + p.id; });
    return el;
  }

  rename(p, el) {
    el.contentEditable = 'plaintext-only';
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const done = async (save) => {
      el.contentEditable = 'false';
      const v = el.textContent.trim();
      if (save && v && v !== p.name) { p.name = v; await api.rename(p.id, v); }
      el.textContent = p.name;
    };
    el.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') { el.textContent = p.name; el.blur(); } };
    el.onclick = e => e.stopPropagation();
    el.onblur = () => done(true);
  }

  confirmDelete(p, anchor) {
    popover(anchor, h('div', { class: 'row' },
      h('button', { class: 'ib', 'data-tip': 'Annulla', html: icon('x', 16), onclick: () => closePopover() }),
      h('button', { class: 'ib danger-solid', 'data-tip': 'Elimina definitivamente', html: icon('trash', 16), onclick: async () => { closePopover(); await api.remove(p.id); this.list = this.list.filter(x => x.id !== p.id); this.renderGrid(); } })
    ), { place: 'bottom' });
  }

  async create() {
    const p = await api.create({ name: 'Senza titolo' });
    location.hash = '#/p/' + p.id;
  }

  async importJSON() {
    const [f] = await pickFiles('.json,application/json', false);
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.items)) throw 0;
      const p = await api.create({ name: data.name || f.name.replace(/\.json$/, ''), items: data.items, view: data.view });
      location.hash = '#/p/' + p.id;
    } catch { toast('x', 'File non valido'); }
  }
}
