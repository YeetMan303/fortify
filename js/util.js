'use strict';
// ---------- Isometric math ----------
// Art is drawn in "art tiles" (HW x HH = 32 x 16 px); the world grid uses half-size cells (WHW x WHH = 16 x 8 px),
// so one art tile covers 2 x 2 cells. proj() uses whichever scale is active: the world's, or the art's while a sprite is drawn.
const TW = 64, TH = 32, HW = 32, HH = 16;
const WHW = 16, WHH = 8, WTW = 32, WTH = 16;
let PW = WHW, PH = WHH;
// Camera rotation: the world is viewed from one of four sides. View coords = world coords turned about the map centre.
let ROT = 0;
function rotXY(x, y) { const N = MAP; return ROT === 1 ? [N - y, x] : ROT === 2 ? [N - x, N - y] : ROT === 3 ? [y, N - x] : [x, y]; }
function unrotXY(vx, vy) { const N = MAP; return ROT === 1 ? [vy, N - vx] : ROT === 2 ? [N - vx, N - vy] : ROT === 3 ? [N - vy, vx] : [vx, vy]; }
function vdepth(x, y) { const N = MAP; return ROT === 1 ? N - y + x : ROT === 2 ? 2 * N - x - y : ROT === 3 ? y + N - x : x + y; }
function projV(vx, vy, z) { return [(vx - vy) * PW, (vx + vy) * PH - (z || 0)]; }
function proj(x, y, z) {
  if (ROT && PW === WHW) { const v = rotXY(x, y); x = v[0]; y = v[1]; } // sprites are drawn unrotated
  return [(x - y) * PW, (x + y) * PH - (z || 0)];
}
function screenToWorld(sx, sy) { return unrotXY((sx / WHW + sy / WHH) / 2, (sy / WHH - sx / WHW) / 2); }
// a rectangle's view-space top corner (where its sprite is anchored) and its draw depth
function footView(x, y, w, h) {
  const a = rotXY(x, y), b = rotXY(x + w, y + h);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
}
function footOrigin(x, y, w, h, z) { const v = footView(x, y, w, h); return projV(v[0], v[1], z); }
function footDepth(x, y, w, h, flat) { const v = footView(x, y, w, h); return flat ? v[0] + v[1] + 0.5 : v[0] + v[1] + w + h - 1; }
function rotMask(m) { const lo = m & 15, r = ROT & 3; return (((lo << r) | (lo >> (4 - r))) & 15) | (m & ~15); }
// which way someone faces on screen: follows their on-screen movement when the view is turned
function viewFace(e, sx) {
  if (!ROT) return e.face;
  if (e._sx !== undefined && Math.abs(sx - e._sx) > 0.02) e._vf = sx > e._sx ? 1 : -1;
  e._sx = sx; return e._vf || e.face;
}
function artScale(fn) { const a = PW, b = PH; PW = HW; PH = HH; try { return fn(); } finally { PW = a; PH = b; } }
// draw a sprite made by makeSprite (2x pixel density) at its logical size
function blit(g, s, x, y) { g.drawImage(s.c, x, y, s.dw || s.c.width, s.dh || s.c.height); }

// ---------- RNG / noise ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let RNG = mulberry32(Date.now() & 0xffffff);
function rand() { return RNG(); }
function rr(a, b) { return a + (b - a) * RNG(); }
function ri(a, b) { return Math.floor(rr(a, b + 1)); }
function pick(arr) { return arr[Math.floor(RNG() * arr.length)]; }
function hash2(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((s || 0) | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
function smoothstep(t) { return t * t * (3 - 2 * t); }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  const u = smoothstep(xf), v = smoothstep(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct) {
  let t = 0, amp = 1, f = 1, n = 0; oct = oct || 4;
  for (let i = 0; i < oct; i++) { t += vnoise(x * f, y * f, s + i * 31) * amp; n += amp; amp *= 0.5; f *= 2; }
  return t / n;
}

// ---------- math ----------
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

// ---------- color ----------
const _cc = {};
function hexToRgb(h) {
  if (_cc[h]) return _cc[h];
  if (h[0] === 'r') { const m = h.match(/[\d.]+/g).map(Number); return (_cc[h] = [m[0], m[1], m[2]]); }
  let s = h.replace('#', '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  return (_cc[h] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
}
function rgbStr(c, a) {
  return a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}
// f<1 darkens, f>1 lightens toward white
function shade(hex, f, a) {
  const c = typeof hex === 'string' ? hexToRgb(hex) : hex;
  let r, g, b;
  if (f <= 1) { r = c[0] * f; g = c[1] * f; b = c[2] * f; }
  else { const t = f - 1; r = c[0] + (255 - c[0]) * t; g = c[1] + (255 - c[1]) * t; b = c[2] + (255 - c[2]) * t; }
  return rgbStr([clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)], a);
}
function mixRgb(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }

// ---------- binary heap for A* ----------
class Heap {
  constructor() { this.a = []; this.p = []; }
  get size() { return this.a.length; }
  push(v, pr) {
    const a = this.a, p = this.p; a.push(v); p.push(pr);
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1; if (p[j] <= pr) break;
      a[i] = a[j]; p[i] = p[j]; i = j;
    }
    a[i] = v; p[i] = pr;
  }
  pop() {
    const a = this.a, p = this.p, top = a[0];
    const lv = a.pop(), lp = p.pop();
    if (a.length) {
      let i = 0; const n = a.length;
      while (true) {
        let l = 2 * i + 1, r = l + 1, m = i, mp = lp;
        if (l < n && p[l] < mp) { m = l; mp = p[l]; }
        if (r < n && p[r] < mp) { m = r; mp = p[r]; }
        if (m === i) break;
        a[i] = a[m]; p[i] = p[m]; i = m;
      }
      a[i] = lv; p[i] = lp;
    }
    return top;
  }
}
function fmt(n) { n = Math.floor(n); return n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n); }
