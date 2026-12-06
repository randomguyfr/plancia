import { api } from './api.js';
import { Archive } from './archive.js';
import { Board } from './board.js';
import { initTooltips, toast, closePopover, hideTip } from './ui.js';

const root = document.getElementById('app');
let current = null, seq = 0;

async function route() {
  const my = ++seq;
  closePopover(); hideTip(true);
  const prev = current; current = null;
  if (prev) await prev.destroy();
  if (my !== seq) return;
  const m = location.hash.match(/^#\/p\/([a-z0-9]+)/);
  if (m) {
    try {
      const p = await api.get(m[1]);
      if (my !== seq) return;
      current = new Board(root, p);
    } catch { toast('x', 'Progetto non trovato'); location.hash = '#/'; }
  } else {
    document.title = 'Plancia';
    current = new Archive(root);
  }
}

initTooltips();
addEventListener('hashchange', route);
document.fonts.ready.then(route);
