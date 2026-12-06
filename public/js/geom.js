// Geometry shared by the live board and the canvas renderer.

export const CONNECTABLE = new Set(['sticky', 'shape', 'text', 'image', 'link']);

export function rectOf(it) { return { x: it.x, y: it.y, w: it.w, h: it.h }; }

export function unionRect(rs) {
  if (!rs.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rs) { x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h); }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export const intersects = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const contains = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

const SIDES = {
  top: (r) => ({ x: r.x + r.w / 2, y: r.y, nx: 0, ny: -1 }),
  bottom: (r) => ({ x: r.x + r.w / 2, y: r.y + r.h, nx: 0, ny: 1 }),
  left: (r) => ({ x: r.x, y: r.y + r.h / 2, nx: -1, ny: 0 }),
  right: (r) => ({ x: r.x + r.w, y: r.y + r.h / 2, nx: 1, ny: 0 }),
};
export const sidePoint = (r, side) => SIDES[side](r);
export const SIDE_NAMES = ['top', 'right', 'bottom', 'left'];

function facing(r, tx, ty, other) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const hw = r.w / 2 + (other ? other.w / 2 : 0) || 1, hh = r.h / 2 + (other ? other.h / 2 : 0) || 1;
  const dx = (tx - cx) / hw, dy = (ty - cy) / hh;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

function endRect(end, byId) {
  if (end && end.id) { const it = byId.get(end.id); if (it) return rectOf(it); }
  return null;
}

// Resolve both endpoints of a connector -> {a, b} each {x,y,nx,ny}
export function connEnds(c, byId) {
  const ra = endRect(c.from, byId), rb = endRect(c.to, byId);
  const pa = ra ? { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 } : { x: c.from.x, y: c.from.y };
  const pb = rb ? { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 } : { x: c.to.x, y: c.to.y };
  let a, b;
  if (ra) a = sidePoint(ra, c.from.side || facing(ra, pb.x, pb.y, rb));
  if (rb) b = sidePoint(rb, c.to.side || facing(rb, pa.x, pa.y, ra));
  if (!a) { const t = b || pb; const s = dirSide(t.x - pa.x, t.y - pa.y); a = { x: pa.x, y: pa.y, ...s }; }
  if (!b) { const t = a; const s = dirSide(t.x - pb.x, t.y - pb.y); b = { x: pb.x, y: pb.y, ...s }; }
  return { a, b };
}
function dirSide(dx, dy) {
  if (Math.abs(dx) >= Math.abs(dy)) return { nx: Math.sign(dx) || 1, ny: 0 };
  return { nx: 0, ny: Math.sign(dy) || 1 };
}

function roundPoly(pts, r) {
  // dedupe
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y) > 0.01);
  if (p.length < 3) return `M${p[0].x},${p[0].y}` + p.slice(1).map(q => `L${q.x},${q.y}`).join('');
  let d = `M${p[0].x},${p[0].y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const A = p[i - 1], B = p[i], C = p[i + 1];
    const l1 = Math.hypot(B.x - A.x, B.y - A.y), l2 = Math.hypot(C.x - B.x, C.y - B.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const p1 = { x: B.x - (B.x - A.x) / l1 * rr, y: B.y - (B.y - A.y) / l1 * rr };
    const p2 = { x: B.x + (C.x - B.x) / l2 * rr, y: B.y + (C.y - B.y) / l2 * rr };
    d += `L${p1.x},${p1.y}Q${B.x},${B.y} ${p2.x},${p2.y}`;
  }
  const L = p[p.length - 1];
  return d + `L${L.x},${L.y}`;
}

function elbowPoints(a, b) {
  const G = 28;
  const ah = a.nx !== 0, bh = b.nx !== 0;
  const pts = [a];
  if (ah && bh) {
    const fwd = a.nx * (b.x - a.x) > G * 0.5 && b.nx * (a.x - b.x) > G * 0.5;
    if (fwd) { const mx = (a.x + b.x) / 2; pts.push({ x: mx, y: a.y }, { x: mx, y: b.y }); }
    else if (a.nx === b.nx) { const x = a.nx > 0 ? Math.max(a.x, b.x) + G : Math.min(a.x, b.x) - G; pts.push({ x, y: a.y }, { x, y: b.y }); }
    else { const ax = a.x + a.nx * G, bx = b.x + b.nx * G, my = (a.y + b.y) / 2; pts.push({ x: ax, y: a.y }, { x: ax, y: my }, { x: bx, y: my }, { x: bx, y: b.y }); }
  } else if (!ah && !bh) {
    const fwd = a.ny * (b.y - a.y) > G * 0.5 && b.ny * (a.y - b.y) > G * 0.5;
    if (fwd) { const my = (a.y + b.y) / 2; pts.push({ x: a.x, y: my }, { x: b.x, y: my }); }
    else if (a.ny === b.ny) { const y = a.ny > 0 ? Math.max(a.y, b.y) + G : Math.min(a.y, b.y) - G; pts.push({ x: a.x, y }, { x: b.x, y }); }
    else { const ay = a.y + a.ny * G, by = b.y + b.ny * G, mx = (a.x + b.x) / 2; pts.push({ x: a.x, y: ay }, { x: mx, y: ay }, { x: mx, y: by }, { x: b.x, y: by }); }
  } else if (ah) {
    if (a.nx * (b.x - a.x) > 0 && b.ny * (a.y - b.y) > 0) pts.push({ x: b.x, y: a.y });
    else { const ax = a.x + a.nx * G, by = b.y + b.ny * G; pts.push({ x: ax, y: a.y }, { x: ax, y: by }, { x: b.x, y: by }); }
  } else {
    if (a.ny * (b.y - a.y) > 0 && b.nx * (a.x - b.x) > 0) pts.push({ x: a.x, y: b.y });
    else { const ay = a.y + a.ny * G, bx = b.x + b.nx * G; pts.push({ x: a.x, y: ay }, { x: bx, y: ay }, { x: bx, y: b.y }); }
  }
  pts.push(b);
  return pts;
}

function polyMid(pts) {
  let L = 0; const seg = [];
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(l); L += l; }
  let t = L / 2;
  for (let i = 0; i < seg.length; i++) {
    if (t <= seg[i] || i === seg.length - 1) { const k = seg[i] ? t / seg[i] : 0; return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }; }
    t -= seg[i];
  }
  return pts[0];
}

// Build geometry: { d, mid, endDir:{x,y}, startDir:{x,y}, a, b }
export function connGeom(c, byId) {
  const { a, b } = connEnds(c, byId);
  const style = c.style || 'curve';
  let d, mid, endDir, startDir;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (style === 'straight') {
    d = `M${a.x},${a.y}L${b.x},${b.y}`;
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    endDir = { x: b.x - a.x, y: b.y - a.y }; startDir = { x: a.x - b.x, y: a.y - b.y };
  } else if (style === 'elbow') {
    const pts = elbowPoints(a, b);
    d = roundPoly(pts, 10);
    mid = polyMid(pts);
    const n = pts.length;
    endDir = { x: pts[n - 1].x - pts[n - 2].x, y: pts[n - 1].y - pts[n - 2].y };
    startDir = { x: pts[0].x - pts[1].x, y: pts[0].y - pts[1].y };
  } else {
    const k = Math.max(30, Math.min(dist * 0.45, 220));
    const c1 = { x: a.x + a.nx * k, y: a.y + a.ny * k }, c2 = { x: b.x + b.nx * k, y: b.y + b.ny * k };
    d = `M${a.x},${a.y}C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`;
    const t = 0.5, u = 0.5;
    mid = { x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y };
    endDir = { x: b.x - c2.x, y: b.y - c2.y }; startDir = { x: a.x - c1.x, y: a.y - c1.y };
  }
  return { d, mid, endDir, startDir, a, b };
}

export function arrowHead(p, dir, sw) {
  const L = Math.hypot(dir.x, dir.y) || 1;
  const ux = dir.x / L, uy = dir.y / L;
  const s = 9 + sw * 2, w = s * 0.55;
  const bx = p.x - ux * s, by = p.y - uy * s;
  return `M${p.x},${p.y}L${bx - uy * w},${by + ux * w}L${bx + uy * w},${by - ux * w}Z`;
}

// Smooth path through points (quadratic midpoints)
export function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length < 3) return `M${pts[0][0]},${pts[0][1]}` + pts.slice(1).map(p => `L${p[0]},${p[1]}`).join('') + (pts.length === 1 ? `l0.01,0` : '');
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += `Q${pts[i][0]},${pts[i][1]} ${mx.toFixed(1)},${my.toFixed(1)}`;
  }
  const l = pts[pts.length - 1];
  return d + `L${l[0]},${l[1]}`;
}

export function shapePath(kind, w, h) {
  switch (kind) {
    case 'ellipse': return `M${w / 2},0A${w / 2},${h / 2} 0 1 1 ${w / 2 - 0.01},0Z`;
    case 'diamond': return `M${w / 2},0L${w},${h / 2}L${w / 2},${h}L0,${h / 2}Z`;
    case 'triangle': return `M${w / 2},0L${w},${h}L0,${h}Z`;
    default: { const r = Math.min(10, w / 4, h / 4); return `M${r},0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`; }
  }
}

export function lum(hex) {
  if (!hex || hex === 'transparent') return 0;
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
