// GET /api/unfurl?url=…  → { url, site, title, desc, image }
import { json, fail } from '../lib/store.js';

// --- link unfurl
function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function metaTag(html, keys) {
  for (const k of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i');
    const m = html.match(re1) || html.match(re2);
    if (m && m[1].trim()) return decodeEntities(m[1].trim());
  }
  return '';
}
function isPrivateHost(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) || h === '0.0.0.0' || h === '[::1]' || h.startsWith('[fc') || h.startsWith('[fd');
}
async function unfurl(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || (isPrivateHost(u.hostname) && true)) return { url: u.href, site: u.hostname };
  const out = { url: u.href, site: u.hostname.replace(/^www\./, ''), title: '', desc: '', image: '' };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(u.href, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Plancia link preview)', 'Accept': 'text/html,*/*' } });
    clearTimeout(t);
    const ct = r.headers.get('content-type') || '';
    if (ct.startsWith('image/')) { out.image = u.href; out.title = u.pathname.split('/').pop(); return out; }
    if (!ct.includes('html')) return out;
    const reader = r.body.getReader(); let html = ''; const dec = new TextDecoder();
    while (html.length < 400000) { const { done, value } = await reader.read(); if (done) break; html += dec.decode(value, { stream: true }); if (/<\/head>/i.test(html)) break; }
    try { reader.cancel(); } catch {}
    out.title = metaTag(html, ['og:title', 'twitter:title']) || decodeEntities(((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '').trim());
    out.desc = metaTag(html, ['og:description', 'twitter:description', 'description']).slice(0, 300);
    let img = metaTag(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']);
    if (img) { try { img = new URL(img, r.url).href; } catch { img = ''; } }
    out.image = img;
    out.site = (metaTag(html, ['og:site_name']) || out.site);
  } catch {}
  return out;
}


export async function GET(request) {
  const r = await unfurl(new URL(request.url).searchParams.get('url') || '');
  return r ? json(r, 200, { 'Cache-Control': 'private, max-age=86400' }) : fail(400, 'bad url');
}
