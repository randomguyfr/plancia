// Canvas renderer for thumbnails and PNG export.
import { connGeom, arrowHead, smoothPath, shapePath, unionRect, rectOf } from './geom.js';
import { FONT, inkOn, shapeStroke } from './theme.js';

const imgCache = new Map();
function loadImg(src) {
  if (!src || !(/^https:\/\/[^/]+\.blob\.vercel-storage\.com\//.test(src))) return Promise.resolve(null);
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  imgCache.set(src, p);
  return p;
}

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    if (maxW <= 0) { out.push(para); continue; }
    const words = para.split(/(\s+)/); let line = '';
    for (const w of words) {
      const t = line + w;
      if (ctx.measureText(t).width > maxW && line.trim()) { out.push(line.trimEnd()); line = w.trimStart(); }
      else line = t;
    }
    out.push(line);
  }
  return out;
}
function drawText(ctx, it, box, color, valign = 'middle', autoFs) {
  if (!it.text) return;
  const fs = autoFs || it.fs || 16;
  ctx.font = `${it.bold ? 700 : 500} ${fs}px ${FONT}`;
  ctx.fillStyle = color;
  const pad = it.type === 'text' ? 0 : 12;
  const lines = wrap(ctx, it.text, it.type === 'text' && it.aw ? 0 : box.w - pad * 2);
  const lh = fs * 1.25;
  let y = valign === 'top' ? box.y + pad : box.y + box.h / 2 - (lines.length * lh) / 2;
  ctx.textBaseline = 'top';
  for (const l of lines) {
    const tw = ctx.measureText(l).width;
    const a = it.align || 'center';
    const x = a === 'left' ? box.x + pad : a === 'right' ? box.x + box.w - pad - tw : box.x + box.w / 2 - tw / 2;
    ctx.fillText(l, x, y + (lh - fs) / 2);
    y += lh;
  }
}

export async function renderToCanvas(items, { maxW = 640, maxH = 400, scale = 0, pad = 40, bg = '#111113', fit = true } = {}) {
  const byId = new Map(items.map(i => [i.id, i]));
  const rects = items.filter(i => i.type !== 'connector').map(rectOf);
  for (const c of items.filter(i => i.type === 'connector')) { const g = connGeom(c, byId); rects.push({ x: Math.min(g.a.x, g.b.x), y: Math.min(g.a.y, g.b.y), w: Math.abs(g.a.x - g.b.x), h: Math.abs(g.a.y - g.b.y) }); }
  const bb = unionRect(rects) || { x: 0, y: 0, w: 100, h: 100 };
  bb.x -= pad; bb.y -= pad; bb.w += pad * 2; bb.h += pad * 2;
  let s = scale ? Math.min(scale, 8000 / bb.w, 8000 / bb.h) : Math.min(maxW / bb.w, maxH / bb.h);
  const W = fit && !scale ? maxW : Math.ceil(bb.w * s), H = fit && !scale ? maxH : Math.ceil(bb.h * s);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const ox = (W - bb.w * s) / 2, oy = (H - bb.h * s) / 2;
  ctx.setTransform(s, 0, 0, s, ox - bb.x * s, oy - bb.y * s);

  const imgs = await Promise.all(items.filter(i => i.type === 'image').map(i => loadImg(i.src).then(im => [i.id, im])));
  const imgMap = new Map(imgs);

  const frames = items.filter(i => i.type === 'frame');
  const rest = items.filter(i => i.type !== 'frame' && i.type !== 'connector');
  const conns = items.filter(i => i.type === 'connector');

  for (const f of frames) {
    ctx.fillStyle = f.fill || '#1a1a1c'; ctx.strokeStyle = '#3a3a3f'; ctx.lineWidth = 1;
    rr(ctx, f.x, f.y, f.w, f.h, 12); ctx.fill(); ctx.stroke();
    ctx.font = `500 14px ${FONT}`; ctx.fillStyle = '#9a9aa0'; ctx.textBaseline = 'bottom';
    ctx.fillText(f.name || '', f.x + 2, f.y - 8);
  }
  for (const it of rest) {
    if (it.type === 'sticky') {
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
      ctx.fillStyle = it.fill; ctx.fillRect(it.x, it.y, it.w, it.h); ctx.restore();
      drawText(ctx, it, rectOf(it), inkOn(it.fill), 'middle', it._fit);
    } else if (it.type === 'shape') {
      ctx.save(); ctx.translate(it.x, it.y);
      const p = new Path2D(shapePath(it.shape, it.w, it.h));
      if (it.fill !== 'transparent') { ctx.fillStyle = it.fill; ctx.fill(p); }
      const st = shapeStroke(it); if (st !== 'none') { ctx.strokeStyle = st; ctx.lineWidth = 2; ctx.stroke(p); }
      ctx.restore();
      drawText(ctx, it, rectOf(it), inkOn(it.fill));
    } else if (it.type === 'text') {
      drawText(ctx, it, rectOf(it), it.color, 'top');
    } else if (it.type === 'image') {
      const im = imgMap.get(it.id);
      if (im) ctx.drawImage(im, it.x, it.y, it.w, it.h); else { ctx.fillStyle = '#222'; ctx.fillRect(it.x, it.y, it.w, it.h); }
    } else if (it.type === 'link') {
      ctx.fillStyle = '#1e1e21'; ctx.strokeStyle = '#333338'; ctx.lineWidth = 1; rr(ctx, it.x, it.y, it.w, it.h, 10); ctx.fill(); ctx.stroke();
      ctx.font = `500 15px ${FONT}`; ctx.fillStyle = '#e8e8ea'; ctx.textBaseline = 'top';
      const tl = wrap(ctx, it.title || it.url, it.w - 32).slice(0, 2);
      const top = it.y + it.h - 32 - tl.length * 19 - 8;
      tl.forEach((l, i) => ctx.fillText(l, it.x + 16, top + i * 19));
      ctx.font = `400 12px ${FONT}`; ctx.fillStyle = '#8b8b90'; ctx.fillText(it.site || '', it.x + 16, it.y + it.h - 28);
    } else if (it.type === 'path') {
      ctx.save(); ctx.translate(it.x, it.y); ctx.scale(it.w / (it.ow || it.w || 1), it.h / (it.oh || it.h || 1));
      ctx.strokeStyle = it.color; ctx.lineWidth = it.sw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(smoothPath(it.pts))); ctx.restore();
    }
  }
  for (const c of conns) {
    const g = connGeom(c, byId);
    ctx.strokeStyle = c.color; ctx.fillStyle = c.color; ctx.lineWidth = c.sw || 2; ctx.lineCap = 'round';
    ctx.setLineDash(c.dash ? [8, 6] : []);
    ctx.stroke(new Path2D(g.d)); ctx.setLineDash([]);
    if (c.end) ctx.fill(new Path2D(arrowHead(g.b, g.endDir, c.sw || 2)));
    if (c.start) ctx.fill(new Path2D(arrowHead(g.a, g.startDir, c.sw || 2)));
    if (c.label) {
      ctx.font = `500 14px ${FONT}`; const tw = ctx.measureText(c.label).width;
      ctx.fillStyle = '#111113'; rr(ctx, g.mid.x - tw / 2 - 8, g.mid.y - 13, tw + 16, 26, 6); ctx.fill();
      ctx.fillStyle = '#e8e8ea'; ctx.textBaseline = 'middle'; ctx.fillText(c.label, g.mid.x - tw / 2, g.mid.y);
    }
  }
  return cv;
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
