import { lum } from './geom.js';

export const FONT = 'Ronzino, ui-sans-serif, system-ui, sans-serif';

export const PALETTE = [
  { c: '#2b2b2f', n: 'Grafite' }, { c: '#e8e8ea', n: 'Bianco' },
  { c: '#ffd75e', n: 'Giallo' }, { c: '#ffb067', n: 'Arancio' }, { c: '#ff7b7b', n: 'Rosso' }, { c: '#f6a5e0', n: 'Rosa' },
  { c: '#b9a4ff', n: 'Viola' }, { c: '#82b4ff', n: 'Blu' }, { c: '#6fdcc4', n: 'Verde acqua' }, { c: '#9ee47f', n: 'Verde' },
];
export const STROKES = [
  { c: '#e8e8ea', n: 'Bianco' }, { c: '#8e8e94', n: 'Grigio' }, { c: '#ffd75e', n: 'Giallo' }, { c: '#ffb067', n: 'Arancio' },
  { c: '#ff7b7b', n: 'Rosso' }, { c: '#f6a5e0', n: 'Rosa' }, { c: '#b9a4ff', n: 'Viola' }, { c: '#82b4ff', n: 'Blu' },
  { c: '#6fdcc4', n: 'Verde acqua' }, { c: '#9ee47f', n: 'Verde' },
];
export const FRAME_FILLS = [
  { c: '#1a1a1c', n: 'Neutro' }, { c: '#232326', n: 'Grafite' }, { c: '#2a2618', n: 'Giallo' }, { c: '#2c1f1f', n: 'Rosso' },
  { c: '#241f30', n: 'Viola' }, { c: '#1b2433', n: 'Blu' }, { c: '#192a26', n: 'Verde acqua' }, { c: '#1f2a1a', n: 'Verde' },
];
export const SIZES = [{ v: 14, n: 'S' }, { v: 20, n: 'M' }, { v: 32, n: 'L' }, { v: 56, n: 'XL' }];

export function colorKind(it) {
  if (it.type === 'frame') return 'frame';
  if (it.type === 'sticky' || it.type === 'shape') return 'fill';
  if (it.type === 'text' || it.type === 'connector' || it.type === 'path') return 'stroke';
  return null;
}
export function paletteFor(kind) {
  return kind === 'frame' ? FRAME_FILLS : kind === 'stroke' ? STROKES : kind === 'fill' ? [{ c: 'transparent', n: 'Nessuno' }, ...PALETTE] : [];
}
export function getColor(it) { return it.type === 'text' || it.type === 'connector' || it.type === 'path' ? it.color : it.fill; }
export function setColor(it, c) { if (it.type === 'text' || it.type === 'connector' || it.type === 'path') it.color = c; else it.fill = c; }

export function inkOn(fill) {
  if (!fill || fill === 'transparent') return '#e8e8ea';
  return lum(fill) > 0.55 ? '#141416' : '#ececee';
}
export function shapeStroke(it) {
  if (it.fill === 'transparent') return '#cfcfd4';
  if (lum(it.fill) < 0.3) return '#4a4a50';
  return 'none';
}

export const DEFAULTS = {
  sticky: () => ({ w: 200, h: 200, fill: '#ffd75e', text: '', fs: 20, align: 'center' }),
  shape: () => ({ w: 200, h: 120, fill: '#2b2b2f', shape: 'rect', text: '', fs: 16, align: 'center' }),
  text: () => ({ w: 40, h: 28, color: '#e8e8ea', text: '', fs: 20, align: 'left', aw: true }),
  frame: () => ({ w: 800, h: 560, fill: '#1a1a1c', name: 'Sezione' }),
  connector: () => ({ style: 'curve', color: '#a3a3a9', sw: 2, end: true, start: false, dash: false, label: '' }),
  path: () => ({ color: '#e8e8ea', sw: 3 }),
  link: () => ({ w: 320, h: 120 }),
  image: () => ({}),
};
