'use strict';
// Procedural, original isometric art. Every sprite is drawn with canvas primitives and cached.
let AR = mulberry32(1);          // art RNG (reseeded per sprite so sprites are deterministic)
let SPR = null;                  // sprite currently being drawn (collects lights/smoke anchors)

// Sun-baked, desaturated material palette (sandstone, lime/adobe plaster, weathered timber)
const MAT = {
  stone:    { base: '#c8aa76', tex: 'ashlar', pal: ['#dcc290', '#ccae7a', '#bd9d68', '#d4b682', '#aa8c5c', '#c3a26e'] },
  grey:     { base: '#c4a673', tex: 'ashlar', pal: ['#d8bd8a', '#c9aa76', '#ba9a66', '#d0b27e', '#a88a5a', '#c09f6c'] },
  dark:     { base: '#7a6a52', tex: 'ashlar', pal: ['#80705a', '#74644e', '#6a5b46', '#857560'] },
  sand:     { base: '#d4bb8a', tex: 'ashlar', pal: ['#e0c898', '#d2b684', '#c4a674', '#dabf8e'] },
  brick:    { base: '#a0664a', tex: 'ashlar', pal: ['#a86c4e', '#9a6046', '#8e583f'] },
  plaster:  { base: '#d6c49c', tex: 'plaster' },
  adobe:    { base: '#d3bf95', tex: 'plaster' },
  timber:   { base: '#d9cdb0', tex: 'timber' },
  wood:     { base: '#7a5c3c', tex: 'planks' },
  darkwood: { base: '#584330', tex: 'planks' },
  plain:    { base: '#888', tex: null },
};
const ROOF = {
  thatch:  { base: '#a8925a', tex: 'thatch' },
  shingle: { base: '#8e5a40', tex: 'tiles' },
  slate:   { base: '#62605a', tex: 'tiles' },
  plank:   { base: '#6e5438', tex: 'boards' },
  green:   { base: '#5d6b3a', tex: 'tiles' },
};
// strong single sun from the upper left
const LIT = { top: 1.1, left: 1.05, right: 0.56 };

// ---------- procedural texture library ----------
const TEXK = 36;               // texture pixels per tile along a face
const TEXC = {};               // cached texture canvases
// textures are painted at twice their nominal size and sampled at half scale, so they stay sharp in the 2x sprites
const TEX_HI = 2;
function _tc(w, h) { const c = makeCanvas(w * TEX_HI, h * TEX_HI); c.hi = TEX_HI; const g = c.getContext('2d'); g.scale(TEX_HI, TEX_HI); return [c, g]; }
function texPat(g, tex, dx, dy) { const p = g.createPattern(tex, 'repeat'); const k = 1 / (tex.hi || 1); p.setTransform(new DOMMatrix().translate(dx || 0, dy || 0).scale(k, k)); return p; }
function hexRgb(h) { return hexToRgb(h); }
function grain(g, w, h, amt, R, warm) {
  w = g.canvas.width; h = g.canvas.height;
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (R() - 0.5) * amt;
    d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n * 0.95, 0, 255); d[i + 2] = clamp(d[i + 2] + n * (warm ? 0.8 : 0.9), 0, 255);
  }
  g.putImageData(id, 0, 0);
}
// periodic value noise (tileable), returns function(x,y)->0..1
function texNoise(w, h, cell, R) {
  const gx = Math.max(1, Math.round(w / cell)), gy = Math.max(1, Math.round(h / cell));
  const v = []; for (let i = 0; i < gx * gy; i++) v.push(R());
  const at = (i, j) => v[((j % gy + gy) % gy) * gx + ((i % gx + gx) % gx)];
  return (x, y) => {
    const fx = x / w * gx, fy = y / h * gy, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx, b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return a + (b - a) * sy;
  };
}
// mottling + stains baked straight into pixels
function mottle(g, w, h, R, strength, cell) {
  const hi = g.canvas.width / w; w = g.canvas.width; h = g.canvas.height; cell = (cell || 24) * hi;
  const n1 = texNoise(w, h, cell || 24, R), n2 = texNoise(w, h, (cell || 24) / 3, R);
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, m = ((n1(x, y) - 0.5) * 0.7 + (n2(x, y) - 0.5) * 0.3) * strength;
    d[i] = clamp(d[i] * (1 + m), 0, 255); d[i + 1] = clamp(d[i + 1] * (1 + m), 0, 255); d[i + 2] = clamp(d[i + 2] * (1 + m * 1.1), 0, 255);
  }
  g.putImageData(id, 0, 0);
}
// Cut-stone masonry: uneven courses, per-block tone, bevels, chips, mortar, grime
function makeAshlar(pal, bw0, bw1, ch0, ch1, seed, W, H) {
  W = W || 144; H = H || 120;
  const R = mulberry32(seed), [c, g] = _tc(W, H);
  const mortar = shade(pal[pal.length - 1], 0.72);
  g.fillStyle = mortar; g.fillRect(0, 0, W, H);
  const rows = []; let y = 0;
  while (y < H) { let rh = ch0 + Math.floor(R() * (ch1 - ch0 + 1)); if (H - (y + rh) < ch0) rh = H - y; rows.push([y, rh]); y += rh; }
  for (const [y0, rh] of rows) {
    let x = -Math.floor(R() * bw1);
    while (x < W) {
      const bw = bw0 + Math.floor(R() * (bw1 - bw0 + 1));
      const col = shade(pal[Math.floor(R() * pal.length)], 0.86 + R() * 0.26);
      for (const ox of [0, W, -W]) {
        const bx = x + ox; if (bx + bw < 0 || bx > W) continue;
        g.fillStyle = col; g.fillRect(bx + 1, y0 + 1, bw - 1, rh - 1);
        g.fillStyle = 'rgba(255,244,214,0.28)'; g.fillRect(bx + 1, y0 + 1, bw - 1, 1); g.fillRect(bx + 1, y0 + 1, 1, rh - 1);
        g.fillStyle = 'rgba(70,52,30,0.30)'; g.fillRect(bx + 1, y0 + rh - 1, bw - 1, 1); g.fillRect(bx + bw - 1, y0 + 1, 1, rh - 1);
        if (R() < 0.35) { g.fillStyle = mortar; g.fillRect(bx + (R() < 0.5 ? 1 : bw - 2), y0 + (R() < 0.5 ? 1 : rh - 2), 1 + Math.floor(R() * 2), 1 + Math.floor(R() * 2)); }
        if (R() < 0.12) { g.fillStyle = 'rgba(60,45,28,0.25)'; g.fillRect(bx + 2 + R() * (bw - 4), y0 + 1, 1, rh - 2); }
      }
      x += bw;
    }
  }
  mottle(g, W, H, R, 0.22, 40);
  grain(g, W, H, 22, R, true);
  return c;
}
function makePlaster(base, seed) {
  const W = 128, H = 128, R = mulberry32(seed), [c, g] = _tc(W, H);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  mottle(g, W, H, R, 0.28, 48);
  // patches where the render has fallen off, showing rough stone
  for (let i = 0; i < 5; i++) {
    const x = R() * W, y = R() * H, w = 6 + R() * 14, h = 4 + R() * 8;
    g.fillStyle = 'rgba(120,96,64,0.35)'; g.beginPath(); g.ellipse(x, y, w, h, 0, 0, 7); g.fill();
    for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(${150 + R() * 40 | 0},${125 + R() * 30 | 0},${90 + R() * 25 | 0},0.6)`; g.fillRect(x - w / 2 + R() * w, y - h / 2 + R() * h, 3 + R() * 4, 2 + R() * 2); }
  }
  // hairline cracks and water stains
  g.strokeStyle = 'rgba(90,70,45,0.35)'; g.lineWidth = 0.6;
  for (let i = 0; i < 6; i++) { let x = R() * W, y = R() * H; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 8; y += 2 + R() * 5; g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(90,72,48,0.10)'; g.fillRect(R() * W, R() * H, 1 + R() * 2, 8 + R() * 22); }
  grain(g, W, H, 26, R, true);
  return c;
}
function makePlanks(base, seed) {
  const W = 96, H = 96, R = mulberry32(seed), [c, g] = _tc(W, H);
  let x = 0;
  while (x < W) {
    const pw = 5 + Math.floor(R() * 3), col = shade(base, 0.85 + R() * 0.25);
    g.fillStyle = col; g.fillRect(x, 0, pw, H);
    for (let k = 0; k < 7; k++) { g.fillStyle = `rgba(40,25,12,${0.08 + R() * 0.12})`; g.fillRect(x + R() * pw, 0, 0.7, H); }
    if (R() < 0.5) { g.fillStyle = 'rgba(30,18,8,0.5)'; g.beginPath(); g.ellipse(x + pw / 2, R() * H, 1.2, 2, 0, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(25,15,6,0.55)'; g.fillRect(x + pw - 1, 0, 1, H);
    g.fillStyle = 'rgba(255,230,190,0.10)'; g.fillRect(x, 0, 1, H);
    x += pw;
  }
  mottle(g, W, H, R, 0.2, 32); grain(g, W, H, 18, R, true);
  return c;
}
function makeThatch(base, seed) {
  const W = 96, H = 96, R = mulberry32(seed), [c, g] = _tc(W, H);
  g.fillStyle = shade(base, 0.62); g.fillRect(0, 0, W, H);
  const tones = [shade(base, 0.8), base, shade(base, 1.12), shade(base, 0.92), '#8c7744'];
  for (let i = 0; i < 2600; i++) {
    const x = R() * W, y = R() * H, l = 5 + R() * 9;
    g.strokeStyle = tones[Math.floor(R() * tones.length)]; g.globalAlpha = 0.55 + R() * 0.45; g.lineWidth = 0.8;
    for (const ox of [0, -W]) for (const oy of [0, -H]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + (R() - 0.5) * 1.5, y + oy + l); g.stroke(); }
  }
  g.globalAlpha = 1;
  for (let y = 0; y < H; y += 12) { g.fillStyle = 'rgba(40,28,10,0.22)'; g.fillRect(0, y, W, 1.5); }
  mottle(g, W, H, R, 0.25, 32); grain(g, W, H, 16, R, true);
  return c;
}
function makeTiles(base, seed) {
  const W = 96, H = 96, R = mulberry32(seed), [c, g] = _tc(W, H);
  g.fillStyle = shade(base, 0.55); g.fillRect(0, 0, W, H);
  for (let y = 0, row = 0; y < H; y += 6, row++) {
    for (let x = (row % 2) * 4; x < W + 8; x += 8) {
      const col = shade(base, 0.82 + R() * 0.3);
      for (const ox of [0, -W]) {
        const gr = g.createLinearGradient(x + ox, 0, x + ox + 8, 0);
        gr.addColorStop(0, shade(col, 0.75)); gr.addColorStop(0.4, shade(col, 1.12)); gr.addColorStop(1, shade(col, 0.7));
        g.fillStyle = gr; g.beginPath(); g.moveTo(x + ox, y); g.lineTo(x + ox + 8, y); g.lineTo(x + ox + 8, y + 5); g.quadraticCurveTo(x + ox + 4, y + 7.5, x + ox, y + 5); g.fill();
      }
    }
  }
  mottle(g, W, H, R, 0.3, 32); grain(g, W, H, 16, R, true);
  return c;
}
function makeBoards(base, seed) { const c = makePlanks(base, seed); return c; }
function makeFlags(pal, seed) { return makeAshlar(pal, 12, 22, 9, 14, seed, 132, 132); }
function texCanvas(kind, mat) {
  const key = kind + ':' + (mat || '');
  if (TEXC[key]) return TEXC[key];
  const M = MAT[mat] || ROOF[mat] || { base: mat };
  let c;
  if (kind === 'ashlar') c = makeAshlar(M.pal || [M.base, shade(M.base, 0.92), shade(M.base, 1.06)], 9, 17, 5, 7, 11 + key.length * 7);
  else if (kind === 'flags') c = makeFlags(M.pal || [M.base, shade(M.base, 0.93), shade(M.base, 1.05)], 23 + key.length);
  else if (kind === 'plaster') c = makePlaster(M.base, 31 + key.length);
  else if (kind === 'planks') c = makePlanks(M.base, 41 + key.length);
  else if (kind === 'thatch') c = makeThatch(M.base, 51 + key.length);
  else if (kind === 'tiles') c = makeTiles(M.base, 61 + key.length);
  else if (kind === 'boards') c = makeBoards(M.base, 71 + key.length);
  return (TEXC[key] = c);
}
// fill the current path/rect with a texture pattern offset randomly (so faces don't all line up)
function patFill(g, tex, x, y, w, h) {
  const k = tex.hi || 1;
  g.fillStyle = texPat(g, tex, Math.floor(AR() * tex.width / k), Math.floor(AR() * tex.height / k)); g.fillRect(x, y, w, h);
}
// light a region already drawn: f<1 darkens (cool shadow), f>1 warms
function lightRect(g, x, y, w, h, f) {
  if (f < 0.999) { g.fillStyle = `rgba(34,30,46,${clamp((1 - f) * 1.3, 0, 0.85)})`; g.fillRect(x, y, w, h); }
  else if (f > 1.001) { g.fillStyle = `rgba(255,232,190,${clamp((f - 1) * 1.6, 0, 0.4)})`; g.fillRect(x, y, w, h); }
}

// ---------- primitives ----------
// Shapes are defined by light and shade, never by outlines: strokes passed to poly are ignored.
function poly(g, pts, fill, stroke, lw) {
  g.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const s = proj(pts[i][0], pts[i][1], pts[i][2] || 0);
    if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]);
  }
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
}
function line3(g, a, b, color, lw) {
  const s = proj(a[0], a[1], a[2] || 0), e = proj(b[0], b[1], b[2] || 0);
  g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(e[0], e[1]);
  g.strokeStyle = color; g.lineWidth = lw || 1; g.stroke();
}
function faceQuad(g, F, u0, v0, u1, v1, fill, stroke, lw) {
  poly(g, [F(u0, v0), F(u1, v0), F(u1, v1), F(u0, v1)], fill, stroke, lw);
}
// Left visible face is the plane y = y+d (spans x), right visible face is x = x+w (spans y)
function faceL(x, y, z, w, d) { return (u, v) => [x + u, y + d, z + v]; }
function faceR(x, y, z, w, d) { return (u, v) => [x + w, y + u, z + v]; }
// Work in a face's own 2D space: s across the face in texture px (TEXK per tile), t down from the top in px.
function withFace(g, F, H, fn) {
  const o = proj(...F(0, H)), u = proj(...F(1, H));
  g.save(); g.transform((u[0] - o[0]) / TEXK, (u[1] - o[1]) / TEXK, 0, 1, o[0], o[1]);
  fn(); g.restore();
}
function texTimber(g, F, W, H, f) {
  const beam = shade('#4d3a26', f);
  faceQuad(g, F, 0, 0, W, 2.2, beam);
  faceQuad(g, F, 0, H - 2.2, W, H, beam);
  if (H > 22) faceQuad(g, F, 0, H / 2 - 1, W, H / 2 + 1, beam);
  const n = Math.max(2, Math.round(W / 0.3));
  for (let i = 0; i <= n; i++) {
    const u = (W * i) / n;
    faceQuad(g, F, Math.max(0, u - 0.025), 0, Math.min(W, u + 0.025), H, beam);
  }
}
function texStone() {} function texPlanks() {}
function face(g, F, W, H, mat, f) {
  const m = MAT[mat] || MAT.plain;
  const kind = m.tex === 'ashlar' ? 'ashlar' : m.tex === 'planks' ? 'planks' : (m.tex === 'plaster' || m.tex === 'timber') ? 'plaster' : null;
  const sw = W * TEXK, ground0 = F(0, 0)[2] <= 0.5;
  withFace(g, F, H, () => {
    if (kind) patFill(g, texCanvas(kind, mat), 0, 0, sw, H);
    else { g.fillStyle = m.base; g.fillRect(0, 0, sw, H); }
    // weathering: rain streaks from the top, grime and contact shadow at the foot
    for (let i = 0; i < Math.max(1, W * 3); i++) { g.fillStyle = `rgba(70,52,32,${0.05 + AR() * 0.08})`; g.fillRect(AR() * sw, 0, 1 + AR() * 2, H * (0.2 + AR() * 0.6)); }
    const gr = g.createLinearGradient(0, H, 0, H - Math.min(14, H * 0.6));
    gr.addColorStop(0, ground0 ? 'rgba(54,38,20,0.7)' : 'rgba(54,38,20,0.3)'); gr.addColorStop(1, 'rgba(60,44,26,0)');
    g.fillStyle = gr; g.fillRect(0, 0, sw, H);
    lightRect(g, 0, 0, sw, H, f);
    g.fillStyle = 'rgba(255,240,205,0.35)'; g.fillRect(0, 0, sw, 1);   // sunlit top edge
  });
  if (m.tex === 'timber') texTimber(g, F, W, H, f);
}
function box(g, x, y, z, w, d, h, mat, topColor) {
  const m = MAT[mat] || MAT.plain;
  face(g, faceL(x, y, z, w, d), w, h, mat, LIT.left);
  face(g, faceR(x, y, z, w, d), d, h, mat, LIT.right);
  topFace(g, x, y, z + h, w, d, topColor || mat);
}
function topFace(g, x, y, z, w, d, matOrColor) {
  const o = proj(x, y, z);
  g.save(); g.transform(HW / TEXK, HH / TEXK, -HW / TEXK, HH / TEXK, o[0], o[1]);
  const m = MAT[matOrColor];
  if (m && m.tex === 'ashlar') patFill(g, texCanvas('flags', matOrColor), 0, 0, w * TEXK, d * TEXK);
  else if (m && m.tex) patFill(g, texCanvas(m.tex === 'planks' ? 'planks' : 'plaster', matOrColor), 0, 0, w * TEXK, d * TEXK);
  else { g.fillStyle = m ? m.base : matOrColor; g.fillRect(0, 0, w * TEXK, d * TEXK); patFill(g, texCanvas('plaster', 'plaster'), 0, 0, 0, 0); }
  lightRect(g, 0, 0, w * TEXK, d * TEXK, LIT.top);
  g.restore();
}
function plainBox(g, x, y, z, w, d, h, col) {
  poly(g, [[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], shade(col, LIT.left * 0.97));
  poly(g, [[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(col, LIT.right));
  poly(g, [[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], shade(col, LIT.top));
}
// heavy square merlons with a pale cap stone
function merlon(g, x, y, z, m, h, col) {
  box(g, x, y, z, m, m, h, 'grey');
  plainBox(g, x - 0.015, y - 0.015, z + h, m + 0.03, m + 0.03, 1.8, shade(col, 1.04));
}
function merlonRow(g, x0, y0, x1, y1, z, h, col, along) {
  const m = 0.17, sp = 0.31;
  if (along === 'x') { for (let x = Math.ceil((x0 - 0.06) / sp) * sp + 0.06; x + m <= x1 + 0.001; x += sp) merlon(g, x, y0, z, m, h, col); }
  else { for (let y = Math.ceil((y0 - 0.06) / sp) * sp + 0.06; y + m <= y1 + 0.001; y += sp) merlon(g, x0, y, z, m, h, col); }
}
function crenels(g, x, y, w, d, z, col, skip) {
  skip = skip || 0; const m = 0.17, h = 8;
  if (!(skip & 1)) merlonRow(g, x, y, x + w, y, z, h, col, 'x');
  if (!(skip & 8)) merlonRow(g, x, y, x, y + d, z, h, col, 'y');
  if (!(skip & 2)) merlonRow(g, x + w - m, y, x + w - m, y + d, z, h, col, 'y');
  if (!(skip & 4)) merlonRow(g, x, y + d - m, x + w, y + d - m, z, h, col, 'x');
}
// texture any planar quad given its 3D param S(s,t) (s,t in 0..1)
function quadTex(g, S, tex, f, lenS, lenT) {
  const a = proj(...S(0, 0)), b = proj(...S(1, 0)), c = proj(...S(0, 1)), dd = proj(...S(1, 1));
  const tw = Math.max(8, lenS), th = Math.max(8, lenT);
  g.save();
  g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(dd[0], dd[1]); g.lineTo(c[0], c[1]); g.closePath(); g.clip();
  g.transform((b[0] - a[0]) / tw, (b[1] - a[1]) / tw, (c[0] - a[0]) / th, (c[1] - a[1]) / th, a[0], a[1]);
  patFill(g, tex, -1, -1, tw + 2, th + 2);
  lightRect(g, -1, -1, tw + 2, th + 2, f);
  g.restore();
}
function len3(p, q) { return Math.hypot((p[0] - q[0]) * TEXK, (p[1] - q[1]) * TEXK, (p[2] - q[2])); }
function roofTex(g, S, kind, base, f) {
  const tex = texCanvas(kind === 'thatch' ? 'thatch' : kind === 'boards' ? 'boards' : 'tiles', Object.keys(ROOF).find(k => ROOF[k].base === base) || base);
  // texture's vertical runs down the slope: t=1 (ridge) at the top of the texture
  const S2 = (s, t) => S(s, 1 - t);
  quadTex(g, S2, tex, f, len3(S(0, 0), S(1, 0)), len3(S(0, 0), S(0, 1)));
}
// gable roof; axis 'x' => ridge runs along x
function gable(g, x, y, z, w, d, rh, axis, roof, o, wallMat, mid) {
  const R = ROOF[roof]; o = o === undefined ? 0.08 : o;
  const wm = wallMat || 'plaster';
  if (axis === 'x') {
    const ym = y + d / 2;
    poly(g, [[x - o, y - o, z], [x + w + o, y - o, z], [x + w + o, ym, z + rh], [x - o, ym, z + rh]], shade(R.base, 0.6));
    if (mid) mid();
    const T = (s, t) => [x + w, y + d * s, z + rh * t * (1 - Math.abs(s - 0.5) * 2)];
    poly(g, [[x + w, y, z], [x + w, y + d, z], [x + w, ym, z + rh]], shade(MAT[wm].base, LIT.right));
    const S = (s, t) => [x - o + (w + 2 * o) * s, (y + d + o) + (ym - (y + d + o)) * t, z + rh * t];
    roofTex(g, S, R.tex, R.base, 0.98);
    line3(g, S(0, 0), S(1, 0), 'rgba(25,15,8,0.45)', 1.4);
    line3(g, S(1, 0), S(1, 1), shade(R.base, 0.5), 2);
    line3(g, S(0, 1), S(1, 1), shade(R.base, 1.1), 1.6);
  } else {
    const xm = x + w / 2;
    poly(g, [[x - o, y - o, z], [x - o, y + d + o, z], [xm, y + d + o, z + rh], [xm, y - o, z + rh]], shade(R.base, 0.75));
    if (mid) mid();
    const S = (s, t) => [(x + w + o) + (xm - (x + w + o)) * t, y - o + (d + 2 * o) * s, z + rh * t];
    roofTex(g, S, R.tex, R.base, 0.66);
    line3(g, S(0, 0), S(1, 0), 'rgba(25,15,8,0.45)', 1.4);
    poly(g, [[x, y + d, z], [x + w, y + d, z], [xm, y + d, z + rh]], shade(MAT[wm].base, LIT.left));
    if (MAT[wm].tex === 'timber') {
      line3(g, [x + 0.05, y + d, z + 1], [x + w - 0.05, y + d, z + 1], '#4d3a26', 2);
      line3(g, [xm, y + d, z], [xm, y + d, z + rh - 2], '#4d3a26', 2);
    }
    line3(g, [x - o * 0.5, y + d + o, z], [xm, y + d + o, z + rh], shade(R.base, 0.5), 2.2);
    line3(g, [xm, y + d + o, z + rh], [x + w + o, y + d + o, z], shade(R.base, 0.5), 2.2);
    line3(g, S(0, 1), S(1, 1), shade(R.base, 1.08), 1.6);
  }
}
function pyramid(g, x, y, z, w, d, rh, roof, o) {
  const R = ROOF[roof]; o = o || 0;
  const A = [x + w / 2, y + d / 2, z + rh];
  const p00 = [x - o, y - o, z], p10 = [x + w + o, y - o, z], p11 = [x + w + o, y + d + o, z], p01 = [x - o, y + d + o, z];
  poly(g, [p00, p10, A], shade(R.base, 0.6));
  poly(g, [p00, p01, A], shade(R.base, 0.8));
  const tri = (p, q, f) => roofTex(g, (s, t) => { const e = [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[2]]; return [e[0] + (A[0] - e[0]) * t, e[1] + (A[1] - e[1]) * t, e[2] + (A[2] - e[2]) * t]; }, R.tex, R.base, f);
  g.save(); poly(g, [p01, p11, A], null); g.clip(); tri(p01, p11, 1.0); g.restore();
  g.save(); poly(g, [p10, p11, A], null); g.clip(); tri(p10, p11, 0.62); g.restore();
  line3(g, p11, A, shade(R.base, 1.15), 1.2);
}
function cylinder(g, cx, cy, z, r, h, mat, tex) {
  const m = MAT[mat] || { base: mat };
  const c = proj(cx, cy, z), rx = r * HW * 1.4142, ry = r * HH * 1.4142, top = c[1] - h;
  const textured = tex !== false && (m.tex === 'ashlar' || m.tex === 'planks' || tex === 'stone' || tex === 'planks');
  const tx = textured ? texCanvas(tex === 'planks' || m.tex === 'planks' ? 'planks' : 'ashlar', MAT[mat] ? mat : 'stone') : null;
  const N = Math.max(10, Math.round(rx / 1.6));
  const off = AR() * 100;
  for (let i = 0; i < N; i++) {
    const a0 = Math.PI - (i / N) * Math.PI, a1 = Math.PI - ((i + 1) / N) * Math.PI;
    const x0 = c[0] + Math.cos(a0) * rx, x1 = c[0] + Math.cos(a1) * rx;
    const y0 = Math.sin(a0) * ry, y1 = Math.sin(a1) * ry;
    const am = (a0 + a1) / 2, lit = 0.58 + 0.5 * Math.pow(Math.max(0, (-Math.cos(am) * 0.8 + Math.sin(am) * 0.6 + 0.3) / 1.3), 0.8);
    g.save();
    g.beginPath(); g.moveTo(x0, top + y0); g.lineTo(x1 + 0.6, top + y1); g.lineTo(x1 + 0.6, c[1] + y1); g.lineTo(x0, c[1] + y0); g.closePath(); g.clip();
    const du = r * TEXK * Math.PI / N, u0 = off + i * du;
    g.transform((x1 - x0) / du, (y1 - y0) / du, 0, 1, x0 - (x1 - x0) / du * u0, top + y0 - (y1 - y0) / du * u0);
    if (tx) { g.fillStyle = texPat(g, tx); } else g.fillStyle = m.base;
    g.fillRect(u0 - 1, -2, du + 2, h + 4);
    const gr = g.createLinearGradient(0, h, 0, h - 14); gr.addColorStop(0, 'rgba(60,44,26,0.5)'); gr.addColorStop(1, 'rgba(60,44,26,0)');
    g.fillStyle = gr; g.fillRect(u0 - 1, -2, du + 2, h + 4);
    lightRect(g, u0 - 1, -2, du + 2, h + 4, lit);
    g.restore();
  }
  g.beginPath(); g.ellipse(c[0], top, rx, ry, 0, 0, Math.PI * 2);
  if (tx) { g.save(); g.clip(); g.translate(c[0], top); g.transform(1, 0.5, -1, 0.5, 0, 0); patFill(g, texCanvas('flags', MAT[mat] ? mat : 'stone'), -rx, -rx, rx * 2, rx * 2); g.restore(); g.fillStyle = 'rgba(255,232,190,0.10)'; g.fill(); }
  else { g.fillStyle = shade(m.base, 1.08); g.fill(); }
  return { cx: c[0], top, rx, ry };
}
function cone(g, cx, cy, z, r, rh, roof) {
  const R = ROOF[roof] || { base: roof, tex: 'tiles' };
  const c = proj(cx, cy, z), rx = r * HW * 1.4142, ry = r * HH * 1.4142;
  g.save();
  g.beginPath(); g.moveTo(c[0] - rx, c[1]); g.lineTo(c[0], c[1] - rh); g.lineTo(c[0] + rx, c[1]); g.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI, false); g.closePath(); g.clip();
  g.fillStyle = texPat(g, texCanvas(R.tex === 'thatch' ? 'thatch' : 'tiles', roof)); g.fillRect(c[0] - rx - 2, c[1] - rh - 2, rx * 2 + 4, rh + ry + 4);
  const gr = g.createLinearGradient(c[0] - rx, 0, c[0] + rx, 0);
  gr.addColorStop(0, 'rgba(28,30,48,0.15)'); gr.addColorStop(0.3, 'rgba(255,232,190,0.12)'); gr.addColorStop(1, 'rgba(28,30,48,0.55)');
  g.fillStyle = gr; g.fillRect(c[0] - rx - 2, c[1] - rh - 2, rx * 2 + 4, rh + ry + 4);
  g.restore();
}
function cylMerlons(g, cyl, col) {
  const pts = [];
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) pts.push(a);
  pts.sort((a, b) => Math.sin(a) - Math.sin(b));
  for (const a of pts) {
    const px = cyl.cx + Math.cos(a) * cyl.rx * 0.9, py = cyl.top + Math.sin(a) * cyl.ry * 0.9;
    const f = 0.62 + 0.45 * Math.max(0, -Math.cos(a) * 0.7 + Math.sin(a) * 0.4);
    g.fillStyle = shade(col, f); g.fillRect(px - 3.5, py - 8, 7, 8);
    g.fillStyle = shade(col, f * 1.15); g.fillRect(px - 3.8, py - 9.5, 7.6, 1.8);
  }
}
function windowOn(g, F, u, v, w, h, lit, arch) {
  const pts = [F(u, v), F(u + w, v), F(u + w, v + h)];
  if (arch) { for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; pts.push(F(u + w / 2 + Math.cos(a) * w / 2, v + h + Math.sin(a) * 4)); } }
  pts.push(F(u, v + h));
  // deep reveal: dark recess with a lit sill
  poly(g, pts, lit ? '#3b2a1a' : '#241b13');
  line3(g, F(u - 0.01, v - 0.5), F(u + w + 0.01, v - 0.5), 'rgba(235,215,170,0.55)', 1);
  if (lit && SPR) { const c = F(u + w / 2, v + h / 2); SPR.lights.push(proj(c[0], c[1], c[2])); }
}
function doorOn(g, F, u, w, h, col) {
  const pts = [F(u, 0), F(u + w, 0), F(u + w, h)];
  for (let i = 1; i < 8; i++) { const a = (i / 8) * Math.PI; pts.push(F(u + w / 2 + Math.cos(a) * w / 2, h + Math.sin(a) * 6)); }
  pts.push(F(u, h));
  poly(g, pts, '#2a2016');
  // weathered planks set back in the opening
  const inner = pts.map(p => [p[0], p[1], p[2]]);
  g.save(); poly(g, inner, null); g.clip();
  for (let k = 0; k < 5; k++) { const uu = u + w * (k + 0.5) / 5; line3(g, F(uu, 0), F(uu, h + 6), shade(col || '#5a4128', 0.85 + AR() * 0.25), (w * TEXK / 5) * 0.8); }
  line3(g, F(u, h * 0.3), F(u + w, h * 0.3), 'rgba(30,25,20,0.6)', 1); line3(g, F(u, h * 0.75), F(u + w, h * 0.75), 'rgba(30,25,20,0.6)', 1);
  g.restore();
}
// soft-edged packed-earth yard under a building; blends into the terrain instead of a hard diamond
function ground(g, x, y, w, d, col, speck) {
  if (SPR && SPR.cast) return;
  const base = mixHex(col, '#b09468', 0.6);
  g.save(); g.filter = 'blur(2.5px)';
  poly(g, [[x + 0.08, y + 0.08, 0], [x + w - 0.08, y + 0.08, 0], [x + w - 0.08, y + d - 0.08, 0], [x + 0.08, y + d - 0.08, 0]], base);
  g.restore();
  g.save(); poly(g, [[x + 0.15, y + 0.15, 0], [x + w - 0.15, y + 0.15, 0], [x + w - 0.15, y + d - 0.15, 0], [x + 0.15, y + d - 0.15, 0]], null); g.clip();
  g.globalAlpha = 0.35; const o = proj(x, y, 0); g.translate(o[0], o[1]); g.transform(HW / TEXK, HH / TEXK, -HW / TEXK, HH / TEXK, 0, 0); patFill(g, texCanvas('plaster', 'adobe'), 0, 0, w * TEXK, d * TEXK);
  g.restore();
  const n = Math.floor(w * d * (speck || 14) * 1.5);
  for (let i = 0; i < n; i++) {
    const p = proj(x + 0.1 + AR() * (w - 0.2), y + 0.1 + AR() * (d - 0.2), 0);
    g.fillStyle = AR() < 0.5 ? 'rgba(120,98,66,0.6)' : 'rgba(225,205,165,0.5)'; g.fillRect(p[0], p[1], 1 + AR(), 1);
  }
}
function mixHex(a, b, t) { const A = hexRgb(a), B = hexRgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
// final per-sprite grade: desaturate, warm and add film grain so every hand-picked colour sits in the same dusty light
function gradeSprite(c) {
  const g = c.getContext('2d'), id = g.getImageData(0, 0, c.width, c.height), d = id.data, R = mulberry32(c.width * 7 + c.height);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], gg = d[i + 1], b = d[i + 2], l = r * 0.3 + gg * 0.59 + b * 0.11, n = (R() - 0.5) * 10;
    d[i] = clamp((r + (l - r) * 0.06) * 1.04 + n, 0, 255);
    d[i + 1] = clamp((gg + (l - gg) * 0.06) * 1.0 + n, 0, 255);
    d[i + 2] = clamp((b + (l - b) * 0.06) * 0.88 + n, 0, 255);
  }
  g.putImageData(id, 0, 0);
}
function smokeAt(x, y, z) { if (SPR) SPR.smoke.push(proj(x, y, z)); }
function chimney(g, x, y, z, h) { box(g, x, y, z, 0.16, 0.16, h, 'grey'); smokeAt(x + 0.08, y + 0.08, z + h + 2); }
function hLog(g, x, y0, y1, z, r, col) { // log lying along y, end visible at y1
  const a = proj(x, y0, z + r), b = proj(x, y1, z + r), c = proj(x, y1, z - r), d = proj(x, y0, z - r);
  g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath();
  g.fillStyle = shade(col || '#7a5430', 0.85 + AR() * 0.25); g.fill();
  const e = proj(x, y1, z);
  g.beginPath(); g.ellipse(e[0], e[1], r * 0.55, r, -0.5, 0, Math.PI * 2); g.fillStyle = '#d6ae72'; g.fill();
  g.strokeStyle = '#7a5430'; g.lineWidth = 0.7; g.stroke();
}
function xLog(g, x0, x1, y, z, r, col) { // log along x, end visible at x1
  const a = proj(x0, y, z + r), b = proj(x1, y, z + r), c = proj(x1, y, z - r), d = proj(x0, y, z - r);
  g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath();
  g.fillStyle = shade(col || '#7a5430', 0.85 + AR() * 0.25); g.fill();
  const e = proj(x1, y, z);
  g.beginPath(); g.ellipse(e[0], e[1], r * 0.55, r, 0.5, 0, Math.PI * 2); g.fillStyle = '#d6ae72'; g.fill();
  g.strokeStyle = '#7a5430'; g.lineWidth = 0.7; g.stroke();
}
function sack(g, x, y, col) {
  const p = proj(x, y, 0);
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(p[0] + 1, p[1], 5, 2.5, 0, 0, 7); g.fill();
  g.fillStyle = col || '#d8c9a0'; g.beginPath(); g.ellipse(p[0], p[1] - 4, 4.2, 5, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(60,40,20,0.5)'; g.lineWidth = 0.7; g.stroke();
  g.fillStyle = shade(col || '#d8c9a0', 0.75); g.fillRect(p[0] - 1.5, p[1] - 10, 3, 2);
}
function barrel(g, x, y, z) { cylinder(g, x, y, z || 0, 0.1, 9, 'wood', 'planks'); const c = proj(x, y, (z || 0) + 3); g.strokeStyle = '#3a3a3a'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(c[0], c[1], 4.5, 2.2, 0, 0, Math.PI); g.stroke(); }
function fence(g, pts, col) {
  col = col || '#7d5a35';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const n = Math.max(1, Math.round(dist(a[0], a[1], b[0], b[1]) / 0.33));
    for (let k = 0; k <= n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
      line3(g, [x, y, 0], [x, y, 9], shade(col, 0.8), 1.6);
    }
    line3(g, [a[0], a[1], 7], [b[0], b[1], 7], col, 1.2);
    line3(g, [a[0], a[1], 3.5], [b[0], b[1], 3.5], col, 1.2);
  }
}
function bush(g, x, y, r, col) {
  const p = proj(x, y, 0);
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(p[0] + 2, p[1], r * 1.1, r * 0.5, 0, 0, 7); g.fill();
  for (let i = 0; i < 6; i++) {
    const a = AR() * 6.28, rr2 = r * (0.5 + AR() * 0.5);
    g.fillStyle = shade(col, 0.75 + AR() * 0.45);
    g.beginPath(); g.arc(p[0] + Math.cos(a) * r * 0.45, p[1] - r * 0.8 + Math.sin(a) * r * 0.35, rr2, 0, 7); g.fill();
  }
}
function appleTree(g, x, y, fruit, size, peach) {
  size = size || 1;
  const p = proj(x, y, 0);
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(p[0] + 4, p[1], 12 * size, 5 * size, 0, 0, 7); g.fill();
  g.fillStyle = '#5a3d22'; g.fillRect(p[0] - 1.5, p[1] - 12 * size, 3, 12 * size);
  const cy = p[1] - 19 * size;
  for (let i = 0; i < 9; i++) {
    const a = AR() * 6.28, d = AR() * 7 * size;
    const px = p[0] + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.7;
    const f = 0.75 + (px - p[0] < 0 ? 0.25 : 0) + (py < cy ? 0.15 : -0.1);
    g.fillStyle = shade('#4f8a35', f); g.beginPath(); g.arc(px, py, 6 * size, 0, 7); g.fill();
  }
  for (let i = 0; i < fruit; i++) {
    const a = AR() * 6.28, d = AR() * 9 * size;
    g.fillStyle = peach ? (AR() < 0.6 ? '#f0a05a' : '#e8704a') : (AR() < 0.8 ? '#c8322a' : '#e0b030');
    g.beginPath(); g.arc(p[0] + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7 + 2, peach ? 1.8 : 1.5, 0, 7); g.fill();
  }
}

// ---------- sprite cache ----------
const SPR_RES = 2; // sprites are drawn at twice their on-screen size so they stay crisp when zoomed in
// w, h: footprint in art tiles; k: scale from art to the world (castle pieces 1, homes and workshops smaller)
function makeSprite(w, h, extra, seed, draw, k) {
  k = k || 1; const R = SPR_RES, pad = 10;
  const dw = (w + h) * HW * k + pad * 2, dh = ((w + h) * HH + extra) * k + pad * 2;
  const ox = h * HW * k + pad, oy = extra * k + pad;
  const paint = (cast) => {
    const c = makeCanvas(dw * R, dh * R), g = c.getContext('2d');
    g.setTransform(R * k, 0, 0, R * k, ox * R, oy * R); g.lineJoin = 'round'; g.lineCap = 'round';
    AR = mulberry32(seed || 7);
    const keep = SPR; SPR = { c, ox, oy, w, h, k, lights: [], smoke: [], anchors: {}, cast };
    artScale(() => draw(g));
    const out = SPR; SPR = keep; return out;
  };
  const s = paint(false);
  try { gradeSprite(s.c); } catch (e) {}
  // anchors were recorded in art pixels relative to the origin: bring them to on-screen pixels
  const sc = (p) => [p[0] * k, p[1] * k];
  s.lights = s.lights.map(sc); s.smoke = s.smoke.map(sc);
  for (const a in s.anchors) s.anchors[a] = sc(s.anchors[a]);
  s.dw = dw; s.dh = dh; s.res = R;
  s.recast = () => paint(true).c;
  s.baseY = oy + (w + h) * HH * k / 2;
  return s;
}

// ---------- soft cast shadows ----------
// The sun sits to the west: shadows fall toward +x (screen right-down), length ~0.8x height.
const SUN = { a: 0.78, b: 0.39, pad: 8 };
function bakeShadow(src, baseY, ax) {
  const cw = src.width, ch = src.height, { a, b, pad } = SUN;
  const sx = a * Math.max(0, ch - baseY) + pad, sy = -(baseY - b * Math.max(0, ch - baseY)) + pad;
  const w = Math.ceil(cw + a * ch + pad * 2), h = Math.ceil(b * ch + pad * 2 + 4);
  const tmp = makeCanvas(w, h), tg = tmp.getContext('2d');
  tg.setTransform(1, 0, -a, -b, sx + a * baseY, sy + (1 + b) * baseY);
  tg.drawImage(src, 0, 0);
  tg.setTransform(1, 0, 0, 1, 0, 0);
  tg.globalCompositeOperation = 'source-in'; tg.fillStyle = '#2a1a0a'; tg.fillRect(0, 0, w, h);
  // fade the far end of the shadow (penumbra) and soften
  tg.globalCompositeOperation = 'destination-out';
  const gr = tg.createLinearGradient(sx + a * baseY * 0.2, 0, w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
  tg.fillStyle = gr; tg.fillRect(0, 0, w, h);
  const out = makeCanvas(w, h), og = out.getContext('2d');
  og.filter = 'blur(0.7px)'; og.drawImage(tmp, 0, 0);
  // shadow canvas origin relative to the source canvas origin
  return { c: out, dx: -sx, dy: -sy };
}
// weathering overlay: grime, moss and cracks clipped to the sprite, faded in as a building wears
function damageOf(s) {
  if (s.damage) return s.damage;
  const c = makeCanvas(s.c.width, s.c.height), g = c.getContext('2d');
  g.drawImage(s.c, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  const R = mulberry32(s.c.width * 31 + s.c.height);
  for (let i = 0; i < 26; i++) {
    const x = R() * c.width, y = R() * c.height, r = 4 + R() * 14;
    g.fillStyle = R() < 0.3 ? 'rgba(70,90,40,0.38)' : 'rgba(45,35,25,0.45)';
    g.beginPath(); g.ellipse(x, y, r, r * 0.6, R() * 3, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(20,14,8,0.85)'; g.lineWidth = 1.1;
  for (let i = 0; i < 9; i++) {
    let x = R() * c.width, y = c.height * (0.25 + R() * 0.6);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 7; y += 3 + R() * 5; g.lineTo(x, y); }
    g.stroke();
  }
  // streaks of rain-stain under eaves
  for (let i = 0; i < 14; i++) { const x = R() * c.width, y = R() * c.height * 0.7; g.fillStyle = 'rgba(30,25,20,0.25)'; g.fillRect(x, y, 1.5, 6 + R() * 14); }
  return (s.damage = c);
}
function shadowOf(s) {
  if (s.shadow === undefined) {
    if (s.recast) { const R = s.res || 1, sh = bakeShadow(s.recast(), s.baseY * R); sh.dx /= R; sh.dy /= R; sh.dw = sh.c.width / R; sh.dh = sh.c.height / R; s.shadow = sh; }
    else { const sh = bakeShadow(s.c, s.ay); sh.dw = sh.c.width; sh.dh = sh.c.height; s.shadow = sh; }
  }
  return s.shadow;
}



// masonry dome on a drum, lit from the upper left
function dome(g, cx, cy, z, r) {
  const c = proj(cx, cy, z), rx = r * HW * 1.4142, ry = r * HH * 1.4142, hh = r * 45;
  g.save();
  g.beginPath(); g.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI, false); g.bezierCurveTo(c[0] - rx, c[1] - hh * 1.25, c[0] + rx, c[1] - hh * 1.25, c[0] + rx, c[1]); g.closePath(); g.clip();
  g.fillStyle = texPat(g, texCanvas('plaster', 'sand')); g.fillRect(c[0] - rx - 2, c[1] - hh - 4, rx * 2 + 4, hh + ry + 6);
  const gr = g.createRadialGradient(c[0] - rx * 0.4, c[1] - hh * 0.75, 1, c[0], c[1] - hh * 0.3, rx * 1.4);
  gr.addColorStop(0, 'rgba(255,240,205,0.45)'); gr.addColorStop(0.45, 'rgba(255,240,205,0)'); gr.addColorStop(1, 'rgba(34,30,46,0.6)');
  g.fillStyle = gr; g.fillRect(c[0] - rx - 2, c[1] - hh - 4, rx * 2 + 4, hh + ry + 6);
  // ribs
  g.strokeStyle = 'rgba(80,60,36,0.25)'; g.lineWidth = 0.8;
  for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(c[0] + k * rx * 0.38, c[1] + ry * 0.9 * Math.cos(k * 0.38)); g.quadraticCurveTo(c[0] + k * rx * 0.3, c[1] - hh * 0.8, c[0], c[1] - hh * 0.95); g.stroke(); }
  g.restore();
}

// ---------- yard clutter: small props scattered on free tiles beside homes and workshops ----------
const CLUTTER_NEAR = { hovel: 1, cottage: 1, bakery: 1, piekitchen: 1, ciderpress: 1, butcher: 1, feasthall: 1, potter: 1, candlemaker: 1, tannery: 1, weaver: 1, tailor: 1, tradingpost: 1, healer: 1, bathhouse: 1, stables: 1, fishinghut: 1, brewery: 1, inn: 1, lodge: 1, woodcutter: 1, quarry: 1, ironmine: 1, mill: 1, barracks: 1, granary: 1, keep: 1, dairy: 1, market: 1, stockpile: 1 };
// stretches of wall running into a tower, so the tower and the wall-walk join without a gap.
// qm: quadrants of the tower's footprint a wall comes in through (1 back-left, 2 back-right, 4 front-right, 8 front-left)
function towerStubs(g, qm) {
  qm = qm | 0; if (!qm) return;
  const Q = [[1, 0, 0], [2, 1, 0], [8, 0, 1], [4, 1, 1]];
  for (const [bit, x, y] of Q) if (qm & bit) {
    box(g, x, y, 0, 1, 1, 46, 'grey');
    for (let k = 1; k < 3; k++) { line3(g, [x + k / 3, y + 0.08, 46], [x + k / 3, y + 0.92, 46], 'rgba(60,55,45,0.35)', 0.8); line3(g, [x + 0.08, y + k / 3, 46], [x + 0.92, y + k / 3, 46], 'rgba(60,55,45,0.35)', 0.8); }
  }
}
function propSprite(n) {
  ART.props = ART.props || [];
  if (ART.props[n]) return ART.props[n];
  const s = makeSprite(1, 1, 22, 900 + n * 13, (g) => {
    const k = n % 8;
    if (k === 0) { box(g, 0.25, 0.3, 0, 0.3, 0.3, 7, 'wood'); box(g, 0.58, 0.35, 0, 0.26, 0.26, 6, 'wood'); box(g, 0.3, 0.35, 7, 0.24, 0.24, 6, 'wood'); }
    else if (k === 1) { sack(g, 0.35, 0.45, '#b8a57c'); sack(g, 0.55, 0.4, '#a8946a'); sack(g, 0.48, 0.62, '#bfae86'); }
    else if (k === 2) { barrel(g, 0.35, 0.4); barrel(g, 0.6, 0.45); barrel(g, 0.45, 0.68); }
    else if (k === 3) { for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) xLog(g, 0.2, 0.75, 0.35 + j * 0.13 + i * 0.065, 2.4 + i * 4.2, 2.4, '#7a5a38'); }
    else if (k === 4) { pot(g, 0.35, 0.4); pot(g, 0.55, 0.38, '#8a5a3a'); pot(g, 0.45, 0.6); pot(g, 0.7, 0.62, '#b8845a'); }
    else if (k === 5) { // handcart
      box(g, 0.25, 0.35, 5, 0.5, 0.32, 4, 'wood');
      const w = proj(0.5, 0.67, 4); g.fillStyle = '#4a3828'; g.beginPath(); g.ellipse(w[0], w[1], 3, 4.5, -0.45, 0, 7); g.fill(); g.fillStyle = '#7a5a38'; g.beginPath(); g.ellipse(w[0], w[1], 1.2, 1.8, -0.45, 0, 7); g.fill();
      line3(g, [0.25, 0.45, 7], [0.05, 0.45, 2], '#5c4630', 1.4); line3(g, [0.25, 0.6, 7], [0.05, 0.6, 2], '#5c4630', 1.4);
      sack(g, 0.45, 0.5, '#b8a57c');
    }
    else if (k === 6) { // haystack
      const p = proj(0.5, 0.5, 0);
      g.save(); g.beginPath(); g.ellipse(p[0], p[1] - 3, 11, 9, 0, Math.PI, 0); g.lineTo(p[0] + 11, p[1]); g.ellipse(p[0], p[1], 11, 5, 0, 0, Math.PI); g.closePath(); g.clip();
      g.fillStyle = texPat(g, texCanvas('thatch', 'thatch')); g.fillRect(p[0] - 12, p[1] - 14, 24, 20);
      const gr = g.createLinearGradient(p[0] - 11, 0, p[0] + 11, 0); gr.addColorStop(0, 'rgba(255,235,190,0.2)'); gr.addColorStop(1, 'rgba(34,30,46,0.5)'); g.fillStyle = gr; g.fillRect(p[0] - 12, p[1] - 14, 24, 20);
      g.restore();
    }
    else { for (const [x, y, z] of [[0.25, 0.35, 0], [0.55, 0.35, 0], [0.38, 0.6, 0], [0.4, 0.4, 5]]) box(g, x, y, z, 0.26, 0.22, 5, 'stone'); }
  }, 0.5);
  return (ART.props[n] = s);
}
function clutterAt(i, j) {
  const k = idx(i, j);
  if (W.occ[k] || W.tree[k] || W.rockDecor[k] || W.terr[k] === T.WATER || W.terr[k] === T.PATH) return -1;
  const h = hash2(i, j, 313);
  if (h > 0.16) return -1;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!inMap(i + di, j + dj)) continue;
    const id = W.occ[idx(i + di, j + dj)]; if (!id) continue;
    const b = SIM.bmap.get(id); if (b && CLUTTER_NEAR[b.type] && b.progress >= 1) return Math.floor(hash2(i, j, 71) * 16);
  }
  return -1;
}
// ---------- desert vernacular: flat-roofed mudbrick ----------
function flatTop(g, x, y, z, w, d, mat) {
  topFace(g, x, y, z, w, d, mat || 'adobe');
  poly(g, [[x + 0.06, y + 0.06, z], [x + w - 0.06, y + 0.06, z], [x + w - 0.06, y + d - 0.06, z], [x + 0.06, y + d - 0.06, z]], 'rgba(90,66,36,0.16)');
  const col = MAT[mat || 'adobe'].base, t = 0.06, ph = 3.5;
  // back parapets first, then the two front ones (painter's order)
  plainBox(g, x, y, z, w, t, ph, shade(col, 0.96)); plainBox(g, x, y, z, t, d, ph, shade(col, 0.96));
  plainBox(g, x + w - t, y, z, t, d, ph, col); plainBox(g, x, y + d - t, z, w, t, ph, col);
}
function mudHouse(g, x, y, w, d, h, o) {
  o = o || {}; const z = o.z || 0;
  box(g, x, y, z, w, d, h, 'adobe');
  const L = faceL(x, y, z, w, d), R = faceR(x, y, z, w, d);
  // protruding roof beams (vigas) just under the parapet
  for (let u = 0.14; u < w - 0.05; u += 0.24) plainBox(g, x + u, y + d, z + h - 5, 0.05, 0.07, 2, '#5c4630');
  for (let u = 0.14; u < d - 0.05; u += 0.24) plainBox(g, x + w, y + u, z + h - 5, 0.07, 0.05, 2, '#4a3828');
  if (o.door !== undefined) doorOn(g, L, o.door, 0.26, 10, '#5a4128');
  for (const u of o.winL || []) winHole(g, L, u, z ? 6 : 9, 0.13, 6);
  for (const u of o.winR || []) winHole(g, R, u, z ? 6 : 9, 0.13, 6);
  flatTop(g, x, y, z + h, w, d);
  if (o.vent) { plainBox(g, x + 0.12, y + 0.12, z + h, 0.14, 0.14, 5, '#bda882'); smokeAt(x + 0.19, y + 0.19, z + h + 6); }
}
function winHole(g, F, u, v, w, h) {
  poly(g, [F(u, v), F(u + w, v), F(u + w, v + h), F(u, v + h)], '#2e241a');
  line3(g, F(u - 0.01, v - 0.4), F(u + w + 0.01, v - 0.4), 'rgba(240,225,190,0.5)', 1);
  line3(g, F(u + w * 0.33, v), F(u + w * 0.33, v + h), 'rgba(90,64,40,0.8)', 0.8); line3(g, F(u + w * 0.66, v), F(u + w * 0.66, v + h), 'rgba(90,64,40,0.8)', 0.8);
}
function pot(g, x, y, col) {
  const p = proj(x, y, 0); col = col || '#a8704a';
  g.fillStyle = 'rgba(40,28,16,0.35)'; g.beginPath(); g.ellipse(p[0] + 1.5, p[1], 4, 1.8, 0, 0, 7); g.fill();
  const gr = g.createLinearGradient(p[0] - 3.5, 0, p[0] + 3.5, 0); gr.addColorStop(0, shade(col, 1.05)); gr.addColorStop(1, shade(col, 0.55));
  g.fillStyle = gr; g.beginPath(); g.ellipse(p[0], p[1] - 3.5, 3.4, 3.8, 0, 0, 7); g.fill();
  g.fillRect(p[0] - 1.6, p[1] - 8.5, 3.2, 2); g.fillStyle = '#2a1e14'; g.fillRect(p[0] - 1.2, p[1] - 8.8, 2.4, 0.9);
}
function reedShade(g, x, y, w, d, h0, h1, z0) {
  z0 = z0 || 0;
  // posts, then a sagging reed mat sloping away from the wall
  for (const [px, py] of [[x, y + d], [x + w, y + d]]) plainBox(g, px - 0.025, py - 0.025, z0, 0.05, 0.05, h1 - z0, '#5c4630');
  const S = (s, t) => [x + w * s, y + d * t, h0 + (h1 - h0) * t - Math.sin(s * Math.PI) * 1.2];
  roofTex(g, (s, t) => S(s, 1 - t), 'thatch', ROOF.thatch.base, 0.95);
  line3(g, S(0, 1), S(1, 1), 'rgba(60,44,22,0.6)', 1.2);
}
function outerStair(g, x, y, h) {
  const n = 6;
  for (let k = 0; k < n; k++) plainBox(g, x, y + (k / n) * 0.7, 0, 0.18, 0.7 / n + 0.01, h * (n - k) / n, shade(MAT.adobe.base, 0.96 + (k % 2) * 0.05));
}
function roofClutter(g, x, y, w, d, z, n) {
  const A = AR;
  for (let i = 0; i < n + 1; i++) {
    const px = x + 0.2 + A() * (w - 0.4), py = y + 0.2 + A() * (d - 0.4), p = proj(px, py, z);
    const k = A();
    if (k < 0.35) { g.fillStyle = '#a8704a'; g.beginPath(); g.ellipse(p[0], p[1] - 3, 2.6, 3, 0, 0, 7); g.fill(); }
    else if (k < 0.7) { g.fillStyle = '#b8a57c'; g.beginPath(); g.ellipse(p[0], p[1] - 2.5, 3.5, 2.6, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(60,40,20,0.3)'; g.fillRect(p[0] - 3, p[1] - 1, 6, 1); }
    else { for (let j = 0; j < 5; j++) { g.fillStyle = shade('#c49a52', 0.8 + A() * 0.3); g.fillRect(p[0] - 5 + j * 2, p[1] - 2 - (j % 2), 2, 2); } }
  }
}

const ART = { cache: {}, trees: [], conifers: [], rocks: [], ironRocks: [], icons: {}, resIcons: {}, stump: null };

// ---------- building designs ----------
function turret(g, x, y, h) {
  box(g, x, y, 0, 0.9, 0.9, h, 'stone');
  crenels(g, x, y, 0.9, 0.9, h, MAT.stone.base);
  windowOn(g, faceL(x, y, 0, 0.9, 0.9), 0.38, h * 0.55, 0.12, 12, false, true);
  windowOn(g, faceR(x, y, 0, 0.9, 0.9), 0.38, h * 0.55, 0.12, 12, false, true);
}
const DESIGNS = {
  keep: { extra: 230, draw(g, tier) {
    tier = tier | 0;
    // paved bailey
    ground(g, 0, 0, 5, 5, '#a39880', 6);
    if (!SPR.cast) for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) if ((i + j) % 2 === 0) poly(g, [[i / 2, j / 2, 0], [i / 2 + 0.5, j / 2, 0], [i / 2 + 0.5, j / 2 + 0.5, 0], [i / 2, j / 2 + 0.5, 0]], 'rgba(60,50,35,0.07)');
    const H = tier >= 2 ? 122 : tier >= 1 ? 108 : 96;
    // a flag flies from the middle of the roof
    SPR.anchors.flag = proj(2.45, 2.25, H + 2);
    // great donjon
    box(g, 1.0, 0.8, 0, 2.9, 2.9, H, 'stone');
    // plinth / battered base
    plainBox(g, 0.92, 3.62, 0, 3.06, 0.14, 7, '#958b78'); plainBox(g, 3.84, 0.72, 0, 0.14, 2.96, 7, '#958b78');
    crenels(g, 1.0, 0.8, 2.9, 2.9, H, MAT.stone.base);
    const L = faceL(1.0, 0.8, 0, 2.9, 2.9), R = faceR(1.0, 0.8, 0, 2.9, 2.9);
    // pilaster buttresses
    for (const u of [0.05, 1.4, 2.72]) { faceQuad(g, L, u, 0, u + 0.13, H - 2, shade(MAT.stone.base, 0.84), 'rgba(30,22,15,0.25)'); faceQuad(g, R, u, 0, u + 0.13, H - 2, shade(MAT.stone.base, 0.62), 'rgba(30,22,15,0.25)'); }
    for (const u of [0.55, 2.05]) { windowOn(g, L, u, H * 0.52, 0.18, 16, true, true); windowOn(g, R, u, H * 0.52, 0.18, 16, true, true); windowOn(g, R, u, H * 0.78, 0.14, 10, true, true); }
    windowOn(g, L, 1.3, H * 0.76, 0.3, 14, true, true);
    // string course
    line3(g, L(0, H * 0.4), L(2.9, H * 0.4), 'rgba(40,30,20,0.45)', 1.5); line3(g, R(0, H * 0.4), R(2.9, H * 0.4), 'rgba(40,30,20,0.45)', 1.5);
    // banners on the front face
    for (const u of [0.3, 2.42]) {
      faceQuad(g, L, u, H * 0.55, u + 0.2, H * 0.92, '#7a3428', 'rgba(20,0,0,0.5)');
      poly(g, [L(u, H * 0.55), L(u + 0.2, H * 0.55), L(u + 0.1, H * 0.55 - 7)], '#7a3428');
      const c = L(u + 0.1, H * 0.8), sp = proj(c[0], c[1], c[2]);
      g.fillStyle = '#b89850'; g.beginPath(); g.arc(sp[0], sp[1], 2.8, 0, 7); g.fill();
    }
    // machicolation corbels under the parapet, and arrow slits up the faces
    for (let u = 0.12; u < 2.8; u += 0.3) {
      faceQuad(g, L, u, H - 8, u + 0.1, H - 1, shade(MAT.stone.base, 0.7), 'rgba(30,22,15,0.3)');
      faceQuad(g, R, u, H - 8, u + 0.1, H - 1, shade(MAT.stone.base, 0.5), 'rgba(30,22,15,0.3)');
    }
    line3(g, L(0, H - 8), L(2.9, H - 8), 'rgba(30,22,15,0.5)', 1); line3(g, R(0, H - 8), R(2.9, H - 8), 'rgba(30,22,15,0.5)', 1);
    for (const u of [0.95, 1.95]) for (const v of [H * 0.22, H * 0.66]) { faceQuad(g, L, u, v, u + 0.05, v + 9, '#2a221b'); faceQuad(g, R, u + 0.3, v, u + 0.35, v + 9, '#2a221b'); }
    // roof hatch and the rain gutters' spouts
    plainBox(g, 1.6, 1.4, H, 0.45, 0.45, 7, shade(MAT.stone.base, 0.85));
    poly(g, [[1.62, 1.42, H + 7], [2.03, 1.42, H + 7], [2.03, 1.83, H + 7], [1.62, 1.83, H + 7]], '#4a3a2a');
    if (tier >= 1) {
      // great hall wing
      box(g, 3.95, 1.7, 0, 0.95, 2.1, 38, 'stone');
      const HL = faceR(3.95, 1.7, 0, 0.95, 2.1);
      for (const u of [0.3, 0.95, 1.6]) windowOn(g, HL, u, 14, 0.16, 16, true, true);
      gable(g, 3.95, 1.7, 38, 0.95, 2.1, 22, 'y', 'slate', 0.08, 'stone', () => chimney(g, 4.1, 1.95, 44, 18));
    }
    // forebuilding with stair to the door
    box(g, 1.75, 3.7, 0, 1.4, 0.75, 30, 'stone');
    const FL = faceL(1.75, 3.7, 0, 1.4, 0.75);
    doorOn(g, FL, 0.5, 0.42, 20, '#4b2f1a');
    windowOn(g, faceR(1.75, 3.7, 0, 1.4, 0.75), 0.3, 16, 0.14, 8, true, true);
    flatTop(g, 1.75, 3.7, 30, 1.4, 0.75, 'stone'); crenels(g, 1.75, 3.7, 1.4, 0.75, 30, MAT.stone.base, 1 | 8);
    for (let k = 0; k < 3; k++) plainBox(g, 2.15, 4.45 + k * 0.15, 0, 0.6, 0.15, 6 - k * 2, '#a89f8c');
    // torches by the door
    for (const u of [0.25, 1.15]) { const tp = FL(u, 16); SPR.lights.push(proj(tp[0], tp[1], tp[2] + 4)); const s2 = proj(tp[0], tp[1], tp[2]); g.fillStyle = '#3a2a1a'; g.fillRect(s2[0] - 1, s2[1] - 2, 2, 5); g.fillStyle = '#ffb040'; g.beginPath(); g.arc(s2[0], s2[1] - 3.5, 2, 0, 7); g.fill(); }
    if (tier >= 1) {
      // front-right gate tower
      box(g, 4.0, 3.95, 0, 0.9, 0.9, 74, 'stone');
      crenels(g, 4.0, 3.95, 0.9, 0.9, 74, MAT.stone.base);
      windowOn(g, faceL(4.0, 3.95, 0, 0.9, 0.9), 0.36, 44, 0.14, 12, true, true);
      windowOn(g, faceR(4.0, 3.95, 0, 0.9, 0.9), 0.36, 30, 0.14, 12, false, true);
      if (tier >= 2) { pyramid(g, 4.0, 3.95, 74, 0.9, 0.9, 30, 'slate', 0.05); }
    }
    // low courtyard wall along the front edge with planters
    for (const [x0, x1] of [[0.1, 1.55], [3.35, 3.9]]) { box(g, x0, 4.7, 0, x1 - x0, 0.22, 8, 'stone'); }
    bush(g, 0.45, 4.5, 4, '#5f6e34'); bush(g, 1.2, 4.5, 4, '#557f34');
  } },
  campfire: { extra: 34, draw(g) {
    // flagstone hearth
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28; const p = proj(0.5 + Math.cos(a) * 0.36, 0.5 + Math.sin(a) * 0.36, 0); g.fillStyle = shade('#8a857a', 0.8 + AR() * 0.35); g.beginPath(); g.ellipse(p[0], p[1], 4, 2.4, 0, 0, 7); g.fill(); }
    { const c = proj(0.5, 0.5, 0); g.fillStyle = '#3a2c22'; g.beginPath(); g.ellipse(c[0], c[1], 13, 6.5, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(255,120,40,0.35)'; g.beginPath(); g.ellipse(c[0], c[1], 8, 4, 0, 0, 7); g.fill(); }
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; const p = proj(0.5 + Math.cos(a) * 0.27, 0.5 + Math.sin(a) * 0.27, 0); g.fillStyle = shade('#9a958a', 0.75 + AR() * 0.4); g.beginPath(); g.ellipse(p[0], p[1] - 1.5, 3.4, 2.4, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(30,20,10,0.4)'; g.lineWidth = 0.6; g.stroke(); }
    xLog(g, 0.36, 0.64, 0.5, 2, 1.8); hLog(g, 0.5, 0.36, 0.64, 2.5, 1.8);
    SPR.anchors.fire = proj(0.5, 0.5, 3);
    // cooking tripod and pot
    const top = proj(0.5, 0.5, 26);
    g.strokeStyle = '#4a3420'; g.lineWidth = 1.4;
    for (const [dx, dy] of [[-0.25, 0.05], [0.25, 0.08], [0.02, -0.25]]) { const f = proj(0.5 + dx, 0.5 + dy, 0); g.beginPath(); g.moveTo(f[0], f[1]); g.lineTo(top[0], top[1]); g.stroke(); }
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(top[0], top[1]); g.lineTo(top[0], top[1] + 8); g.stroke();
    g.fillStyle = '#2b2b2e'; g.beginPath(); g.ellipse(top[0], top[1] + 12, 5, 4, 0, 0, 7); g.fill(); g.fillStyle = '#4a4a50'; g.beginPath(); g.ellipse(top[0], top[1] + 9, 4.5, 1.6, 0, 0, 7); g.fill();
  } },
  wall: { extra: 64, draw(g, mask) {
    if (mask & 32) { crenels(g, 0, 0, 1, 1, 46, MAT.grey.base, (mask & 15) | 1 | 8); return; } // front parapet only
    box(g, 0, 0, 0, 1, 1, 46, 'grey');
    // flagstone wall-walk
    for (let k = 1; k < 3; k++) { line3(g, [k / 3, 0.08, 46], [k / 3, 0.92, 46], 'rgba(60,55,45,0.35)', 0.8); line3(g, [0.08, k / 3, 46], [0.92, k / 3, 46], 'rgba(60,55,45,0.35)', 0.8); }
    // battered footing
    plainBox(g, -0.02, 0.98, 0, 1.04, 0.06, 5, '#a8946c'); plainBox(g, 0.98, -0.02, 0, 0.06, 1.04, 5, '#9a8662');
    crenels(g, 0, 0, 1, 1, 46, MAT.grey.base, mask);
    // rubble and fallen chips along the foot of the wall
    if (!(SPR && SPR.cast)) for (let i = 0; i < 5; i++) {
      const side = AR() < 0.5, u = AR(), p = side ? proj(u, 1.05 + AR() * 0.12, 0) : proj(1.05 + AR() * 0.12, u, 0), r = 1 + AR() * 2;
      g.fillStyle = 'rgba(50,36,20,0.35)'; g.beginPath(); g.ellipse(p[0] + 1, p[1] + 0.5, r * 1.3, r * 0.6, 0, 0, 7); g.fill();
      g.fillStyle = shade('#b9a47c', 0.75 + AR() * 0.35); g.beginPath(); g.ellipse(p[0], p[1] - r * 0.4, r, r * 0.7, 0, 0, 7); g.fill();
    }
  } },
  stairs: { extra: 64, draw(g, dir) {
    dir = dir || 2; const N = 9, H = 46;
    const col = '#bba67c';
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N;
      let x, y, w, d, h;
      if (dir === 2) { x = t0; y = 0.18; w = t1 - t0; d = 0.64; h = H * t1; }
      else if (dir === 8) { x = t0; y = 0.18; w = t1 - t0; d = 0.64; h = H * (1 - t0); }
      else if (dir === 4) { y = t0; x = 0.18; d = t1 - t0; w = 0.64; h = H * t1; }
      else { y = t0; x = 0.18; d = t1 - t0; w = 0.64; h = H * (1 - t0); }
      plainBox(g, x, y, 0, w, d, h, shade(col, 0.95 + (k % 2) * 0.06));
      poly(g, [[x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h]], null, 'rgba(40,32,22,0.35)', 0.6);
    }
    // side rail wall
    if (dir === 2 || dir === 8) { for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; const hh = dir === 2 ? H * (k + 1) / N : H * (1 - k / N); plainBox(g, k / N, 0.82, hh, 1 / N, 0.1, 5, '#a8946c'); } }
    else { for (let k = 0; k < N; k++) { const hh = dir === 4 ? H * (k + 1) / N : H * (1 - k / N); plainBox(g, 0.82, k / N, hh, 0.1, 1 / N, 5, '#9a8662'); } }
  } },
  lodge: { extra: 76, draw(g) {
    ground(g, 0, 0, 2, 2, '#9a8c70', 14);
    // workshop
    box(g, 0.15, 0.15, 0, 1.15, 1.0, 12, 'stone');
    box(g, 0.15, 0.15, 12, 1.15, 1.0, 12, 'adobe');
    doorOn(g, faceL(0.15, 0.15, 0, 1.15, 1.0), 0.35, 0.3, 10, '#4b2f1a');
    windowOn(g, faceR(0.15, 0.15, 12, 1.15, 1.0), 0.4, 3, 0.18, 6, true);
    flatTop(g, 0.15, 0.15, 24, 1.15, 1.0); roofClutter(g, 0.15, 0.15, 1.15, 1.0, 24, 1);
    // wooden hoist (A-frame with rope and block)
    const a0 = proj(1.55, 0.35, 0), a1 = proj(1.85, 0.75, 0), top = proj(1.7, 0.55, 54);
    g.strokeStyle = '#5a3d22'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(a0[0], a0[1]); g.lineTo(top[0], top[1]); g.lineTo(a1[0], a1[1]); g.stroke();
    const arm = proj(1.35, 1.1, 50);
    g.lineWidth = 1.6; g.beginPath(); g.moveTo(top[0], top[1]); g.lineTo(arm[0], arm[1]); g.stroke();
    g.strokeStyle = '#c8b890'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(arm[0], arm[1]); g.lineTo(arm[0], arm[1] + 22); g.stroke();
    plainBox(g, 1.27, 1.03, 18, 0.16, 0.16, 6, '#c4b088');
    // cut stone, a block on the banker and tools
    for (const [x, y, z] of [[0.3, 1.45, 0], [0.62, 1.45, 0], [0.3, 1.45, 6], [0.94, 1.5, 0], [0.46, 1.72, 0]]) plainBox(g, x, y, z, 0.28, 0.22, 6, shade('#c9b48a', 0.92 + ((x * 7) % 1) * 0.12));
    plainBox(g, 1.35, 1.45, 0, 0.36, 0.32, 9, '#7a5634');
    plainBox(g, 1.4, 1.5, 9, 0.26, 0.22, 6, '#cdb890');
    const m = proj(1.62, 1.62, 18); g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m[0] + 6, m[1] - 5); g.stroke();
    g.fillStyle = '#8a8a8a'; g.fillRect(m[0] + 4, m[1] - 8, 4, 3);
  } },
  barracks: { extra: 70, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7c5e', 12);
    // main hall
    box(g, 0.15, 0.15, 0, 2.7, 1.25, 16, 'stone');
    box(g, 0.15, 0.15, 16, 2.7, 1.25, 14, 'stone');
    const L1 = faceL(0.15, 0.15, 0, 2.7, 1.25), L2 = faceL(0.15, 0.15, 16, 2.7, 1.25);
    doorOn(g, L1, 1.2, 0.34, 12, '#4b2f1a');
    for (const u of [0.35, 0.8, 1.85, 2.3]) windowOn(g, L2, u, 4, 0.16, 7, true);
    windowOn(g, faceR(0.15, 0.15, 16, 2.7, 1.25), 0.5, 4, 0.18, 7, true);
    flatTop(g, 0.15, 0.15, 30, 2.7, 1.25, 'stone'); crenels(g, 0.15, 0.15, 2.7, 1.25, 30, MAT.stone.base, 1 | 8); chimney(g, 0.5, 0.4, 30, 8);
    // shield crest over the door
    { const c = L2(1.37, 8), sp = proj(c[0], c[1], c[2]); g.fillStyle = '#7a3428'; g.beginPath(); g.moveTo(sp[0] - 4, sp[1] - 4); g.lineTo(sp[0] + 4, sp[1] - 2); g.lineTo(sp[0] + 4, sp[1] + 3); g.lineTo(sp[0], sp[1] + 7); g.lineTo(sp[0] - 4, sp[1] + 3); g.closePath(); g.fill(); g.fillStyle = '#b89850'; g.fillRect(sp[0] - 1, sp[1] - 2, 2, 6); }
    fence(g, [[0.1, 1.55], [2.9, 1.55]], '#6a4a2a');
    // straw dummies
    for (const [x, y] of [[0.7, 2.2], [1.5, 2.45]]) {
      const b0 = proj(x, y, 0), t0 = proj(x, y, 22);
      g.strokeStyle = '#5a3d22'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(b0[0], b0[1]); g.lineTo(t0[0], t0[1]); g.stroke();
      g.beginPath(); g.moveTo(t0[0] - 6, t0[1] + 6); g.lineTo(t0[0] + 6, t0[1] + 6); g.stroke();
      g.fillStyle = '#d8b860'; g.beginPath(); g.ellipse(t0[0], t0[1] + 9, 4, 6, 0, 0, 7); g.fill();
      g.fillStyle = '#c8a848'; g.beginPath(); g.arc(t0[0], t0[1] - 1, 3, 0, 7); g.fill();
      g.strokeStyle = '#a82a2a'; g.lineWidth = 1; g.beginPath(); g.arc(t0[0], t0[1] + 9, 2, 0, 7); g.stroke();
    }
    // weapon rack
    { const a = proj(2.3, 1.75, 0); g.strokeStyle = '#5a3d22'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(a[0] - 8, a[1] - 12); g.lineTo(a[0] + 8, a[1] - 4); g.stroke();
      for (let k = 0; k < 4; k++) { const x = a[0] - 6 + k * 4, y = a[1] - 11 + k * 2; g.strokeStyle = '#6a4a2c'; g.beginPath(); g.moveTo(x, y + 12); g.lineTo(x, y - 14); g.stroke(); g.fillStyle = '#c8c8c8'; g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x - 1.5, y - 14); g.lineTo(x + 1.5, y - 14); g.fill(); } }
    barrel(g, 2.6, 2.5, 0);
    fence(g, [[0.1, 1.55], [0.1, 2.9], [2.9, 2.9], [2.9, 1.55]], '#6a4a2a');
    SPR.anchors.flag = proj(2.75, 0.3, 50);
  } },
  palisade: { extra: 40, draw(g, mask) {
    const segs = [];
    if (mask & 1) segs.push([0.5, 0, 0.5, 0.5]);
    if (mask & 8) segs.push([0, 0.5, 0.5, 0.5]);
    if (mask & 2) segs.push([0.5, 0.5, 1, 0.5]);
    if (mask & 4) segs.push([0.5, 0.5, 0.5, 1]);
    if (!segs.length) segs.push([0.15, 0.5, 0.85, 0.5]);
    const posts = [];
    for (const s of segs) { for (let t = 0; t <= 1.001; t += 0.2) posts.push([s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t]); }
    posts.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    for (const p of posts) {
      const s = proj(p[0], p[1], 0), h = 24 + AR() * 5;
      g.fillStyle = shade('#7b5532', 0.8 + AR() * 0.3);
      g.beginPath(); g.moveTo(s[0] - 3, s[1]); g.lineTo(s[0] - 3, s[1] - h); g.lineTo(s[0], s[1] - h - 5); g.lineTo(s[0] + 3, s[1] - h); g.lineTo(s[0] + 3, s[1]); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,230,180,0.18)'; g.fillRect(s[0] - 3, s[1] - h, 1.5, h);
      g.strokeStyle = 'rgba(30,18,8,0.5)'; g.lineWidth = 0.6; g.stroke();
    }
    line3(g, [segs[0][0], segs[0][1], 16], [segs[0][2], segs[0][3], 16], '#5b3d22', 1.2);
  } },
  woodgate: { extra: 46, draw(g) {
    ground(g, 0, 0, 1, 1, '#8b7553', 8);
    box(g, 0.05, 0.4, 0, 0.2, 0.2, 32, 'darkwood'); box(g, 0.75, 0.4, 0, 0.2, 0.2, 32, 'darkwood');
    plainBox(g, 0.0, 0.42, 28, 1.0, 0.16, 6, '#5f4229');
    poly(g, [[0.25, 0.5, 0], [0.45, 0.78, 0], [0.45, 0.78, 24], [0.25, 0.5, 24]], shade('#7a5634', 0.85), 'rgba(20,10,5,0.5)');
    poly(g, [[0.75, 0.5, 0], [0.55, 0.78, 0], [0.55, 0.78, 24], [0.75, 0.5, 24]], shade('#7a5634', 0.7), 'rgba(20,10,5,0.5)');
  } },
  gatehouse: { extra: 100, draw(g) {
    ground(g, 0, 0, 2, 2, '#a99272', 10);
    box(g, 0.05, 0.05, 0, 0.55, 0.55, 52, 'grey');
    box(g, 1.4, 0.05, 0, 0.55, 0.55, 52, 'grey');
    box(g, 0.05, 1.4, 0, 0.55, 0.55, 52, 'grey');
    // portcullis glimpses
    for (let u = 0.65; u < 1.4; u += 0.12) { line3(g, [u, 1.95, 36], [u, 1.95, 52], '#3a3430', 1); line3(g, [1.95, u, 36], [1.95, u, 52], '#3a3430', 1); }
    box(g, 0.05, 0.05, 48, 1.9, 1.9, 24, 'grey');
    crenels(g, 0.05, 0.05, 1.9, 1.9, 72, MAT.grey.base);
    windowOn(g, faceL(0.05, 0.05, 48, 1.9, 1.9), 0.9, 8, 0.14, 9, false, true);
    windowOn(g, faceR(0.05, 0.05, 48, 1.9, 1.9), 0.9, 8, 0.14, 9, false, true);
    box(g, 1.4, 1.4, 0, 0.55, 0.55, 52, 'grey');
    const L = faceL(0.05, 0.05, 48, 1.9, 1.9);
    faceQuad(g, L, 0.82, 2, 1.08, 18, '#4a5262');
  } },
  tower: { extra: 126, draw(g, qm) {
    ground(g, 0, 0, 2, 2, '#a99272', 8);
    towerStubs(g, qm);
    box(g, 0.15, 0.15, 0, 1.7, 1.7, 98, 'grey');
    crenels(g, 0.15, 0.15, 1.7, 1.7, 98, MAT.grey.base);
    const L = faceL(0.15, 0.15, 0, 1.7, 1.7), R = faceR(0.15, 0.15, 0, 1.7, 1.7);
    windowOn(g, L, 0.78, 52, 0.13, 14, false, true); windowOn(g, R, 0.78, 52, 0.13, 14, true, true);
    windowOn(g, L, 0.78, 80, 0.1, 8, false, true);
    doorOn(g, L, 0.68, 0.34, 18);
    SPR.anchors.flag = proj(1.0, 1.0, 106);
  } },
  roundtower: { extra: 124, draw(g, qm) {
    ground(g, 0, 0, 2, 2, '#a99272', 8);
    towerStubs(g, qm);
    const cyl = cylinder(g, 1, 1, 0, 0.92, 94, 'grey');
    cylMerlons(g, cyl, MAT.grey.base);
    const c = proj(1, 1, 0);
    g.fillStyle = '#2a221b';
    for (const [dx, dy] of [[-20, 58], [14, 66], [-6, 38], [4, 80]]) { g.fillRect(c[0] + dx, c[1] - dy, 3, 11); }
    SPR.anchors.flag = proj(1, 1, 101);
  } },
  hovel: { extra: 64, draw(g) {
    ground(g, 0, 0, 2, 2, '#9c8460', 16);
    // reed lean-to on poles shading the doorway
    reedShade(g, 0.3, 1.45, 1.25, 0.42, 15, 12);
    mudHouse(g, 0.35, 0.35, 1.3, 1.05, 22, { door: 0.32, winL: [0.9], winR: [0.45], vent: true });
    roofClutter(g, 0.35, 0.35, 1.3, 1.05, 22, 1);
    pot(g, 1.78, 1.6); pot(g, 1.86, 1.5, '#8a5a3a'); sack(g, 0.2, 1.75, '#b8a57c');
    xLog(g, 1.68, 1.98, 0.32, 2, 2); xLog(g, 1.68, 1.98, 0.46, 2, 2); xLog(g, 1.68, 1.98, 0.39, 5, 2);
  } },
  cottage: { extra: 84, draw(g) {
    ground(g, 0, 0, 2, 2, '#9c8460', 16);
    mudHouse(g, 0.25, 0.25, 1.5, 1.3, 20, { door: 0.3, winL: [0.95, 1.25], winR: [0.35, 0.9] });
    // set-back upper storey and roof terrace
    mudHouse(g, 0.25, 0.25, 0.85, 0.75, 17, { z: 20, winL: [0.45], winR: [0.4], vent: true, noYard: true });
    roofClutter(g, 1.15, 1.0, 0.6, 0.55, 20, 2);
    outerStair(g, 1.75, 0.35, 20);
    reedShade(g, 0.55, 1.6, 0.9, 0.36, 13, 10);
    pot(g, 1.85, 1.75); pot(g, 0.2, 1.8, '#8a5a3a'); barrel(g, 1.88, 1.42);
  } },
  stockpile: { extra: 20, draw(g) {
    ground(g, 0, 0, 3, 3, '#a38d65', 20);
    plainBox(g, 0.05, 0.05, 0, 2.9, 0.1, 3, '#6a4a2c'); plainBox(g, 0.05, 0.05, 0, 0.1, 2.9, 3, '#6a4a2c');
    plainBox(g, 2.85, 0.05, 0, 0.1, 2.9, 3, '#6a4a2c'); plainBox(g, 0.05, 2.85, 0, 2.9, 0.1, 3, '#6a4a2c');
    for (const [x, y] of [[0.05, 0.05], [2.85, 0.05], [0.05, 2.85], [2.85, 2.85]]) plainBox(g, x, y, 0, 0.12, 0.12, 14, '#5f4229');
  } },
  granary: { extra: 70, draw(g, v) {
    v = v | 0; const lvl = v >> 3, has = { apples: v & 1, cheese: v & 2, bread: v & 4 };
    ground(g, 0, 0, 3, 3, '#9a8660', 16);
    // raised plank floor on stone footings
    for (const [x, y] of [[0.2, 2.7], [1.45, 2.75], [2.7, 2.7], [2.75, 1.45]]) plainBox(g, x, y, 0, 0.16, 0.16, 5, '#a8946c');
    box(g, 0.18, 0.18, 0, 2.66, 2.66, 5, 'wood', '#a57c4c');
    if (!SPR.cast) for (let k = 1; k < 9; k++) line3(g, [0.18 + k * 0.296, 0.18, 5], [0.18 + k * 0.296, 2.84, 5], 'rgba(60,35,15,0.35)', 0.7);
    // tall back walls: timber frame and plaster, seen from inside
    box(g, 0.1, 0.18, 5, 0.14, 2.66, 34, 'plaster');
    box(g, 0.18, 0.1, 5, 2.66, 0.14, 34, 'plaster');
    // a shelf of bread loaves along the back wall
    plainBox(g, 0.32, 0.26, 22, 2.4, 0.22, 1.5, '#6a4a2c');
    // contents, back to front
    const spots = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) spots.push([0.5 + i * 0.6, 0.5 + j * 0.6]);
    spots.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    const kinds = ['apples', 'cheese', 'bread'].filter(k => has[k]); if (!kinds.length) kinds.push('grain');
    const n = [2, 5, 9, 13, 16][lvl] || 0;
    const pickSpot = (q) => (q * 7 + 3) % 16;
    const used = new Set(); const chosen = [];
    for (let q = 0; q < n; q++) { let s2 = pickSpot(q); while (used.has(s2)) s2 = (s2 + 1) % 16; used.add(s2); chosen.push(s2); }
    chosen.sort((a, b) => (spots[a][0] + spots[a][1]) - (spots[b][0] + spots[b][1]));
    chosen.forEach((si, q) => {
      const [x, y] = spots[si], kind = kinds[q % kinds.length];
      if (kind === 'apples') { // crate heaped with apples
        plainBox(g, x - 0.2, y - 0.2, 5, 0.4, 0.4, 7, '#8a6238');
        const p = proj(x, y, 12); g.fillStyle = '#7a3a24'; g.beginPath(); g.ellipse(p[0], p[1], 10, 5, 0, 0, 7); g.fill();
        for (let a = 0; a < 9; a++) { g.fillStyle = a % 3 ? (a % 2 ? '#9a4128' : '#a8582f') : '#7a8a3c'; g.beginPath(); g.arc(p[0] + Math.cos(a * 2.4) * 6, p[1] - 1 + Math.sin(a * 2.4) * 3, 1.8, 0, 7); g.fill(); }
      } else if (kind === 'cheese') { // stacked wheels
        for (let k = 0; k < 3; k++) { cylinder(g, x, y, 5 + k * 4, 0.2, 4, 'plain', false); const c = proj(x, y, 9 + k * 4); g.fillStyle = '#c8a660'; g.beginPath(); g.ellipse(c[0], c[1], 9, 4.5, 0, 0, 7); g.fill(); g.strokeStyle = '#8a6a32'; g.lineWidth = 0.7; g.stroke(); }
      } else { // grain / flour sacks with bread on top
        const p0 = proj(x, y, 5);
        for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4]]) { g.fillStyle = '#bba77e'; g.beginPath(); g.ellipse(p0[0] + dx, p0[1] + dy - 5, 5, 6, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(80,60,30,0.5)'; g.lineWidth = 0.7; g.stroke(); }
        if (kind === 'bread') for (let k = 0; k < 3; k++) { g.fillStyle = '#b87a3a'; g.beginPath(); g.ellipse(p0[0] - 3 + k * 3, p0[1] - 14 - k, 3.2, 2, 0, 0, 7); g.fill(); }
      }
    });
    if (has.bread || lvl >= 2) for (let k = 0; k < Math.min(8, lvl * 2 + 1); k++) { const q = proj(0.45 + k * 0.28, 0.36, 23.5); g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(q[0], q[1] - 1.5, 3.4, 2, 0, 0, 7); g.fill(); }
    // low front walls you can see over
    box(g, 0.18, 2.72, 5, 2.66, 0.12, 9, 'wood');
    box(g, 2.72, 0.18, 5, 0.12, 2.54, 9, 'wood');
    // corner posts and rafters of the open frame
    for (const [x, y] of [[0.1, 2.7], [2.7, 2.7], [2.7, 0.1]]) plainBox(g, x, y, 5, 0.16, 0.16, 34, '#5f4229');
    plainBox(g, 0.1, 2.72, 37, 2.76, 0.14, 3, '#6a4a2c');
    plainBox(g, 2.72, 0.1, 37, 0.14, 2.76, 3, '#6a4a2c');
    for (const u of [0.75, 1.45, 2.15]) { line3(g, [u, 0.18, 39], [u, 2.8, 40], '#4f3520', 2.2); }
    // a thatched lean-to over the back corner
    // thatched lean-to strips along the two back walls
    for (const S of [(u, t) => [0.0 + 0.55 * t, 0.0 + 2.98 * u, 44 - 9 * t], (u, t) => [0.0 + 2.98 * u, 0.0 + 0.55 * t, 44 - 9 * t]]) {
      poly(g, [S(0, 0), S(1, 0), S(1, 1), S(0, 1)], shade(ROOF.thatch.base, 0.95), 'rgba(40,25,10,0.5)', 1);
      roofTex(g, S, ROOF.thatch.tex, ROOF.thatch.base, 0.95);
      line3(g, S(0, 1), S(1, 1), shade(ROOF.thatch.base, 0.6), 2);
    }
    // step up to the floor
    plainBox(g, 1.15, 2.86, 0, 0.6, 0.14, 2.5, '#7a5634');
  } },
  woodcutter: { extra: 50, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 16);
    for (let i = 0; i < 25; i++) { const p = proj(0.8 + AR() * 1.0, 1.1 + AR() * 0.8, 0); g.fillStyle = '#d8b880'; g.fillRect(p[0], p[1], 2, 1); }
    box(g, 0.2, 0.2, 0, 1.0, 0.9, 18, 'wood');
    doorOn(g, faceL(0.2, 0.2, 0, 1.0, 0.9), 0.35, 0.3, 11);
    poly(g, [[0.12, 0.12, 30], [1.3, 0.12, 30], [1.3, 1.2, 18], [0.12, 1.2, 18]], shade(ROOF.plank.base, 1.0), 'rgba(20,10,5,0.5)');
    poly(g, [[1.3, 0.12, 30], [1.3, 1.2, 18], [1.3, 1.2, 16], [1.3, 0.12, 28]], shade(ROOF.plank.base, 0.6));
    for (let k = 0; k < 8; k++) line3(g, [0.12 + k * 0.15, 0.12, 30], [0.12 + k * 0.15, 1.2, 18], 'rgba(30,15,5,0.35)', 0.7);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) hLog(g, 1.45 + k * 0.12 + r * 0.06, 0.35, 0.95, 2.5 + r * 4.5, 2.3);
    plainBox(g, 0.5, 1.45, 0, 0.6, 0.12, 6, '#6a4a2c');
    cylinder(g, 1.35, 1.5, 0, 0.12, 5, '#7a5634', false);
    line3(g, [1.35, 1.5, 5], [1.45, 1.55, 12], '#5a3a20', 1.5);
  } },
  quarry: { extra: 60, draw(g) {
    ground(g, 0, 0, 3, 3, '#8f8a80', 22);
    poly(g, [[0.4, 0.4, -14], [2.7, 0.4, -14], [2.7, 2.7, -14], [0.4, 2.7, -14]], '#6d6a63');
    face(g, (u, v) => [0.4 + u, 0.4, -14 + v], 2.3, 14, 'grey', 0.8);
    face(g, (u, v) => [0.4, 0.4 + u, -14 + v], 2.3, 14, 'grey', 0.62);
    for (let i = 0; i < 7; i++) { const x = 0.7 + AR() * 1.6, y = 0.7 + AR() * 1.6; plainBox(g, x, y, -14, 0.28, 0.22, 6, '#b5b0a5'); }
    for (const [x, y, z] of [[2.0, 2.75, 0], [2.3, 2.75, 0], [2.15, 2.75, 6]]) plainBox(g, x, y, z, 0.28, 0.22, 6, '#c0bbb0');
    line3(g, [0.2, 0.3, 0], [0.75, 0.8, 46], '#5f4229', 2.5);
    line3(g, [0.3, 1.4, 0], [0.75, 0.8, 46], '#5f4229', 2.5);
    line3(g, [0.75, 0.8, 46], [1.7, 1.4, 34], '#5f4229', 2.2);
    line3(g, [1.7, 1.4, 34], [1.7, 1.4, 6], '#2a2a2a', 0.7);
    plainBox(g, 1.6, 1.3, -2, 0.22, 0.2, 7, '#c0bbb0');
  } },
  ironmine: { extra: 70, draw(g) {
    ground(g, 0, 0, 2, 2, '#7d5642', 20);
    poly(g, [[0.55, 0.55, 0], [1.15, 0.55, 0], [1.15, 1.15, 0], [0.55, 1.15, 0]], '#1c1612');
    box(g, 1.35, 0.1, 0, 0.55, 0.6, 13, 'wood');
    gable(g, 1.35, 0.1, 13, 0.55, 0.6, 10, 'y', 'plank', 0.06, 'wood');
    for (const [x, y] of [[0.5, 0.5], [1.2, 0.5], [0.5, 1.2], [1.2, 1.2]]) line3(g, [x, y, 0], [0.85, 0.85, 46], '#5a3d22', 2.4);
    const h = proj(0.85, 0.85, 46);
    g.strokeStyle = '#3a2a1c'; g.lineWidth = 1.6; g.beginPath(); g.arc(h[0], h[1], 7, 0, 7); g.stroke();
    for (let a = 0; a < 6.28; a += 1.05) { g.beginPath(); g.moveTo(h[0], h[1]); g.lineTo(h[0] + Math.cos(a) * 7, h[1] + Math.sin(a) * 7); g.stroke(); }
    line3(g, [0.85, 0.85, 40], [0.85, 0.85, 8], '#222', 0.7);
    for (let i = 0; i < 26; i++) { const p = proj(1.3 + AR() * 0.5, 1.35 + AR() * 0.5, 0); g.fillStyle = shade('#8a4a32', 0.6 + AR() * 0.6); g.beginPath(); g.arc(p[0], p[1] - AR() * 6, 1.8 + AR() * 1.5, 0, 7); g.fill(); }
    cylinder(g, 0.3, 1.7, 0, 0.16, 12, 'brick');
    smokeAt(0.3, 1.7, 14);
  } },
  orchard: { extra: 50, draw(g, stage) {
    ground(g, 0, 0, 3, 3, '#5e8f37', 20);
    box(g, 0.1, 0.1, 0, 0.75, 0.65, 13, 'wood');
    doorOn(g, faceL(0.1, 0.1, 0, 0.75, 0.65), 0.25, 0.22, 9);
    gable(g, 0.1, 0.1, 13, 0.75, 0.65, 12, 'x', 'thatch', 0.07, 'wood');
    const fruit = [0, 3, 8, 16][stage || 0];
    const trees = [[1.5, 0.6], [2.5, 0.7], [0.7, 1.6], [1.75, 1.7], [2.6, 1.85], [1.1, 2.55], [2.1, 2.65]];
    trees.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const t of trees) appleTree(g, t[0], t[1], fruit, 0.9);
    fence(g, [[3, 0.2], [3, 3], [0.2, 3]]);
  } },
  peachorchard: { extra: 50, draw(g, stage) {
    ground(g, 0, 0, 3, 3, '#679a3c', 20);
    box(g, 2.15, 0.1, 0, 0.7, 0.62, 12, 'timber');
    doorOn(g, faceL(2.15, 0.1, 0, 0.7, 0.62), 0.25, 0.22, 9);
    gable(g, 2.15, 0.1, 12, 0.7, 0.62, 11, 'y', 'shingle', 0.07, 'timber');
    const fruit = [0, 4, 10, 18][stage || 0];
    const trees = [[0.6, 0.6], [1.55, 0.55], [0.55, 1.5], [1.5, 1.5], [2.45, 1.45], [0.6, 2.45], [1.55, 2.45], [2.5, 2.45]];
    trees.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const t of trees) appleTree(g, t[0], t[1], fruit, 0.82, true);
    if ((stage || 0) >= 2) { // baskets of picked peaches
      for (const [x, y] of [[2.3, 0.95], [2.62, 1.0]]) { plainBox(g, x, y, 0, 0.2, 0.18, 4, '#8a6236'); const q = proj(x + 0.1, y + 0.09, 4); for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#f0a05a' : '#e8704a'; g.beginPath(); g.arc(q[0] - 2.5 + i * 1.7, q[1] - 1 - (i % 2), 1.6, 0, 7); g.fill(); } }
    }
    fence(g, [[3, 0.2], [3, 3], [0.2, 3]]);
  } },
  piekitchen: { extra: 64, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.2, 1.05, 18, 'timber');
    doorOn(g, faceL(0.2, 0.2, 0, 1.2, 1.05), 0.4, 0.26, 12);
    windowOn(g, faceR(0.2, 0.2, 0, 1.2, 1.05), 0.35, 8, 0.25, 7, true);
    windowOn(g, faceL(0.2, 0.2, 0, 1.2, 1.05), 0.78, 8, 0.16, 6, true);
    gable(g, 0.2, 0.2, 18, 1.2, 1.05, 17, 'x', 'thatch', 0.08, 'timber', () => chimney(g, 1.15, 0.45, 22, 16));
    // brick bread oven out front
    const p = proj(1.62, 0.65, 0);
    g.fillStyle = '#9a5a3e'; g.beginPath(); g.ellipse(p[0], p[1] - 2, 11, 7, 0, Math.PI, 0); g.lineTo(p[0] + 11, p[1]); g.ellipse(p[0], p[1], 11, 5, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#b06a48'; g.beginPath(); g.ellipse(p[0] - 2, p[1] - 5, 5, 2.5, 0, 0, 7); g.fill();
    g.fillStyle = '#e08a3a'; g.beginPath(); g.ellipse(p[0] - 3, p[1] - 1, 3, 2.6, 0, Math.PI, 0); g.fill();
    SPR.lights.push([p[0] - 3, p[1] - 2]);
    smokeAt(1.62, 0.65, 10);
    // cooling table with pies, a basket of apples and one of peaches
    plainBox(g, 0.45, 1.45, 0, 0.85, 0.32, 7, '#7a5634');
    for (let i = 0; i < 4; i++) {
      const q = proj(0.58 + i * 0.2, 1.61, 7);
      g.fillStyle = '#b8743a'; g.beginPath(); g.ellipse(q[0], q[1], 3.6, 1.9, 0, 0, 7); g.fill();
      g.fillStyle = i % 2 ? '#e2a050' : '#d8a868'; g.beginPath(); g.ellipse(q[0], q[1] - 0.8, 2.9, 1.4, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(120,70,30,0.8)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(q[0] - 2, q[1] - 0.8); g.lineTo(q[0] + 2, q[1] - 0.8); g.moveTo(q[0], q[1] - 2); g.lineTo(q[0], q[1] + 0.4); g.stroke();
    }
    for (const [x, col] of [[1.45, '#c63a2a'], [1.7, '#f0a05a']]) { plainBox(g, x, 1.55, 0, 0.2, 0.18, 4, '#8a6236'); const q = proj(x + 0.1, 1.64, 4); g.fillStyle = col; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(q[0] - 2 + i * 2, q[1] - 1.2, 1.6, 0, 7); g.fill(); } }
  } },
  veggarden: { extra: 26, draw(g, stage) {
    stage = stage || 0;
    ground(g, 0, 0, 2, 2, '#7a5b39', 10);
    for (let y = 0.25; y < 1.9; y += 0.3) line3(g, [0.15, y, 0], [1.85, y, 0], 'rgba(60,40,20,0.45)', 2.2);
    const sz = [0.6, 1.5, 2.4, 3.2][stage];
    let row = 0;
    for (let y = 0.25; y < 1.9; y += 0.3, row++) {
      for (let x = 0.25; x < 1.85; x += 0.22) {
        const p = proj(x + AR() * 0.04, y, 0), kind = row % 3;
        if (kind === 0) { // cabbages
          g.fillStyle = shade('#6f9a3a', 0.8 + AR() * 0.3); g.beginPath(); g.arc(p[0], p[1] - sz * 0.7, sz * 1.1, 0, 7); g.fill();
          g.fillStyle = 'rgba(220,240,170,0.35)'; g.beginPath(); g.arc(p[0] - sz * 0.3, p[1] - sz, sz * 0.45, 0, 7); g.fill();
        } else if (kind === 1) { // carrots: feathery tops, orange shoulders when ripe
          g.strokeStyle = shade('#5a8a2a', 0.8 + AR() * 0.3); g.lineWidth = 0.8;
          for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + k * sz * 0.6, p[1] - sz * 1.6); g.stroke(); }
          if (stage >= 3) { g.fillStyle = '#e07a2a'; g.beginPath(); g.arc(p[0], p[1], 1, 0, 7); g.fill(); }
        } else { // leeks
          g.strokeStyle = '#d8e0b0'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] - sz * 0.8); g.stroke();
          g.strokeStyle = '#4f7a3a'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(p[0], p[1] - sz * 0.8); g.lineTo(p[0] - sz * 0.5, p[1] - sz * 1.9); g.moveTo(p[0], p[1] - sz * 0.8); g.lineTo(p[0] + sz * 0.5, p[1] - sz * 1.8); g.stroke();
        }
      }
    }
    // wheelbarrow and a basket of the harvest
    plainBox(g, 1.55, 1.75, 2, 0.28, 0.18, 4, '#7a5634');
    const wb = proj(1.5, 1.84, 1.5); g.fillStyle = '#3a2a1c'; g.beginPath(); g.arc(wb[0], wb[1], 1.6, 0, 7); g.fill();
    fence(g, [[2, 0.05], [2, 2], [0.05, 2]]);
  } },
  apiary: { extra: 30, draw(g, stage) {
    stage = stage || 0;
    ground(g, 0, 0, 2, 2, '#6a9a3c', 18);
    for (let i = 0; i < 40; i++) { const p = proj(0.1 + AR() * 1.8, 0.1 + AR() * 1.8, 0); g.fillStyle = ['#e8d050', '#d870a0', '#f0f0e0', '#a070d0'][i % 4]; g.beginPath(); g.arc(p[0], p[1] - 0.5, 0.9, 0, 7); g.fill(); }
    const hives = [[0.45, 0.45], [1.1, 0.4], [0.4, 1.1], [1.05, 1.05], [1.6, 0.75], [0.75, 1.6], [1.55, 1.5]];
    hives.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of hives) {
      plainBox(g, x - 0.14, y - 0.14, 0, 0.28, 0.28, 4, '#6a4a2c');
      const p = proj(x, y, 4);
      for (let k = 0; k < 5; k++) { // coiled straw skep
        const r = 6.2 - k * 1.1, yy = p[1] - k * 2.1;
        g.fillStyle = shade('#c8a050', 0.8 + k * 0.07); g.beginPath(); g.ellipse(p[0], yy, r, r * 0.55 + 1.2, 0, Math.PI, 0); g.lineTo(p[0] + r, yy + 1); g.ellipse(p[0], yy + 1, r, r * 0.4, 0, 0, Math.PI); g.fill();
        g.strokeStyle = 'rgba(110,80,30,0.55)'; g.lineWidth = 0.5; g.beginPath(); g.ellipse(p[0], yy + 1, r, r * 0.4, 0, 0.1, Math.PI - 0.1); g.stroke();
      }
      g.fillStyle = '#2a1c10'; g.beginPath(); g.ellipse(p[0] - 1.5, p[1] - 0.5, 1.4, 0.9, 0, 0, 7); g.fill();
      if (stage >= 1) for (let k = 0; k < stage * 2; k++) { g.fillStyle = '#2a2010'; g.fillRect(p[0] - 6 + AR() * 12, p[1] - 14 + AR() * 10, 0.9, 0.9); }
    }
    if (stage >= 3) for (const [x, y] of [[1.75, 1.85], [1.9, 1.7]]) { const q = proj(x, y, 0); g.fillStyle = '#9a6a3a'; g.beginPath(); g.ellipse(q[0], q[1] - 3, 2.4, 3.2, 0, 0, 7); g.fill(); g.fillStyle = '#e8b030'; g.fillRect(q[0] - 1.6, q[1] - 6.5, 3.2, 1.2); }
  } },
  herbgarden: { extra: 26, draw(g, stage) {
    stage = stage || 0;
    ground(g, 0, 0, 2, 2, '#7a6a48', 14);
    const beds = [[0.15, 0.15], [1.05, 0.15], [0.15, 1.05], [1.05, 1.05]];
    beds.forEach(([x, y], n) => {
      plainBox(g, x, y, 0, 0.8, 0.8, 3, '#6a4a2c');
      poly(g, [[x + 0.06, y + 0.06, 3], [x + 0.74, y + 0.06, 3], [x + 0.74, y + 0.74, 3], [x + 0.06, y + 0.74, 3]], '#5a4028');
      const col = ['#5a8a4a', '#7a9a6a', '#4a7a3a', '#8aa070'][n], fl = ['#a070d0', '#f0f0e0', '#e8d050', '#d870a0'][n];
      for (let i = 0; i < 7; i++) {
        const p = proj(x + 0.15 + AR() * 0.5, y + 0.15 + AR() * 0.5, 3), r = 1 + stage * 0.9;
        g.fillStyle = shade(col, 0.8 + AR() * 0.4); g.beginPath(); g.arc(p[0], p[1] - r * 0.6, r, 0, 7); g.fill();
        if (stage >= 2) { g.fillStyle = fl; g.beginPath(); g.arc(p[0] + AR() * 2 - 1, p[1] - r * 1.4, 0.8, 0, 7); g.fill(); }
      }
    });
    plainBox(g, 0.95, 0.2, 0, 0.12, 0.7, 4, '#b0a998');
  } },
  pigfarm: { extra: 40, draw(g) {
    ground(g, 0, 0, 3, 3, '#7a5b39', 10);
    for (let i = 0; i < 6; i++) { const p = proj(0.8 + AR() * 2, 0.9 + AR() * 1.9, 0); g.fillStyle = 'rgba(70,48,28,0.5)'; g.beginPath(); g.ellipse(p[0], p[1], 7 + AR() * 6, 3 + AR() * 2, 0, 0, 7); g.fill(); }
    box(g, 0.12, 0.12, 0, 0.95, 0.75, 11, 'wood');
    doorOn(g, faceL(0.12, 0.12, 0, 0.95, 0.75), 0.35, 0.3, 8, '#3a2412');
    gable(g, 0.12, 0.12, 11, 0.95, 0.75, 9, 'x', 'plank', 0.07, 'wood');
    plainBox(g, 1.5, 0.3, 0, 0.9, 0.2, 3, '#6a4a2c');
    poly(g, [[1.55, 0.34, 3], [2.35, 0.34, 3], [2.35, 0.46, 3], [1.55, 0.46, 3]], '#8a7a4a');
    plainBox(g, 0.3, 1.2, 0, 0.35, 0.35, 5, '#c8a858');
    fence(g, [[1.3, 0.05], [2.95, 0.05], [2.95, 2.95], [0.05, 2.95], [0.05, 1.05]]);
  } },
  sheepfarm: { extra: 46, draw(g) {
    ground(g, 0, 0, 3, 3, '#6a9a3c', 20);
    box(g, 0.12, 0.12, 0, 1.0, 0.8, 13, 'timber');
    doorOn(g, faceL(0.12, 0.12, 0, 1.0, 0.8), 0.35, 0.3, 9, '#3a2412');
    gable(g, 0.12, 0.12, 13, 1.0, 0.8, 12, 'y', 'thatch', 0.08, 'timber');
    for (const [x, y] of [[1.45, 0.35], [1.75, 0.3], [1.6, 0.55]]) { const p = proj(x, y, 0); g.fillStyle = '#d8c070'; g.beginPath(); g.ellipse(p[0], p[1] - 3, 6, 4, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(140,110,40,0.6)'; g.lineWidth = 0.6; g.stroke(); }
    for (const [x, y] of [[0.4, 1.3], [0.6, 1.4]]) sack(g, x, y, '#efe8dc');
    fence(g, [[1.3, 0.05], [2.95, 0.05], [2.95, 2.95], [0.05, 2.95], [0.05, 1.05]]);
  } },
  fishinghut: { extra: 50, draw(g) {
    ground(g, 0, 0, 2, 2, '#9a8a60', 12);
    box(g, 0.2, 0.2, 0, 1.0, 0.85, 13, 'wood');
    doorOn(g, faceL(0.2, 0.2, 0, 1.0, 0.85), 0.35, 0.28, 9, '#3a2412');
    windowOn(g, faceR(0.2, 0.2, 0, 1.0, 0.85), 0.3, 6, 0.22, 5, true);
    gable(g, 0.2, 0.2, 13, 1.0, 0.85, 12, 'y', 'thatch', 0.08, 'wood');
    // drying rack hung with fish
    line3(g, [1.4, 0.4, 0], [1.4, 0.4, 13], '#5a3d22', 1.4); line3(g, [1.4, 1.3, 0], [1.4, 1.3, 13], '#5a3d22', 1.4); line3(g, [1.4, 0.4, 12], [1.4, 1.3, 12], '#5a3d22', 1.2);
    for (let k = 0; k < 5; k++) { const p = proj(1.4, 0.5 + k * 0.17, 12); g.fillStyle = k % 2 ? '#9aa8b0' : '#b8c0c4'; g.beginPath(); g.ellipse(p[0], p[1] + 3.5, 1.1, 3, 0, 0, 7); g.fill(); g.fillStyle = '#6a7880'; g.beginPath(); g.moveTo(p[0] - 1.5, p[1] + 7.5); g.lineTo(p[0] + 1.5, p[1] + 7.5); g.lineTo(p[0], p[1] + 5.8); g.fill(); }
    // upturned boat
    const b0 = proj(0.55, 1.6, 0), b1 = proj(1.35, 1.6, 0);
    g.fillStyle = '#5a3d22'; g.beginPath(); g.moveTo(b0[0], b0[1]); g.quadraticCurveTo((b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2 - 9, b1[0], b1[1]); g.closePath(); g.fill();
    g.strokeStyle = '#3a2814'; g.lineWidth = 0.6; g.stroke();
    // a coil of net
    const n = proj(1.75, 1.75, 0); g.strokeStyle = 'rgba(200,190,160,0.8)'; g.lineWidth = 0.5; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(n[0], n[1] - 1 - k * 0.6, 4 - k * 0.6, 2 - k * 0.3, 0, 0, 7); g.stroke(); }
  } },
  ciderpress: { extra: 58, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.15, 0.15, 0, 1.1, 1.0, 17, 'timber');
    doorOn(g, faceL(0.15, 0.15, 0, 1.1, 1.0), 0.4, 0.3, 11);
    windowOn(g, faceR(0.15, 0.15, 0, 1.1, 1.0), 0.35, 7, 0.22, 6, true);
    gable(g, 0.15, 0.15, 17, 1.1, 1.0, 16, 'x', 'shingle', 0.08, 'timber');
    // the great screw press: two posts, a beam, a screw and a slatted tub
    line3(g, [1.45, 1.05, 0], [1.45, 1.05, 20], '#4a3220', 2.2); line3(g, [1.85, 1.05, 0], [1.85, 1.05, 20], '#4a3220', 2.2);
    plainBox(g, 1.38, 1.0, 18, 0.55, 0.12, 3, '#5a3d22');
    line3(g, [1.65, 1.06, 18], [1.65, 1.06, 9], '#8a7a62', 1.6);
    cylinder(g, 1.65, 1.06, 0, 0.17, 8, 'wood', 'planks');
    const t = proj(1.65, 1.06, 8); g.fillStyle = '#c8322a'; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(t[0] - 3 + k * 1.5, t[1] - 0.5, 1.2, 0, 7); g.fill(); }
    barrel(g, 0.45, 1.5); barrel(g, 0.7, 1.6); barrel(g, 0.58, 1.48, 9);
    plainBox(g, 1.2, 1.6, 0, 0.28, 0.22, 4, '#7a5634'); const c = proj(1.34, 1.71, 4); g.fillStyle = '#c63a2a'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(c[0] - 2.4 + k * 1.6, c[1] - 1, 1.3, 0, 7); g.fill(); }
  } },
  butcher: { extra: 58, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.15, 1.0, 18, 'timber');
    doorOn(g, faceL(0.2, 0.2, 0, 1.15, 1.0), 0.25, 0.28, 12);
    gable(g, 0.2, 0.2, 18, 1.15, 1.0, 16, 'y', 'shingle', 0.08, 'timber', () => chimney(g, 0.4, 0.4, 20, 14));
    // striped awning over the counter, hams and sausages hanging from it
    const FL = faceL(0.2, 0.2, 0, 1.15, 1.0);
    for (let k = 0; k < 6; k++) { const u0 = 0.6 + k * 0.09; poly(g, [[0.2 + u0, 1.2, 13], [0.29 + u0, 1.2, 13], [0.29 + u0, 1.45, 9], [0.2 + u0, 1.45, 9]], k % 2 ? '#e8e0d0' : '#a82a24'); }
    plainBox(g, 0.85, 1.2, 0, 0.5, 0.18, 6, '#6a4a2c');
    for (let k = 0; k < 3; k++) { const p = proj(0.9 + k * 0.16, 1.42, 9); g.strokeStyle = '#3a2a1c'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] + 2); g.stroke(); g.fillStyle = k === 1 ? '#a8584a' : '#b86a4a'; g.beginPath(); g.ellipse(p[0], p[1] + 4, 1.6, 2.4, 0, 0, 7); g.fill(); }
    const sp = proj(1.32, 1.42, 9); g.strokeStyle = '#8a3a2a'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(sp[0] - 2, sp[1] + 1); g.quadraticCurveTo(sp[0], sp[1] + 5, sp[0] + 2, sp[1] + 1); g.stroke();
    cylinder(g, 1.65, 1.55, 0, 0.12, 6, 'wood', 'planks');
    const a = proj(1.65, 1.55, 6); g.strokeStyle = '#9a9a9a'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(a[0] - 1, a[1]); g.lineTo(a[0] + 3, a[1] - 3); g.stroke();
  } },
  feasthall: { extra: 80, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7a52', 14);
    box(g, 0.25, 0.4, 0, 2.5, 1.5, 12, 'stone');
    box(g, 0.25, 0.4, 12, 2.5, 1.5, 12, 'timber');
    const FL0 = faceL(0.25, 0.4, 0, 2.5, 1.5), FL1 = faceL(0.25, 0.4, 12, 2.5, 1.5), FR1 = faceR(0.25, 0.4, 12, 2.5, 1.5);
    doorOn(g, FL0, 1.05, 0.4, 10, '#4a2a14');
    for (const u of [0.25, 0.65, 1.65, 2.05]) windowOn(g, FL1, u, 3, 0.2, 6, true, true);
    windowOn(g, FR1, 0.55, 3, 0.3, 6, true, true);
    gable(g, 0.25, 0.4, 24, 2.5, 1.5, 22, 'x', 'shingle', 0.1, 'timber', () => { chimney(g, 0.6, 0.6, 26, 18); chimney(g, 2.3, 0.6, 26, 18); });
    // hanging banners either side of the door
    for (const u of [0.85, 1.6]) { const a = FL1(u, 11), b = FL1(u + 0.14, 11); poly(g, [a, b, FL1(u + 0.14, 0), FL1(u + 0.07, -2), FL1(u, 0)], u < 1 ? '#8a2a24' : '#2a4a8a'); poly(g, [FL1(u + 0.04, 7), FL1(u + 0.1, 7), FL1(u + 0.1, 4), FL1(u + 0.04, 4)], '#e8c860'); }
    // a trestle table outside with pies and a roast
    plainBox(g, 0.6, 2.25, 0, 1.6, 0.3, 6, '#7a5634');
    for (let k = 0; k < 6; k++) { const q = proj(0.75 + k * 0.25, 2.4, 6); g.fillStyle = ['#d8a868', '#b8743a', '#e8b030', '#c08a45'][k % 4]; g.beginPath(); g.ellipse(q[0], q[1] - 0.8, 2.6, 1.5, 0, 0, 7); g.fill(); }
    barrel(g, 2.45, 2.3); barrel(g, 2.65, 2.45);
  } },
  potter: { extra: 50, draw(g) {
    ground(g, 0, 0, 2, 2, '#9a7a5a', 12);
    box(g, 0.15, 0.15, 0, 0.9, 0.8, 13, 'wood');
    doorOn(g, faceL(0.15, 0.15, 0, 0.9, 0.8), 0.3, 0.28, 9);
    gable(g, 0.15, 0.15, 13, 0.9, 0.8, 10, 'x', 'plank', 0.07, 'wood');
    // beehive kiln of brick
    cylinder(g, 1.45, 0.75, 0, 0.38, 10, 'brick');
    const k = proj(1.45, 0.75, 10); g.fillStyle = shade(MAT.brick.base, 0.95); g.beginPath(); g.ellipse(k[0], k[1], 0.38 * HW * 1.4142, 0.38 * HH * 1.4142 + 8, 0, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.ellipse(k[0] - 4, k[1] - 5, 5, 3, 0, 0, 7); g.fill();
    const m = proj(1.45, 1.13, 3); g.fillStyle = '#2a1a10'; g.beginPath(); g.ellipse(m[0], m[1], 3, 3.4, 0, Math.PI, 0); g.fill(); g.fillStyle = '#e08a3a'; g.beginPath(); g.ellipse(m[0], m[1], 2, 1.6, 0, Math.PI, 0); g.fill();
    SPR.lights.push([m[0], m[1] - 1]); smokeAt(1.45, 0.75, 22);
    // rows of finished pots
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { const q = proj(0.35 + i * 0.22, 1.35 + r * 0.25, 0); const col = ['#b8683a', '#a85a32', '#c87a4a'][(i + r) % 3]; g.fillStyle = col; g.beginPath(); g.ellipse(q[0], q[1] - 3.2, 2.4, 3, 0, 0, 7); g.fill(); g.fillStyle = shade(col, 0.7); g.fillRect(q[0] - 1.2, q[1] - 7.4, 2.4, 1.4); }
  } },
  candlemaker: { extra: 54, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.1, 1.0, 16, 'timber');
    const FL = faceL(0.2, 0.2, 0, 1.1, 1.0);
    doorOn(g, FL, 0.25, 0.28, 11);
    windowOn(g, FL, 0.7, 6, 0.25, 6, true); windowOn(g, faceR(0.2, 0.2, 0, 1.1, 1.0), 0.4, 6, 0.25, 6, true);
    gable(g, 0.2, 0.2, 16, 1.1, 1.0, 15, 'y', 'thatch', 0.08, 'timber', () => chimney(g, 0.95, 0.4, 18, 12));
    // a rack of dipped candles drying
    line3(g, [1.5, 0.6, 0], [1.5, 0.6, 12], '#5a3d22', 1.3); line3(g, [1.5, 1.4, 0], [1.5, 1.4, 12], '#5a3d22', 1.3); line3(g, [1.5, 0.6, 11.5], [1.5, 1.4, 11.5], '#5a3d22', 1);
    for (let k = 0; k < 8; k++) { const p = proj(1.5, 0.68 + k * 0.095, 11.5); g.fillStyle = '#f2ead0'; g.fillRect(p[0] - 0.5, p[1] + 0.5, 1.1, 4.5); }
    // a straw skep for the wax
    const s = proj(0.5, 1.55, 0); for (let k = 0; k < 4; k++) { const r = 4.5 - k; g.fillStyle = shade('#c8a050', 0.85 + k * 0.06); g.beginPath(); g.ellipse(s[0], s[1] - 1 - k * 1.6, r, r * 0.55 + 1, 0, 0, 7); g.fill(); }
    sack(g, 1.0, 1.6, '#e8d890');
  } },
  tannery: { extra: 40, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 12);
    box(g, 0.15, 0.15, 0, 0.95, 0.8, 12, 'wood');
    doorOn(g, faceL(0.15, 0.15, 0, 0.95, 0.8), 0.3, 0.28, 8, '#3a2412');
    gable(g, 0.15, 0.15, 12, 0.95, 0.8, 9, 'x', 'plank', 0.07, 'wood');
    // soaking vats
    for (const [x, y, c] of [[1.4, 0.45, '#6a5030'], [1.75, 0.75, '#8a7040'], [1.4, 1.05, '#5a4a3a']]) { cylinder(g, x, y, 0, 0.16, 6, 'wood', 'planks'); const t = proj(x, y, 6); g.fillStyle = c; g.beginPath(); g.ellipse(t[0], t[1], 0.13 * HW * 1.4142, 0.13 * HH * 1.4142, 0, 0, 7); g.fill(); }
    // hides stretched on frames
    for (const x of [0.35, 0.85]) {
      line3(g, [x, 1.55, 0], [x, 1.55, 12], '#4a3220', 1.1); line3(g, [x + 0.4, 1.55, 0], [x + 0.4, 1.55, 12], '#4a3220', 1.1);
      poly(g, [[x + 0.05, 1.55, 11], [x + 0.35, 1.55, 11.5], [x + 0.37, 1.55, 3], [x + 0.2, 1.55, 1.5], [x + 0.04, 1.55, 3]], x < 0.5 ? '#a87a4a' : '#8a5a32');
    }
  } },
  weaver: { extra: 56, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.15, 0.15, 0, 1.15, 1.0, 17, 'timber');
    doorOn(g, faceL(0.15, 0.15, 0, 1.15, 1.0), 0.3, 0.28, 11);
    windowOn(g, faceR(0.15, 0.15, 0, 1.15, 1.0), 0.35, 7, 0.3, 6, true);
    gable(g, 0.15, 0.15, 17, 1.15, 1.0, 15, 'x', 'shingle', 0.08, 'timber');
    // a lean-to over the great loom
    line3(g, [1.4, 1.15, 0], [1.4, 1.15, 13], '#5a3d22', 1.4); line3(g, [1.9, 1.15, 0], [1.9, 1.15, 13], '#5a3d22', 1.4);
    poly(g, [[1.3, 0.15, 17], [1.95, 0.15, 13], [1.95, 1.2, 13], [1.3, 1.2, 17]], shade(ROOF.plank.base, 1.05));
    plainBox(g, 1.45, 0.55, 0, 0.4, 0.5, 9, '#6a4a2c');
    for (let k = 0; k < 6; k++) line3(g, [1.47, 0.6 + k * 0.08, 9], [1.47, 0.6 + k * 0.08, 1], 'rgba(240,230,210,0.85)', 0.5);
    poly(g, [[1.46, 0.6, 6], [1.46, 1.0, 6], [1.46, 1.0, 2], [1.46, 0.6, 2]], '#7a3a5a');
    // bolts of dyed cloth
    for (const [x, c] of [[0.4, '#8a2a2a'], [0.62, '#2a4a8a'], [0.84, '#d8c890']]) { const p = proj(x, 1.55, 0); g.fillStyle = c; g.beginPath(); g.ellipse(p[0], p[1] - 2.5, 3.2, 2.5, 0, 0, 7); g.fill(); g.fillStyle = shade(c, 1.3); g.beginPath(); g.ellipse(p[0] - 1.5, p[1] - 3, 1.2, 1.4, 0, 0, 7); g.fill(); }
  } },
  tailor: { extra: 58, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.1, 1.05, 18, 'plaster');
    const FL = faceL(0.2, 0.2, 0, 1.1, 1.05);
    doorOn(g, FL, 0.25, 0.28, 12, '#2a3a5a');
    windowOn(g, FL, 0.72, 6, 0.26, 7, true); windowOn(g, faceR(0.2, 0.2, 0, 1.1, 1.05), 0.4, 7, 0.26, 7, true);
    gable(g, 0.2, 0.2, 18, 1.1, 1.05, 16, 'y', 'slate', 0.08, 'plaster');
    for (let k = 0; k < 5; k++) { const u0 = 0.62 + k * 0.1; poly(g, [[0.2 + u0, 1.25, 13], [0.3 + u0, 1.25, 13], [0.3 + u0, 1.5, 10], [0.2 + u0, 1.5, 10]], k % 2 ? '#e8e0d0' : '#2a4a8a'); }
    // a rail of fine garments
    line3(g, [1.5, 1.6, 0], [1.5, 1.6, 12], '#5a3d22', 1.1); line3(g, [1.9, 1.6, 0], [1.9, 1.6, 12], '#5a3d22', 1.1); line3(g, [1.5, 1.6, 12], [1.9, 1.6, 12], '#5a3d22', 0.9);
    ['#9a2a2a', '#2a6a3a', '#7a2a6a', '#b07a1a'].forEach((c, k) => { const p = proj(1.56 + k * 0.1, 1.6, 12); g.fillStyle = c; g.beginPath(); g.moveTo(p[0] - 1.5, p[1] + 1); g.lineTo(p[0] + 1.5, p[1] + 1); g.lineTo(p[0] + 2.2, p[1] + 8); g.lineTo(p[0] - 2.2, p[1] + 8); g.closePath(); g.fill(); });
  } },
  tradingpost: { extra: 62, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.6, 1.1, 20, 'wood');
    const FL = faceL(0.2, 0.2, 0, 1.6, 1.1);
    doorOn(g, FL, 0.3, 0.45, 15, '#3a2412'); doorOn(g, FL, 1.0, 0.4, 13, '#3a2412');
    gable(g, 0.2, 0.2, 20, 1.6, 1.1, 16, 'x', 'plank', 0.1, 'wood');
    // a market stall with a green and white awning
    line3(g, [2.0, 0.4, 0], [2.0, 0.4, 14], '#5a3d22', 1.3); line3(g, [2.0, 1.2, 0], [2.0, 1.2, 14], '#5a3d22', 1.3);
    for (let k = 0; k < 5; k++) poly(g, [[1.85, 0.35 + k * 0.18, 16], [1.85, 0.53 + k * 0.18, 16], [2.3, 0.53 + k * 0.18, 13], [2.3, 0.35 + k * 0.18, 13]], k % 2 ? '#e8e0d0' : '#3a6a3a');
    plainBox(g, 2.05, 0.45, 0, 0.3, 0.75, 6, '#7a5634');
    for (let k = 0; k < 4; k++) { const q = proj(2.2, 0.55 + k * 0.17, 6); g.fillStyle = ['#b8683a', '#f2ead0', '#8a2a2a', '#a87a4a'][k]; g.beginPath(); g.ellipse(q[0], q[1] - 1.5, 2.2, 1.8, 0, 0, 7); g.fill(); }
    // crates, barrels and a loaded cart
    plainBox(g, 0.4, 1.55, 0, 0.3, 0.3, 7, '#8a6236'); plainBox(g, 0.72, 1.6, 0, 0.28, 0.28, 6, '#7a5634'); plainBox(g, 0.5, 1.6, 7, 0.26, 0.26, 6, '#9a7246');
    barrel(g, 1.25, 1.7); barrel(g, 1.45, 1.85);
    plainBox(g, 1.9, 1.9, 3, 0.7, 0.45, 4, '#6a4a2c');
    for (const [x, y] of [[2.0, 2.4], [2.5, 2.4]]) { const w = proj(x, y, 2.5); g.fillStyle = '#3a2a1c'; g.beginPath(); g.ellipse(w[0], w[1], 3, 3.4, 0, 0, 7); g.fill(); g.fillStyle = '#6a4a2c'; g.beginPath(); g.arc(w[0], w[1], 1, 0, 7); g.fill(); }
    sack(g, 2.1, 2.05, '#d8c9a0'); sack(g, 2.35, 2.05, '#c8b890');
    line3(g, [2.75, 0.3, 0], [2.75, 0.3, 30], '#5a3d22', 1.2);
    poly(g, [[2.75, 0.3, 29], [2.75, 0.75, 27], [2.75, 0.3, 22]], '#3a6a3a');
  } },
  healer: { extra: 54, draw(g) {
    ground(g, 0, 0, 2, 2, '#7a8a52', 16);
    box(g, 0.2, 0.2, 0, 1.1, 0.95, 15, 'plaster');
    const FL = faceL(0.2, 0.2, 0, 1.1, 0.95);
    doorOn(g, FL, 0.35, 0.28, 11, '#3a5a2a');
    windowOn(g, faceR(0.2, 0.2, 0, 1.1, 0.95), 0.35, 6, 0.25, 6, true);
    gable(g, 0.2, 0.2, 15, 1.1, 0.95, 14, 'x', 'thatch', 0.1, 'plaster', () => chimney(g, 1.0, 0.35, 17, 12));
    // herb bundles drying under the eaves
    for (let k = 0; k < 4; k++) { const p = proj(0.3 + k * 0.08, 1.2, 14); g.strokeStyle = '#5a3d22'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] + 1.5); g.stroke(); g.fillStyle = ['#5a8a4a', '#8aa070', '#a070d0', '#7a9a5a'][k]; g.beginPath(); g.moveTo(p[0] - 1.3, p[1] + 1.5); g.lineTo(p[0] + 1.3, p[1] + 1.5); g.lineTo(p[0], p[1] + 5); g.fill(); }
    bush(g, 1.6, 0.5, 4, '#5a8a4a'); bush(g, 1.7, 1.0, 3.5, '#7a9a5a'); bush(g, 1.55, 1.55, 3.5, '#5a7a3a');
    const m = proj(0.9, 1.55, 0); g.fillStyle = '#9a9488'; g.beginPath(); g.ellipse(m[0], m[1] - 2, 3, 2.4, 0, 0, Math.PI); g.lineTo(m[0] - 3, m[1] - 2); g.fill(); g.fillStyle = '#5a5248'; g.beginPath(); g.ellipse(m[0], m[1] - 2, 3, 1.2, 0, 0, 7); g.fill();
    line3(g, [0.9, 1.55, 2], [0.98, 1.5, 7], '#8a7a62', 1);
  } },
  bathhouse: { extra: 66, draw(g) {
    ground(g, 0, 0, 3, 3, '#a89878', 12);
    box(g, 0.25, 0.25, 0, 1.9, 1.5, 17, 'stone');
    const FL = faceL(0.25, 0.25, 0, 1.9, 1.5), FR = faceR(0.25, 0.25, 0, 1.9, 1.5);
    doorOn(g, FL, 0.8, 0.35, 12, '#4a3a2a');
    for (const u of [0.25, 1.4]) windowOn(g, FL, u, 7, 0.22, 6, true, true);
    windowOn(g, FR, 0.6, 7, 0.25, 6, true, true);
    gable(g, 0.25, 0.25, 17, 1.9, 1.5, 15, 'x', 'slate', 0.08, 'stone', () => chimney(g, 1.9, 0.5, 19, 14));
    // steaming tubs in the yard
    for (const [x, y] of [[0.65, 2.3], [1.35, 2.4], [2.4, 1.4]]) {
      cylinder(g, x, y, 0, 0.24, 6, 'wood', 'planks');
      const t = proj(x, y, 6); g.fillStyle = '#6a9ab0'; g.beginPath(); g.ellipse(t[0], t[1], 0.2 * HW * 1.4142, 0.2 * HH * 1.4142, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(t[0] - 2, t[1] - 1, 3, 1, 0, 0, 7); g.fill();
      smokeAt(x, y, 10);
    }
    plainBox(g, 2.35, 2.2, 0, 0.35, 0.3, 6, '#7a5634');
  } },
  stables: { extra: 52, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7a52', 14);
    box(g, 0.15, 0.15, 0, 2.6, 0.95, 15, 'wood');
    const FL = faceL(0.15, 0.15, 0, 2.6, 0.95);
    for (let k = 0; k < 5; k++) { const u = 0.15 + k * 0.5; poly(g, [FL(u, 0), FL(u + 0.32, 0), FL(u + 0.32, 10), FL(u, 10)], '#2a2016'); poly(g, [FL(u, 0), FL(u + 0.32, 0), FL(u + 0.32, 5), FL(u, 5)], '#6a4a2c'); }
    gable(g, 0.15, 0.15, 15, 2.6, 0.95, 13, 'x', 'plank', 0.1, 'wood');
    for (const [x, y] of [[2.55, 1.4], [2.75, 1.6]]) plainBox(g, x - 0.15, y - 0.12, 0, 0.3, 0.24, 6, '#d8c070');
    fence(g, [[0.15, 1.3], [0.15, 2.9], [2.2, 2.9], [2.2, 1.3]]);
    plainBox(g, 0.35, 2.55, 0, 0.6, 0.15, 4, '#5a3d22');
    g.save(); const h1 = proj(0.9, 1.95, 0); g.translate(h1[0], h1[1]); g.scale(1.4, 1.4); drawHorse(g, 0, 0, 1, 1, false, '#6a4428'); g.restore();
    g.save(); const h2 = proj(1.6, 2.35, 0); g.translate(h2[0], h2[1]); g.scale(1.4, 1.4); drawHorse(g, 0, 0, -1, 3, false, '#d8d0c0'); g.restore();
  } },
  belltower: { extra: 120, draw(g) {
    ground(g, 0, 0, 2, 2, '#9a8a6a', 12);
    box(g, 0.5, 0.5, 0, 1.0, 1.0, 62, 'stone');
    const FL = faceL(0.5, 0.5, 0, 1.0, 1.0), FR = faceR(0.5, 0.5, 0, 1.0, 1.0);
    doorOn(g, FL, 0.35, 0.3, 12, '#4a3a2a');
    windowOn(g, FL, 0.42, 34, 0.14, 8, false, true); windowOn(g, FR, 0.42, 34, 0.14, 8, false, true);
    // open belfry: four posts and the bell, under a pyramid of slate
    for (const [x, y] of [[0.55, 0.55], [1.45, 0.55], [0.55, 1.45], [1.45, 1.45]]) line3(g, [x, y, 62], [x, y, 80], '#8a7a62', 3);
    const b = proj(1, 1, 78); g.fillStyle = '#9a7a3a'; g.beginPath(); g.moveTo(b[0] - 2.5, b[1]); g.lineTo(b[0] + 2.5, b[1]); g.lineTo(b[0] + 5, b[1] + 9); g.lineTo(b[0] - 5, b[1] + 9); g.closePath(); g.fill();
    g.fillStyle = '#c8a050'; g.fillRect(b[0] - 3, b[1] + 1, 1.4, 7); g.fillStyle = '#6a5020'; g.beginPath(); g.ellipse(b[0], b[1] + 9, 5, 1.6, 0, 0, 7); g.fill();
    poly(g, [[0.45, 0.45, 80], [1.55, 0.45, 80], [1.55, 1.55, 80], [0.45, 1.55, 80]], '#6a6a62');
    poly(g, [[0.45, 1.55, 80], [1.55, 1.55, 80], [1, 1, 104]], shade(ROOF.slate.base, LIT.left));
    poly(g, [[1.55, 0.45, 80], [1.55, 1.55, 80], [1, 1, 104]], shade(ROOF.slate.base, LIT.right));
    line3(g, [1, 1, 104], [1, 1, 112], '#3a3a3a', 1); const c = proj(1, 1, 110); g.fillStyle = '#c8a050'; g.fillRect(c[0] - 2.5, c[1], 5, 1);
  } },
  tiltyard: { extra: 60, draw(g) {
    ground(g, 0, 0, 3, 2, '#7a9a4a', 18);
    poly(g, [[0.2, 0.75, 0], [2.8, 0.75, 0], [2.8, 1.25, 0], [0.2, 1.25, 0]], 'rgba(150,120,80,0.55)');
    // the tilt barrier down the middle
    for (let x = 0.3; x <= 2.72; x += 0.22) line3(g, [x, 1.0, 0], [x, 1.0, 8], '#5a3d22', 1.3);
    plainBox(g, 0.3, 0.97, 7, 2.42, 0.06, 2, '#e8e0d0');
    for (let x = 0.3; x < 2.7; x += 0.4) plainBox(g, x, 0.965, 7.2, 0.2, 0.07, 1.8, '#a82a24');
    // pavilions at either end
    for (const [x, y, c] of [[0.2, 0.25, '#2a4a8a'], [2.75, 1.75, '#a82a24']]) {
      cylinder(g, x, y, 0, 0.2, 9, c, false);
      cone(g, x, y, 9, 0.24, 10, c);
      line3(g, [x, y, 19], [x, y, 25], '#3a2a1c', 0.8); const f = proj(x, y, 25); g.fillStyle = '#e8c860'; g.beginPath(); g.moveTo(f[0], f[1]); g.lineTo(f[0] + 5, f[1] + 1.5); g.lineTo(f[0], f[1] + 3); g.fill();
    }
    // a stand for the crowd
    plainBox(g, 1.2, 0.05, 0, 0.9, 0.3, 6, '#7a5634'); plainBox(g, 1.2, 0.05, 6, 0.9, 0.15, 4, '#6a4a2c');
    for (let k = 0; k < 7; k++) { const p = proj(1.27 + k * 0.12, 0.25, 6); g.fillStyle = ['#9a2a2a', '#2a4a8a', '#d8c890', '#2a6a3a'][k % 4]; g.fillRect(p[0] - 1, p[1] - 4, 2, 4); g.fillStyle = '#e0b48c'; g.beginPath(); g.arc(p[0], p[1] - 5, 1, 0, 7); g.fill(); }
    for (let k = 0; k < 4; k++) { const u = 1.27 + k * 0.22; line3(g, [u, 0.05, 10], [u, 0.05, 16], '#5a3d22', 0.6); const f = proj(u, 0.05, 16); g.fillStyle = k % 2 ? '#a82a24' : '#2a4a8a'; g.fillRect(f[0], f[1], 3, 2); }
  } },
  wheatfarm: { extra: 40, draw(g, stage) {
    stage = stage || 0;
    ground(g, 0, 0, 3, 3, '#7a5b39', 10);
    for (let y = 0.1; y < 3; y += 0.18) line3(g, [0.05, y, 0], [2.95, y, 0], 'rgba(60,40,20,0.5)', 1);
    box(g, 0.08, 0.08, 0, 0.7, 0.62, 12, 'wood');
    gable(g, 0.08, 0.08, 12, 0.7, 0.62, 11, 'x', 'thatch', 0.07, 'wood');
    const cols = [null, '#6f9a3a', '#5f8f2f', '#d8b448'];
    const hts = [0, 3, 7, 10];
    if (stage > 0) {
      for (let s = 0.2; s < 5.8; s += 0.13) {
        for (let y = 0.15; y < 2.95; y += 0.18) {
          const x = s - y; if (x < 0.1 || x > 2.9) continue;
          if (x < 0.95 && y < 0.85) continue;
          const p = proj(x + (AR() - 0.5) * 0.04, y, 0), h = hts[stage] * (0.8 + AR() * 0.4);
          g.strokeStyle = shade(cols[stage], 0.8 + AR() * 0.35); g.lineWidth = 1.1;
          g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + (AR() - 0.5) * 2, p[1] - h); g.stroke();
          if (stage === 3) { g.fillStyle = '#e8c860'; g.fillRect(p[0] - 0.8, p[1] - h - 2, 1.6, 3); }
        }
      }
    }
    fence(g, [[3, 0.9], [3, 3], [0.9, 3]], '#7d5a35');
  } },
  hopfarm: { extra: 50, draw(g, stage) {
    stage = stage || 0;
    ground(g, 0, 0, 3, 3, '#6e5536', 10);
    box(g, 0.08, 0.08, 0, 0.7, 0.62, 12, 'wood');
    gable(g, 0.08, 0.08, 12, 0.7, 0.62, 11, 'x', 'thatch', 0.07, 'wood');
    const vineH = [0, 8, 18, 26][stage];
    const pts = [];
    for (let y = 1.0; y < 2.95; y += 0.45) for (let x = 0.3; x < 2.95; x += 0.42) pts.push([x, y]);
    for (let x = 1.05; x < 2.95; x += 0.42) pts.push([x, 0.35]);
    pts.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of pts) {
      const p = proj(x, y, 0);
      g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] - 30); g.stroke();
      if (vineH) {
        g.strokeStyle = '#4f8a30'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(p[0], p[1]);
        for (let h = 0; h <= vineH; h += 3) g.lineTo(p[0] + ((h / 3) % 2 ? 2 : -2), p[1] - h);
        g.stroke();
        for (let k = 0; k < vineH / 3; k++) { g.fillStyle = shade('#5fa03a', 0.8 + AR() * 0.4); g.beginPath(); g.arc(p[0] + (AR() - 0.5) * 6, p[1] - AR() * vineH, 2.2, 0, 7); g.fill(); }
        if (stage === 3) for (let k = 0; k < 4; k++) { g.fillStyle = '#c9e08a'; g.beginPath(); g.ellipse(p[0] + (AR() - 0.5) * 6, p[1] - 6 - AR() * 18, 1.4, 2.2, 0, 0, 7); g.fill(); }
      }
    }
  } },
  dairy: { extra: 50, draw(g) {
    ground(g, 0, 0, 3, 3, '#64953a', 20);
    box(g, 0.1, 0.1, 0, 1.1, 0.95, 17, 'wood');
    doorOn(g, faceL(0.1, 0.1, 0, 1.1, 0.95), 0.4, 0.35, 12, '#3a2412');
    gable(g, 0.1, 0.1, 17, 1.1, 0.95, 16, 'y', 'thatch', 0.08, 'wood');
    plainBox(g, 0.3, 1.5, 0, 0.5, 0.35, 8, '#7a5634');
    for (const [x, y] of [[0.4, 1.6], [0.6, 1.62], [0.5, 1.7]]) { cylinder(g, x, y, 8, 0.07, 3, '#e8c95a', false); }
    plainBox(g, 2.2, 0.35, 0, 0.6, 0.18, 4, '#6a4a2c');
    fence(g, [[1.3, 0.1], [2.95, 0.1], [2.95, 2.95], [0.1, 2.95], [0.1, 1.2]]);
  } },
  mill: { extra: 110, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    const cyl = cylinder(g, 1, 1, 0, 0.62, 52, 'plaster', false);
    doorOn(g, (u, v) => [0.55 + u, 1.58, v], 0.3, 12);
    const c = proj(1, 1, 0);
    g.fillStyle = '#2b2118'; g.fillRect(c[0] - 4, c[1] - 36, 5, 7); g.fillRect(c[0] + 10, c[1] - 26, 4, 6);
    cone(g, 1, 1, 52, 0.7, 26, 'plank');
    SPR.anchors.hub = proj(1.05, 1.62, 48);
    sack(g, 1.65, 1.6); sack(g, 1.8, 1.45);
  } },
  bakery: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.15, 1.1, 20, 'adobe');
    doorOn(g, faceL(0.2, 0.2, 0, 1.15, 1.1), 0.35, 0.28, 12);
    windowOn(g, faceR(0.2, 0.2, 0, 1.15, 1.1), 0.4, 8, 0.25, 7, true);
    flatTop(g, 0.2, 0.2, 20, 1.15, 1.1); chimney(g, 0.35, 0.4, 20, 10); roofClutter(g, 0.2, 0.2, 1.15, 1.1, 20, 2);
    reedShade(g, 0.25, 1.32, 1.05, 0.3, 14, 11);
    const p = proj(1.6, 1.25, 0);
    g.fillStyle = '#9a5a3e'; g.beginPath(); g.ellipse(p[0], p[1] - 2, 13, 8, 0, Math.PI, 0); g.lineTo(p[0] + 13, p[1]); g.ellipse(p[0], p[1], 13, 6, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#b06a48'; g.beginPath(); g.ellipse(p[0] - 3, p[1] - 6, 6, 3, 0, 0, 7); g.fill();
    g.fillStyle = '#e08a3a'; g.beginPath(); g.ellipse(p[0] - 3, p[1] - 1, 3.5, 3, 0, Math.PI, 0); g.fill();
    SPR.lights.push([p[0] - 3, p[1] - 2]);
    smokeAt(1.6, 1.25, 12);
    plainBox(g, 0.45, 1.5, 0, 0.6, 0.3, 6, '#7a5634');
    for (let i = 0; i < 4; i++) { const q = proj(0.55 + i * 0.13, 1.62, 6); g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(q[0], q[1] - 1, 3, 1.8, 0, 0, 7); g.fill(); }
  } },
  brewery: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.15, 0.15, 0, 1.05, 1.1, 20, 'plaster');
    doorOn(g, faceL(0.15, 0.15, 0, 1.05, 1.1), 0.35, 0.3, 12);
    gable(g, 0.15, 0.15, 20, 1.05, 1.1, 17, 'x', 'thatch', 0.08, 'plaster', () => chimney(g, 0.9, 0.25, 22, 16));
    cylinder(g, 1.58, 0.55, 0, 0.28, 16, 'wood', 'planks');
    cylinder(g, 1.58, 1.25, 0, 0.28, 16, 'wood', 'planks');
    const c = proj(1.58, 1.25, 16); g.fillStyle = '#5a3a18'; g.beginPath(); g.ellipse(c[0], c[1], 9, 4.5, 0, 0, 7); g.fill();
    barrel(g, 0.5, 1.7); barrel(g, 0.75, 1.75); barrel(g, 0.62, 1.68, 9);
  } },
  inn: { extra: 90, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7a52', 14);
    box(g, 0.35, 0.35, 0, 2.0, 1.6, 16, 'stone');
    box(g, 0.25, 0.25, 16, 2.2, 1.8, 18, 'adobe');
    const L0 = faceL(0.35, 0.35, 0, 2.0, 1.6), R0 = faceR(0.35, 0.35, 0, 2.0, 1.6);
    const L1 = faceL(0.25, 0.25, 16, 2.2, 1.8), R1 = faceR(0.25, 0.25, 16, 2.2, 1.8);
    doorOn(g, L0, 0.85, 0.32, 11);
    for (const u of [0.3, 1.45]) windowOn(g, L0, u, 5, 0.28, 6, true);
    windowOn(g, R0, 0.6, 5, 0.28, 6, true);
    for (const u of [0.35, 0.95, 1.6]) windowOn(g, L1, u, 5, 0.24, 7, true);
    for (const u of [0.5, 1.2]) windowOn(g, R1, u, 5, 0.24, 7, true);
    flatTop(g, 0.25, 0.25, 34, 2.2, 1.8); chimney(g, 1.9, 0.5, 34, 8); roofClutter(g, 0.25, 0.25, 2.2, 1.8, 34, 3);
    reedShade(g, 0.4, 0.6, 1.1, 0.9, 46, 44, 34);
    // sign
    line3(g, [2.65, 2.3, 0], [2.65, 2.3, 30], '#4a3020', 2.2);
    line3(g, [2.65, 2.3, 28], [2.65, 2.75, 28], '#4a3020', 1.6);
    poly(g, [[2.65, 2.42, 25], [2.65, 2.68, 25], [2.65, 2.68, 15], [2.65, 2.42, 15]], '#6e3226');
    const sp = proj(2.65, 2.55, 20); g.fillStyle = '#b89850'; g.fillRect(sp[0] - 2, sp[1] - 2, 4, 5);
    for (const [x, y] of [[0.6, 2.4], [1.5, 2.45]]) {
      plainBox(g, x, y, 0, 0.45, 0.3, 6, '#7a5634');
      plainBox(g, x, y + 0.38, 0, 0.45, 0.1, 3, '#6a4a2c');
      const m = proj(x + 0.2, y + 0.15, 6); g.fillStyle = '#b08a50'; g.fillRect(m[0] - 1.5, m[1] - 4, 3, 4);
    }
    barrel(g, 2.5, 1.0); barrel(g, 2.6, 1.3);
  } },
  chapel: { extra: 100, draw(g) {
    ground(g, 0, 0, 2, 2, '#8f8a6c', 12);
    box(g, 0.45, 0.2, 0, 1.1, 1.5, 24, 'sand');
    const R = faceR(0.45, 0.2, 0, 1.1, 1.5), L = faceL(0.45, 0.2, 0, 1.1, 1.5);
    for (const u of [0.3, 0.9]) windowOn(g, R, u, 8, 0.14, 10, true, true);
    doorOn(g, L, 0.4, 0.3, 13, '#5a3a20');
    windowOn(g, L, 0.48, 22, 0.14, 0.1, true, true);
    flatTop(g, 0.45, 0.2, 24, 1.1, 1.5, 'sand');
    const dc = cylinder(g, 1.0, 0.95, 24, 0.36, 7, 'sand'); dome(g, 1.0, 0.95, 31, 0.36);
    const t = proj(1.0, 0.95, 31 + 0.36 * 45 + 1);
    g.strokeStyle = '#a8894a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 9); g.moveTo(t[0] - 3, t[1] - 6); g.lineTo(t[0] + 3, t[1] - 6); g.stroke();
    bush(g, 0.25, 1.6, 4, '#5f6e34'); bush(g, 1.75, 1.8, 4, '#5f6e34');
  } },
  church: { extra: 150, draw(g) {
    ground(g, 0, 0, 3, 3, '#8f8a6c', 12);
    box(g, 0.45, 0.25, 0, 1.3, 2.2, 32, 'sand');
    const R = faceR(0.45, 0.25, 0, 1.3, 2.2), L = faceL(0.45, 0.25, 0, 1.3, 2.2);
    for (const u of [0.3, 0.85, 1.4]) windowOn(g, R, u, 9, 0.16, 14, true, true);
    doorOn(g, L, 0.48, 0.34, 16, '#5a3a20');
    flatTop(g, 0.45, 0.25, 32, 1.3, 2.2, 'sand');
    cylinder(g, 1.1, 1.2, 32, 0.5, 9, 'sand'); dome(g, 1.1, 1.2, 41, 0.5);
    { const t = proj(1.1, 1.2, 41 + 0.5 * 45 + 1); g.strokeStyle = '#a8894a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 10); g.moveTo(t[0] - 3, t[1] - 7); g.lineTo(t[0] + 3, t[1] - 7); g.stroke(); }
    box(g, 1.85, 1.6, 0, 0.85, 0.85, 66, 'sand');
    const TL = faceL(1.85, 1.6, 0, 0.85, 0.85), TR = faceR(1.85, 1.6, 0, 0.85, 0.85);
    windowOn(g, TL, 0.33, 46, 0.18, 12, false, true); windowOn(g, TR, 0.33, 46, 0.18, 12, false, true);
    windowOn(g, TL, 0.36, 20, 0.12, 10, true, true);
    doorOn(g, TL, 0.3, 0.25, 12, '#5a3a20');
    flatTop(g, 1.85, 1.6, 66, 0.85, 0.85, 'sand'); crenels(g, 1.85, 1.6, 0.85, 0.85, 66, MAT.sand.base);
    bush(g, 0.3, 2.7, 5, '#5f6e34'); bush(g, 2.7, 0.5, 5, '#5f6e34');
  } },
  cathedral: { extra: 210, draw(g) {
    ground(g, 0, 0, 4, 4, '#a09a84', 10);
    box(g, 0.6, 0.3, 0, 2.0, 2.45, 48, 'sand');
    const R = faceR(0.6, 0.3, 0, 2.0, 2.45);
    for (const u of [0.35, 0.95, 1.55]) windowOn(g, R, u, 14, 0.2, 20, true, true);
    for (const y of [0.55, 1.15, 1.75]) box(g, 2.6, y, 0, 0.2, 0.18, 36, 'sand');
    flatTop(g, 0.6, 0.3, 48, 2.0, 2.45, 'sand');
    cylinder(g, 1.6, 1.5, 48, 0.75, 14, 'sand'); dome(g, 1.6, 1.5, 62, 0.75);
    { const t = proj(1.6, 1.5, 62 + 0.75 * 45 + 1); g.strokeStyle = '#a8894a'; g.lineWidth = 2; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 14); g.moveTo(t[0] - 4, t[1] - 10); g.lineTo(t[0] + 4, t[1] - 10); g.stroke(); }
    const tower = (x) => {
      box(g, x, 2.75, 0, 0.8, 0.8, 96, 'sand', 'sand');
      const TL = faceL(x, 2.75, 0, 0.8, 0.8), TR = faceR(x, 2.75, 0, 0.8, 0.8);
      windowOn(g, TL, 0.3, 66, 0.2, 18, false, true); windowOn(g, TR, 0.3, 66, 0.2, 18, false, true);
      windowOn(g, TL, 0.32, 30, 0.16, 16, true, true);
      crenels(g, x, 2.75, 0.8, 0.8, 96, MAT.sand.base);
    };
    tower(0.35);
    box(g, 1.15, 2.75, 0, 1.25, 0.7, 72, 'sand');
    const FL = faceL(1.15, 2.75, 0, 1.25, 0.7);
    doorOn(g, FL, 0.4, 0.45, 24, '#5a3a20');
    const rc = FL(0.625, 50); const rs = proj(rc[0], rc[1], rc[2]);
    g.fillStyle = '#3a2a40'; g.beginPath(); g.ellipse(rs[0], rs[1], 9, 9, 0, 0, 7); g.fill();
    g.strokeStyle = '#a8894a'; g.lineWidth = 1; g.stroke();
    for (let a = 0; a < 6.28; a += 0.785) { g.beginPath(); g.moveTo(rs[0], rs[1]); g.lineTo(rs[0] + Math.cos(a) * 9, rs[1] + Math.sin(a) * 9); g.stroke(); }
    SPR.lights.push(rs);
    poly(g, [FL(0, 72), FL(1.25, 72), FL(0.625, 92)], shade(MAT.sand.base, LIT.left), 'rgba(30,22,15,0.4)');
    tower(2.4);
  } },
  market: { extra: 50, draw(g) {
    ground(g, 0, 0, 3, 3, '#a8997c', 4);
    for (let y = 0.2; y < 3; y += 0.3) for (let x = 0.2 + (Math.round(y / 0.3) % 2) * 0.15; x < 3; x += 0.3) poly(g, [[x, y, 0], [x + 0.26, y, 0], [x + 0.26, y + 0.26, 0], [x, y + 0.26, 0]], shade('#b3a586', 0.85 + AR() * 0.25));
    const stall = (x, y, ca, cb, goods) => {
      for (const [px, py] of [[x, y], [x + 0.8, y], [x, y + 0.55], [x + 0.8, y + 0.55]]) line3(g, [px, py, 0], [px, py, 22], '#5a3d22', 1.6);
      plainBox(g, x + 0.05, y + 0.3, 0, 0.75, 0.3, 8, '#7a5634');
      for (let i = 0; i < 6; i++) { const p = proj(x + 0.12 + AR() * 0.6, y + 0.35 + AR() * 0.2, 8); g.fillStyle = pick(goods); g.beginPath(); g.arc(p[0], p[1] - 1, 1.8, 0, 7); g.fill(); }
      for (let k = 0; k < 6; k++) {
        const x0 = x - 0.05 + k * 0.15, x1 = x0 + 0.15;
        poly(g, [[x0, y - 0.05, 24], [x1, y - 0.05, 24], [x1, y + 0.68, 18], [x0, y + 0.68, 18]], k % 2 ? ca : mixHex(ca, cb, 0.28));
      }
    };
    stall(0.25, 0.25, '#8c3b2a', '#d9c9a8', ['#a8492f', '#c9a24c', '#a87a42']);
    stall(1.75, 0.3, '#3d4f6e', '#d9c9a8', ['#7a5634', '#d8c9a0', '#9a8c70']);
    stall(0.3, 1.75, '#a07a3e', '#d9c9a8', ['#7a8a3c', '#a87a42', '#9a4a30']);
    barrel(g, 2.3, 2.2); barrel(g, 2.5, 2.35); sack(g, 2.0, 2.5); sack(g, 2.7, 2.0);
  } },
  well: { extra: 46, draw(g) {
    ground(g, 0, 0, 1, 1, '#8e8a78', 8);
    const c = cylinder(g, 0.5, 0.5, 0, 0.3, 10, 'grey');
    g.fillStyle = '#1e3a4a'; g.beginPath(); g.ellipse(c.cx, c.top, c.rx * 0.75, c.ry * 0.75, 0, 0, 7); g.fill();
    line3(g, [0.22, 0.5, 0], [0.22, 0.5, 28], '#5a3d22', 2); line3(g, [0.78, 0.5, 0], [0.78, 0.5, 28], '#5a3d22', 2);
    line3(g, [0.22, 0.5, 22], [0.78, 0.5, 22], '#4a3020', 1.6);
    line3(g, [0.5, 0.5, 22], [0.5, 0.5, 13], '#2a2a2a', 0.6);
    gable(g, 0.15, 0.3, 27, 0.7, 0.4, 9, 'x', 'shingle', 0.04, 'wood');
  } },
  path: { extra: 0, draw(g) {} },
  garden: { extra: 30, draw(g) {
    ground(g, 0, 0, 2, 2, '#6aa040', 22);
    poly(g, [[0.85, 0, 0], [1.15, 0, 0], [1.15, 2, 0], [0.85, 2, 0]], '#cbbd98');
    poly(g, [[0, 0.85, 0], [2, 0.85, 0], [2, 1.15, 0], [0, 1.15, 0]], '#cbbd98');
    const beds = [[0.15, 0.15], [1.25, 0.15], [0.15, 1.25], [1.25, 1.25]];
    for (const [x, y] of beds) {
      poly(g, [[x, y, 0], [x + 0.6, y, 0], [x + 0.6, y + 0.6, 0], [x, y + 0.6, 0]], '#5a4230');
      for (let i = 0; i < 26; i++) { const p = proj(x + 0.05 + AR() * 0.5, y + 0.05 + AR() * 0.5, 0); g.fillStyle = pick(['#e0503a', '#f0d040', '#e8e0f0', '#b060c0', '#f08aa0']); g.beginPath(); g.arc(p[0], p[1] - 1.5, 1.4, 0, 7); g.fill(); g.fillStyle = '#3f7a2a'; g.fillRect(p[0] - 0.5, p[1] - 1, 1, 2); }
    }
    plainBox(g, 0.0, 0.0, 0, 0.8, 0.12, 7, '#3e6e2a'); plainBox(g, 0.0, 0.0, 0, 0.12, 0.8, 7, '#3e6e2a');
    plainBox(g, 1.2, 0.0, 0, 0.8, 0.12, 7, '#3e6e2a'); plainBox(g, 0.0, 1.2, 0, 0.12, 0.8, 7, '#3e6e2a');
    bush(g, 1.0, 1.0, 7, '#3f7a2a');
    plainBox(g, 1.88, 1.2, 0, 0.12, 0.8, 7, '#3e6e2a'); plainBox(g, 1.2, 1.88, 0, 0.8, 0.12, 7, '#3e6e2a');
  } },
  statue: { extra: 70, draw(g) {
    ground(g, 0, 0, 1, 1, '#a39b85', 6);
    box(g, 0.25, 0.25, 0, 0.5, 0.5, 14, 'stone');
    const p = proj(0.5, 0.5, 14); const M = '#e2ddd0';
    g.fillStyle = shade(M, 0.85); g.beginPath(); g.moveTo(p[0] - 6, p[1]); g.lineTo(p[0] - 3, p[1] - 22); g.lineTo(p[0] + 3, p[1] - 22); g.lineTo(p[0] + 6, p[1]); g.closePath(); g.fill();
    g.fillStyle = shade(M, 0.65); g.beginPath(); g.moveTo(p[0] + 1, p[1]); g.lineTo(p[0] + 3, p[1] - 22); g.lineTo(p[0] + 6, p[1]); g.closePath(); g.fill();
    g.fillStyle = M; g.beginPath(); g.arc(p[0], p[1] - 25, 3.2, 0, 7); g.fill();
    g.strokeStyle = shade(M, 0.9); g.lineWidth = 2.2; g.beginPath(); g.moveTo(p[0] + 2, p[1] - 19); g.lineTo(p[0] + 7, p[1] - 30); g.stroke();
    g.strokeStyle = '#d9b04a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(p[0] + 7, p[1] - 30); g.lineTo(p[0] + 8, p[1] - 38); g.stroke();
  } },
  fountain: { extra: 50, draw(g) {
    ground(g, 0, 0, 2, 2, '#a8a08a', 8);
    const c = cylinder(g, 1, 1, 0, 0.75, 7, 'stone');
    g.fillStyle = '#4f86a8'; g.beginPath(); g.ellipse(c.cx, c.top, c.rx * 0.88, c.ry * 0.88, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(c.cx - 8, c.top - 2, c.rx * 0.4, c.ry * 0.3, 0, 0, 7); g.fill();
    cylinder(g, 1, 1, 7, 0.1, 16, 'stone');
    const b = proj(1, 1, 23); g.fillStyle = shade(MAT.stone.base, 0.95); g.beginPath(); g.ellipse(b[0], b[1], 10, 5, 0, 0, 7); g.fill();
    g.fillStyle = '#5b96b8'; g.beginPath(); g.ellipse(b[0], b[1] - 1, 8, 3.5, 0, 0, 7); g.fill();
    SPR.anchors.jet = proj(1, 1, 24);
  } },
  maypole: { extra: 80, draw(g) {
    ground(g, 0, 0, 1, 1, '#6aa040', 16);
    const b = proj(0.5, 0.5, 0), t = proj(0.5, 0.5, 62);
    const cols = ['#d83a3a', '#3a6ad8', '#f0d040', '#e8e8e8', '#3aa04a', '#c050c0'];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.28; const e = proj(0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45, 0);
      if (Math.sin(a) < 0) { g.strokeStyle = cols[i]; g.lineWidth = 1.2; g.beginPath(); g.moveTo(t[0], t[1] + 4); g.quadraticCurveTo((t[0] + e[0]) / 2 + 4, (t[1] + e[1]) / 2, e[0], e[1]); g.stroke(); }
    }
    g.strokeStyle = '#efe6d0'; g.lineWidth = 3; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(t[0], t[1]); g.stroke();
    for (let z = 4; z < 60; z += 8) { const p = proj(0.5, 0.5, z); g.strokeStyle = '#c83a3a'; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0] - 1.5, p[1]); g.lineTo(p[0] + 1.5, p[1] - 3); g.stroke(); }
    g.strokeStyle = '#3f7a2a'; g.lineWidth = 3; g.beginPath(); g.ellipse(t[0], t[1] + 4, 7, 3, 0, 0, 7); g.stroke();
    for (let i = 0; i < 8; i++) { g.fillStyle = pick(cols); g.beginPath(); g.arc(t[0] + Math.cos(i) * 7, t[1] + 4 + Math.sin(i) * 3, 1.4, 0, 7); g.fill(); }
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.28; const e = proj(0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45, 0);
      if (Math.sin(a) >= 0) { g.strokeStyle = cols[i]; g.lineWidth = 1.2; g.beginPath(); g.moveTo(t[0], t[1] + 4); g.quadraticCurveTo((t[0] + e[0]) / 2 + 4, (t[1] + e[1]) / 2, e[0], e[1]); g.stroke(); }
    }
  } },
  stocks: { extra: 30, draw(g) {
    ground(g, 0, 0, 1, 1, '#857a60', 10);
    plainBox(g, 0.15, 0.25, 0, 0.7, 0.5, 3, '#5f4229');
    box(g, 0.22, 0.45, 3, 0.08, 0.1, 16, 'darkwood'); box(g, 0.72, 0.45, 3, 0.08, 0.1, 16, 'darkwood');
    plainBox(g, 0.2, 0.44, 11, 0.62, 0.12, 6, '#6a4a2c');
    for (const x of [0.35, 0.5, 0.65]) { const p = proj(x, 0.56, 14); g.fillStyle = '#1a120a'; g.beginPath(); g.arc(p[0], p[1], 1.3, 0, 7); g.fill(); }
  } },
  effigy: { extra: 80, draw(g) {
    ground(g, 0, 0, 1, 1, '#6e665a', 8);
    box(g, 0.22, 0.22, 0, 0.56, 0.56, 18, 'dark');
    const p = proj(0.5, 0.5, 18); const M = '#3e3c40';
    g.fillStyle = '#5a1818'; g.beginPath(); g.moveTo(p[0] - 8, p[1]); g.lineTo(p[0] - 4, p[1] - 24); g.lineTo(p[0] + 2, p[1] - 22); g.lineTo(p[0] - 1, p[1]); g.closePath(); g.fill();
    g.fillStyle = shade(M, 1.0); g.beginPath(); g.moveTo(p[0] - 5, p[1]); g.lineTo(p[0] - 3, p[1] - 24); g.lineTo(p[0] + 4, p[1] - 24); g.lineTo(p[0] + 6, p[1]); g.closePath(); g.fill();
    g.fillStyle = shade(M, 1.15); g.beginPath(); g.arc(p[0], p[1] - 27, 3.6, 0, 7); g.fill();
    g.fillStyle = '#8a7a3a'; g.fillRect(p[0] - 3, p[1] - 32, 6, 2);
    g.strokeStyle = '#8e939a'; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0] + 4, p[1] - 20); g.lineTo(p[0] + 10, p[1] - 44); g.stroke();
    g.strokeStyle = '#5a4a2a'; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0] + 2, p[1] - 18); g.lineTo(p[0] + 6, p[1] - 21); g.stroke();
  } },
  armoury: { extra: 70, draw(g) {
    ground(g, 0, 0, 2, 2, '#857a60', 12);
    box(g, 0.15, 0.15, 0, 1.6, 1.25, 22, 'stone');
    const L = faceL(0.15, 0.15, 0, 1.6, 1.25), R = faceR(0.15, 0.15, 0, 1.6, 1.25);
    doorOn(g, L, 0.6, 0.38, 14, '#3e2a18');
    // iron studs on the door, and barred slit windows
    { const c = L(0.79, 7), p = proj(c[0], c[1], c[2]); g.fillStyle = '#2a2420'; for (let k = 0; k < 3; k++) for (let m = 0; m < 2; m++) g.fillRect(p[0] - 3 + m * 5, p[1] - 4 + k * 4, 1, 1); }
    for (const u of [0.22, 1.3]) windowOn(g, L, u, 9, 0.1, 8);
    windowOn(g, R, 0.55, 9, 0.1, 8);
    flatTop(g, 0.15, 0.15, 22, 1.6, 1.25, 'stone'); crenels(g, 0.15, 0.15, 1.6, 1.25, 22, MAT.stone.base, 0);
    // crossed spears and a shield over the door
    { const c = L(0.79, 18.5), p = proj(c[0], c[1], c[2]); g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(p[0] - 8, p[1] + 4); g.lineTo(p[0] + 8, p[1] - 6); g.moveTo(p[0] - 8, p[1] - 6); g.lineTo(p[0] + 8, p[1] + 4); g.stroke();
      g.fillStyle = '#c8ccd0'; for (const [x, y] of [[8, -6], [-8, -6]]) { g.beginPath(); g.arc(p[0] + x, p[1] + y, 1.4, 0, 7); g.fill(); }
      g.fillStyle = '#7a2a22'; g.beginPath(); g.moveTo(p[0] - 3.5, p[1] - 4); g.lineTo(p[0] + 3.5, p[1] - 3); g.lineTo(p[0] + 3.5, p[1] + 1.5); g.lineTo(p[0], p[1] + 4.5); g.lineTo(p[0] - 3.5, p[1] + 1); g.closePath(); g.fill();
      g.fillStyle = '#d8b04a'; g.fillRect(p[0] - 0.6, p[1] - 3, 1.2, 6); }
    // weapon racks in the yard
    for (const [x, y] of [[0.35, 1.6], [1.25, 1.62]]) {
      line3(g, [x, y, 0], [x, y, 12], '#5a3d22', 1.4); line3(g, [x + 0.5, y, 0], [x + 0.5, y, 12], '#5a3d22', 1.4); line3(g, [x, y, 9], [x + 0.5, y, 9], '#5a3d22', 1.2);
      for (let k = 0; k < 4; k++) { const u = x + 0.06 + k * 0.12; line3(g, [u, y + 0.04, 0], [u, y - 0.02, 20], '#7a5634', 0.8); const tp = proj(u, y - 0.02, 20); g.fillStyle = '#c8ccd0'; g.beginPath(); g.moveTo(tp[0], tp[1] - 3.5); g.lineTo(tp[0] - 1, tp[1]); g.lineTo(tp[0] + 1, tp[1]); g.fill(); }
    }
    SPR.anchors.flag = proj(1.6, 0.3, 40);
  } },
  poleturner: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.15, 0, 1.1, 1.0, 18, 'plaster');
    doorOn(g, faceL(0.2, 0.15, 0, 1.1, 1.0), 0.3, 0.3, 12);
    windowOn(g, faceR(0.2, 0.15, 0, 1.1, 1.0), 0.35, 8, 0.25, 6, true);
    gable(g, 0.2, 0.15, 18, 1.1, 1.0, 14, 'x', 'shingle', 0.08, 'plaster');
    // lathe under a lean-to, shavings, and finished poles stacked against the wall
    plainBox(g, 1.4, 0.4, 0, 0.45, 0.2, 7, '#6a4a2c'); line3(g, [1.38, 0.5, 9], [1.9, 0.5, 9], '#c8a070', 2);
    for (let k = 0; k < 6; k++) line3(g, [1.4 + k * 0.08, 1.35, 0], [1.33 + k * 0.08, 1.18, 30], '#8a6440', 1);
    for (let k = 0; k < 6; k++) { const p = proj(1.33 + k * 0.08, 1.18, 30); g.fillStyle = '#c8ccd0'; g.beginPath(); g.moveTo(p[0], p[1] - 4); g.lineTo(p[0] - 1, p[1]); g.lineTo(p[0] + 1, p[1]); g.fill(); }
    for (let k = 0; k < 5; k++) { const p = proj(0.5 + k * 0.17, 1.55 + (k % 2) * 0.1, 0); g.fillStyle = '#d8b880'; g.beginPath(); g.ellipse(p[0], p[1], 3, 1.4, k, 0, 7); g.fill(); }
    for (let k = 0; k < 3; k++) xLog(g, 0.3, 1.1, 1.78 - k * 0.07, 2 + k * 3, 1.6, '#9a7448');
  } },
  fletcher: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.15, 0.2, 0, 1.0, 1.05, 17, 'plaster');
    doorOn(g, faceL(0.15, 0.2, 0, 1.0, 1.05), 0.32, 0.3, 12);
    gable(g, 0.15, 0.2, 17, 1.0, 1.05, 15, 'y', 'thatch', 0.08, 'plaster');
    // bows hung to season on a rail, a target butt and a basket of arrows
    line3(g, [1.3, 0.3, 0], [1.3, 0.3, 22], '#5a3d22', 1.4); line3(g, [1.3, 1.3, 0], [1.3, 1.3, 22], '#5a3d22', 1.4); line3(g, [1.3, 0.3, 21], [1.3, 1.3, 21], '#5a3d22', 1.2);
    for (let k = 0; k < 4; k++) { const p = proj(1.3, 0.45 + k * 0.24, 21); g.strokeStyle = '#7a5030'; g.lineWidth = 1.3; g.beginPath(); g.arc(p[0] - 3, p[1] + 8, 8, -1.1, 1.1); g.stroke(); g.strokeStyle = 'rgba(232,220,192,.8)'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(p[0] + 0.6, p[1] + 0.8); g.lineTo(p[0] + 0.6, p[1] + 15.2); g.stroke(); }
    { const p = proj(1.55, 1.7, 0); g.fillStyle = '#c8a860'; g.beginPath(); g.ellipse(p[0], p[1] - 9, 7, 9, 0, 0, 7); g.fill(); g.fillStyle = '#f0e8d0'; g.beginPath(); g.ellipse(p[0], p[1] - 9, 5, 6.5, 0, 0, 7); g.fill(); g.fillStyle = '#b8302a'; g.beginPath(); g.ellipse(p[0], p[1] - 9, 3, 4, 0, 0, 7); g.fill(); g.fillStyle = '#f0e8d0'; g.beginPath(); g.ellipse(p[0], p[1] - 9, 1.2, 1.6, 0, 0, 7); g.fill(); g.strokeStyle = '#5a3d22'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(p[0] - 4, p[1]); g.lineTo(p[0] - 2, p[1] - 5); g.moveTo(p[0] + 4, p[1]); g.lineTo(p[0] + 2, p[1] - 5); g.stroke(); }
    { const p = proj(0.55, 1.6, 0); g.fillStyle = '#8a6a3a'; g.beginPath(); g.ellipse(p[0], p[1] - 3, 4, 2, 0, 0, 7); g.fill(); g.fillRect(p[0] - 4, p[1] - 3, 8, 3); for (let k = 0; k < 6; k++) { g.strokeStyle = '#d8c8a0'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(p[0] - 2.5 + k, p[1] - 3); g.lineTo(p[0] - 3 + k * 1.2, p[1] - 10); g.stroke(); g.fillStyle = k % 2 ? '#e8e0d0' : '#b8402a'; g.fillRect(p[0] - 3.6 + k * 1.2, p[1] - 11, 1.2, 1.6); } }
  } },
  blacksmith: { extra: 64, draw(g) {
    ground(g, 0, 0, 2, 2, '#7a7060', 14);
    box(g, 0.15, 0.15, 0, 1.1, 1.2, 18, 'stone');
    doorOn(g, faceL(0.15, 0.15, 0, 1.1, 1.2), 0.3, 0.32, 12, '#3a2818');
    gable(g, 0.15, 0.15, 18, 1.1, 1.2, 13, 'x', 'slate', 0.06, 'stone', () => chimney(g, 0.95, 0.3, 20, 16));
    // open forge under a timber roof: glowing hearth, anvil, quench barrel
    for (const [x, y] of [[1.35, 0.2], [1.9, 0.2], [1.35, 1.25], [1.9, 1.25]]) line3(g, [x, y, 0], [x, y, 18], '#4a3420', 1.6);
    poly(g, [[1.3, 0.15, 19], [1.95, 0.15, 19], [1.95, 1.3, 15], [1.3, 1.3, 15]], '#5a4a3e');
    box(g, 1.42, 0.3, 0, 0.38, 0.38, 8, 'grey');
    { const p = proj(1.61, 0.49, 8); g.fillStyle = '#e8702a'; g.beginPath(); g.ellipse(p[0], p[1], 5, 2.6, 0, 0, 7); g.fill(); g.fillStyle = '#ffd060'; g.beginPath(); g.ellipse(p[0], p[1], 2.6, 1.3, 0, 0, 7); g.fill(); SPR.lights.push([p[0], p[1] - 2]); }
    smokeAt(1.61, 0.49, 12);
    { const p = proj(1.62, 1.0, 0); g.fillStyle = '#4a3a2a'; g.fillRect(p[0] - 2.5, p[1] - 6, 5, 6); g.fillStyle = '#3a3e44'; g.beginPath(); g.moveTo(p[0] - 6, p[1] - 9); g.lineTo(p[0] + 5, p[1] - 9); g.lineTo(p[0] + 7, p[1] - 7.5); g.lineTo(p[0] + 3, p[1] - 6); g.lineTo(p[0] - 3, p[1] - 6); g.closePath(); g.fill(); g.fillStyle = '#6a7078'; g.fillRect(p[0] - 5, p[1] - 9.6, 9, 1); }
    barrel(g, 1.85, 1.55, 0);
    for (let k = 0; k < 3; k++) { const p = proj(0.4 + k * 0.2, 1.6, 0); g.strokeStyle = '#9aa0a8'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 3, p[1] - 14); g.stroke(); g.strokeStyle = '#5a3a22'; g.beginPath(); g.moveTo(p[0] - 2, p[1] - 3); g.lineTo(p[0] + 2, p[1] - 2); g.stroke(); }
  } },
  guardhouse: { extra: 80, draw(g) {
    ground(g, 0, 0, 2, 2, '#857a60', 12);
    box(g, 0.15, 0.15, 0, 1.25, 1.25, 16, 'stone');
    box(g, 0.15, 0.15, 16, 1.25, 1.25, 14, 'plaster');
    const L = faceL(0.15, 0.15, 0, 1.25, 1.25), L2 = faceL(0.15, 0.15, 16, 1.25, 1.25);
    doorOn(g, L, 0.45, 0.34, 12, '#2f3e5e');
    windowOn(g, L2, 0.25, 4, 0.18, 7, true); windowOn(g, L2, 0.85, 4, 0.18, 7, true);
    windowOn(g, faceR(0.15, 0.15, 16, 1.25, 1.25), 0.5, 4, 0.2, 7, true);
    pyramid(g, 0.1, 0.1, 30, 1.35, 1.35, 18, 'shingle', 0.06);
    // lantern by the door, a bench and the town guard's blue banner
    { const c = L(1.0, 13), p = proj(c[0], c[1], c[2]); g.fillStyle = '#2a2420'; g.fillRect(p[0] - 1.5, p[1] - 3, 3, 4); g.fillStyle = '#ffd070'; g.fillRect(p[0] - 1, p[1] - 2.4, 2, 2.6); SPR.lights.push([p[0], p[1] - 1]); }
    plainBox(g, 0.3, 1.5, 0, 0.7, 0.15, 4, '#6a4a2c');
    line3(g, [1.65, 1.6, 0], [1.65, 1.6, 36], '#3a2a1c', 1.3);
    { const p = proj(1.65, 1.6, 35); g.fillStyle = '#2f4e86'; g.fillRect(p[0], p[1], 9, 12); g.fillStyle = '#e8d070'; g.beginPath(); g.arc(p[0] + 4.5, p[1] + 5, 2.2, 0, 7); g.fill(); g.fillStyle = '#2f4e86'; g.beginPath(); g.moveTo(p[0], p[1] + 12); g.lineTo(p[0] + 4.5, p[1] + 9); g.lineTo(p[0] + 9, p[1] + 12); g.fill(); }
  } },
  guardpost: { extra: 80, draw(g) {
    ground(g, 0, 0, 2, 2, '#857a60', 12);
    for (const [x, y] of [[0.4, 0.4], [1.5, 0.4], [0.4, 1.5], [1.5, 1.5]]) line3(g, [x, y, 0], [x, y, 46], '#5a3d22', 2.6);
    plainBox(g, 0.3, 0.3, 24, 1.3, 1.3, 4, '#7a5634');
    line3(g, [0.3, 1.6, 34], [1.6, 1.6, 34], '#5a3d22', 1.4); line3(g, [1.6, 0.3, 34], [1.6, 1.6, 34], '#5a3d22', 1.4);
    for (let t = 0.3; t < 1.6; t += 0.26) { line3(g, [t, 1.6, 28], [t, 1.6, 34], '#5a3d22', 1); line3(g, [1.6, t, 28], [1.6, t, 34], '#5a3d22', 1); }
    pyramid(g, 0.3, 0.3, 46, 1.3, 1.3, 16, 'thatch', 0.08);
    line3(g, [0.9, 1.9, 0], [0.9, 1.6, 28], '#6a4a2c', 1.4); line3(g, [1.1, 1.9, 0], [1.1, 1.6, 28], '#6a4a2c', 1.4);
    for (let k = 1; k < 6; k++) line3(g, [0.9, 1.9 - k * 0.05, k * 4.6], [1.1, 1.9 - k * 0.05, k * 4.6], '#6a4a2c', 1);
    const f = proj(1.6, 0.4, 56); g.fillStyle = '#2f4e86'; g.beginPath(); g.moveTo(f[0], f[1]); g.lineTo(f[0] + 12, f[1] + 3); g.lineTo(f[0], f[1] + 7); g.fill();
    line3(g, [1.6, 0.4, 46], [1.6, 0.4, 58], '#3a2a1c', 1.2);
  } },
};

function spriteKey(id, v) { return v === undefined ? id : id + ':' + v; }

// Green-vale (temperate) variants of the homes, workshops and churches: timber-framed, thatched and slate-roofed
const DESIGNS_VALE = {
  hovel: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#7f7150', 16);
    box(g, 0.35, 0.4, 0, 1.3, 1.05, 20, 'timber');
    doorOn(g, faceL(0.35, 0.4, 0, 1.3, 1.05), 0.3, 0.28, 11);
    windowOn(g, faceR(0.35, 0.4, 0, 1.3, 1.05), 0.4, 8, 0.22, 7, true);
    windowOn(g, faceL(0.35, 0.4, 0, 1.3, 1.05), 0.85, 8, 0.22, 7, true);
    gable(g, 0.35, 0.4, 20, 1.3, 1.05, 18, 'x', 'thatch', 0.1, 'timber', () => chimney(g, 1.25, 0.5, 22, 18));
    xLog(g, 0.05, 0.35, 1.7, 2, 2); xLog(g, 0.05, 0.35, 1.82, 2, 2); xLog(g, 0.05, 0.35, 1.76, 5, 2);
    bush(g, 1.85, 0.4, 5, '#4f6e2e');
  } },
  cottage: { extra: 70, draw(g) {
    ground(g, 0, 0, 2, 2, '#7f7150', 16);
    box(g, 0.3, 0.3, 0, 1.4, 1.25, 14, 'stone');
    box(g, 0.3, 0.3, 14, 1.4, 1.25, 14, 'timber');
    doorOn(g, faceL(0.3, 0.3, 0, 1.4, 1.25), 0.25, 0.28, 10);
    windowOn(g, faceL(0.3, 0.3, 14, 1.4, 1.25), 0.9, 4, 0.22, 7, true);
    windowOn(g, faceR(0.3, 0.3, 14, 1.4, 1.25), 0.5, 4, 0.22, 7, true);
    windowOn(g, faceR(0.3, 0.3, 0, 1.4, 1.25), 0.5, 4, 0.22, 6, false);
    gable(g, 0.3, 0.3, 28, 1.4, 1.25, 20, 'y', 'shingle', 0.1, 'timber', () => chimney(g, 0.45, 0.45, 30, 16));
    bush(g, 1.85, 1.0, 5, '#4f6e2e');
  } },
  lodge: { extra: 76, draw(g) {
    ground(g, 0, 0, 2, 2, '#9a8c70', 14);
    // workshop
    box(g, 0.15, 0.15, 0, 1.15, 1.0, 12, 'stone');
    box(g, 0.15, 0.15, 12, 1.15, 1.0, 12, 'timber');
    doorOn(g, faceL(0.15, 0.15, 0, 1.15, 1.0), 0.35, 0.3, 10, '#4b2f1a');
    windowOn(g, faceR(0.15, 0.15, 12, 1.15, 1.0), 0.4, 3, 0.18, 6, true);
    gable(g, 0.15, 0.15, 24, 1.15, 1.0, 16, 'x', 'shingle', 0.08, 'timber', () => chimney(g, 0.3, 0.3, 26, 14));
    // wooden hoist (A-frame with rope and block)
    const a0 = proj(1.55, 0.35, 0), a1 = proj(1.85, 0.75, 0), top = proj(1.7, 0.55, 54);
    g.strokeStyle = '#5a3d22'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(a0[0], a0[1]); g.lineTo(top[0], top[1]); g.lineTo(a1[0], a1[1]); g.stroke();
    const arm = proj(1.35, 1.1, 50);
    g.lineWidth = 1.6; g.beginPath(); g.moveTo(top[0], top[1]); g.lineTo(arm[0], arm[1]); g.stroke();
    g.strokeStyle = '#c8b890'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(arm[0], arm[1]); g.lineTo(arm[0], arm[1] + 22); g.stroke();
    plainBox(g, 1.27, 1.03, 18, 0.16, 0.16, 6, '#a9a294');
    // cut stone, a block on the banker and tools
    for (const [x, y, z] of [[0.3, 1.45, 0], [0.62, 1.45, 0], [0.3, 1.45, 6], [0.94, 1.5, 0], [0.46, 1.72, 0]]) plainBox(g, x, y, z, 0.28, 0.22, 6, shade('#b0a99a', 0.92 + ((x * 7) % 1) * 0.12));
    plainBox(g, 1.35, 1.45, 0, 0.36, 0.32, 9, '#7a5634');
    plainBox(g, 1.4, 1.5, 9, 0.26, 0.22, 6, '#bdb6a8');
    const m = proj(1.62, 1.62, 18); g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m[0] + 6, m[1] - 5); g.stroke();
    g.fillStyle = '#8a8a8a'; g.fillRect(m[0] + 4, m[1] - 8, 4, 3);
  } },
  bakery: { extra: 60, draw(g) {
    ground(g, 0, 0, 2, 2, '#8a7a52', 14);
    box(g, 0.2, 0.2, 0, 1.15, 1.1, 20, 'timber');
    doorOn(g, faceL(0.2, 0.2, 0, 1.15, 1.1), 0.35, 0.28, 12);
    windowOn(g, faceR(0.2, 0.2, 0, 1.15, 1.1), 0.4, 8, 0.25, 7, true);
    gable(g, 0.2, 0.2, 20, 1.15, 1.1, 18, 'y', 'shingle', 0.08, 'timber', () => chimney(g, 0.35, 0.4, 22, 18));
    const p = proj(1.6, 1.25, 0);
    g.fillStyle = '#9a5a3e'; g.beginPath(); g.ellipse(p[0], p[1] - 2, 13, 8, 0, Math.PI, 0); g.lineTo(p[0] + 13, p[1]); g.ellipse(p[0], p[1], 13, 6, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#b06a48'; g.beginPath(); g.ellipse(p[0] - 3, p[1] - 6, 6, 3, 0, 0, 7); g.fill();
    g.fillStyle = '#e08a3a'; g.beginPath(); g.ellipse(p[0] - 3, p[1] - 1, 3.5, 3, 0, Math.PI, 0); g.fill();
    SPR.lights.push([p[0] - 3, p[1] - 2]);
    smokeAt(1.6, 1.25, 12);
    plainBox(g, 0.45, 1.5, 0, 0.6, 0.3, 6, '#7a5634');
    for (let i = 0; i < 4; i++) { const q = proj(0.55 + i * 0.13, 1.62, 6); g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(q[0], q[1] - 1, 3, 1.8, 0, 0, 7); g.fill(); }
  } },
  inn: { extra: 90, draw(g) {
    ground(g, 0, 0, 3, 3, '#8a7a52', 14);
    box(g, 0.35, 0.35, 0, 2.0, 1.6, 16, 'stone');
    box(g, 0.25, 0.25, 16, 2.2, 1.8, 18, 'timber');
    const L0 = faceL(0.35, 0.35, 0, 2.0, 1.6), R0 = faceR(0.35, 0.35, 0, 2.0, 1.6);
    const L1 = faceL(0.25, 0.25, 16, 2.2, 1.8), R1 = faceR(0.25, 0.25, 16, 2.2, 1.8);
    doorOn(g, L0, 0.85, 0.32, 11);
    for (const u of [0.3, 1.45]) windowOn(g, L0, u, 5, 0.28, 6, true);
    windowOn(g, R0, 0.6, 5, 0.28, 6, true);
    for (const u of [0.35, 0.95, 1.6]) windowOn(g, L1, u, 5, 0.24, 7, true);
    for (const u of [0.5, 1.2]) windowOn(g, R1, u, 5, 0.24, 7, true);
    gable(g, 0.25, 0.25, 34, 2.2, 1.8, 24, 'x', 'shingle', 0.12, 'timber', () => chimney(g, 1.9, 0.5, 38, 20));
    // sign
    line3(g, [2.65, 2.3, 0], [2.65, 2.3, 30], '#4a3020', 2.2);
    line3(g, [2.65, 2.3, 28], [2.65, 2.75, 28], '#4a3020', 1.6);
    poly(g, [[2.65, 2.42, 25], [2.65, 2.68, 25], [2.65, 2.68, 15], [2.65, 2.42, 15]], '#6e3226');
    const sp = proj(2.65, 2.55, 20); g.fillStyle = '#b89850'; g.fillRect(sp[0] - 2, sp[1] - 2, 4, 5);
    for (const [x, y] of [[0.6, 2.4], [1.5, 2.45]]) {
      plainBox(g, x, y, 0, 0.45, 0.3, 6, '#7a5634');
      plainBox(g, x, y + 0.38, 0, 0.45, 0.1, 3, '#6a4a2c');
      const m = proj(x + 0.2, y + 0.15, 6); g.fillStyle = '#b08a50'; g.fillRect(m[0] - 1.5, m[1] - 4, 3, 4);
    }
    barrel(g, 2.5, 1.0); barrel(g, 2.6, 1.3);
  } },
  chapel: { extra: 100, draw(g) {
    ground(g, 0, 0, 2, 2, '#8f8a6c', 12);
    box(g, 0.45, 0.2, 0, 1.1, 1.5, 24, 'sand');
    const R = faceR(0.45, 0.2, 0, 1.1, 1.5), L = faceL(0.45, 0.2, 0, 1.1, 1.5);
    for (const u of [0.3, 0.9]) windowOn(g, R, u, 8, 0.14, 10, true, true);
    doorOn(g, L, 0.4, 0.3, 13, '#5a3a20');
    windowOn(g, L, 0.48, 22, 0.14, 0.1, true, true);
    gable(g, 0.45, 0.2, 24, 1.1, 1.5, 20, 'y', 'slate', 0.08, 'sand');
    box(g, 0.87, 1.25, 38, 0.26, 0.26, 16, 'sand');
    pyramid(g, 0.87, 1.25, 54, 0.26, 0.26, 14, 'slate', 0.03);
    const t = proj(1.0, 1.38, 68);
    g.strokeStyle = '#a8894a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 9); g.moveTo(t[0] - 3, t[1] - 6); g.lineTo(t[0] + 3, t[1] - 6); g.stroke();
    bush(g, 0.25, 1.6, 4, '#4f6e2e'); bush(g, 1.75, 1.8, 4, '#4f6e2e');
  } },
  church: { extra: 150, draw(g) {
    ground(g, 0, 0, 3, 3, '#8f8a6c', 12);
    box(g, 0.45, 0.25, 0, 1.3, 2.2, 32, 'sand');
    const R = faceR(0.45, 0.25, 0, 1.3, 2.2), L = faceL(0.45, 0.25, 0, 1.3, 2.2);
    for (const u of [0.3, 0.85, 1.4]) windowOn(g, R, u, 9, 0.16, 14, true, true);
    doorOn(g, L, 0.48, 0.34, 16, '#5a3a20');
    gable(g, 0.45, 0.25, 32, 1.3, 2.2, 26, 'y', 'slate', 0.1, 'sand');
    box(g, 1.85, 1.6, 0, 0.85, 0.85, 66, 'sand');
    const TL = faceL(1.85, 1.6, 0, 0.85, 0.85), TR = faceR(1.85, 1.6, 0, 0.85, 0.85);
    windowOn(g, TL, 0.33, 46, 0.18, 12, false, true); windowOn(g, TR, 0.33, 46, 0.18, 12, false, true);
    windowOn(g, TL, 0.36, 20, 0.12, 10, true, true);
    doorOn(g, TL, 0.3, 0.25, 12, '#5a3a20');
    pyramid(g, 1.85, 1.6, 66, 0.85, 0.85, 50, 'slate', 0.05);
    const t = proj(2.275, 2.025, 116);
    g.strokeStyle = '#a8894a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 12); g.moveTo(t[0] - 4, t[1] - 8); g.lineTo(t[0] + 4, t[1] - 8); g.stroke();
    bush(g, 0.3, 2.7, 5, '#4f6e2e'); bush(g, 2.7, 0.5, 5, '#4f6e2e');
  } },
  cathedral: { extra: 210, draw(g) {
    ground(g, 0, 0, 4, 4, '#a09a84', 10);
    box(g, 0.6, 0.3, 0, 2.0, 2.45, 48, 'sand');
    const R = faceR(0.6, 0.3, 0, 2.0, 2.45);
    for (const u of [0.35, 0.95, 1.55]) windowOn(g, R, u, 14, 0.2, 20, true, true);
    for (const y of [0.55, 1.15, 1.75]) box(g, 2.6, y, 0, 0.2, 0.18, 36, 'sand');
    gable(g, 0.6, 0.3, 48, 2.0, 2.45, 34, 'y', 'slate', 0.12, 'sand');
    const tower = (x) => {
      box(g, x, 2.75, 0, 0.8, 0.8, 96, 'sand');
      const TL = faceL(x, 2.75, 0, 0.8, 0.8), TR = faceR(x, 2.75, 0, 0.8, 0.8);
      windowOn(g, TL, 0.3, 66, 0.2, 18, false, true); windowOn(g, TR, 0.3, 66, 0.2, 18, false, true);
      windowOn(g, TL, 0.32, 30, 0.16, 16, true, true);
      crenels(g, x, 2.75, 0.8, 0.8, 96, MAT.sand.base);
      pyramid(g, x + 0.1, 2.85, 96, 0.6, 0.6, 62, 'slate', 0.02);
      const t = proj(x + 0.4, 3.15, 158);
      g.strokeStyle = '#a8894a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0], t[1] - 11); g.moveTo(t[0] - 4, t[1] - 7); g.lineTo(t[0] + 4, t[1] - 7); g.stroke();
    };
    tower(0.35);
    box(g, 1.15, 2.75, 0, 1.25, 0.7, 72, 'sand');
    const FL = faceL(1.15, 2.75, 0, 1.25, 0.7);
    doorOn(g, FL, 0.4, 0.45, 24, '#5a3a20');
    const rc = FL(0.625, 50); const rs = proj(rc[0], rc[1], rc[2]);
    g.fillStyle = '#3a2a40'; g.beginPath(); g.ellipse(rs[0], rs[1], 9, 9, 0, 0, 7); g.fill();
    g.strokeStyle = '#b89850'; g.lineWidth = 1; g.stroke();
    for (let a = 0; a < 6.28; a += 0.785) { g.beginPath(); g.moveTo(rs[0], rs[1]); g.lineTo(rs[0] + Math.cos(a) * 9, rs[1] + Math.sin(a) * 9); g.stroke(); }
    SPR.lights.push(rs);
    poly(g, [FL(0, 72), FL(1.25, 72), FL(0.625, 92)], shade(MAT.sand.base, LIT.left), 'rgba(30,22,15,0.4)');
    tower(2.4);
  } },
};
let CLIMATE = 'vale';
const STONE_PAL = {
  desert: { stone: MAT.stone.pal.slice(), grey: MAT.grey.pal.slice(), sand: MAT.sand.pal.slice(), b: [MAT.stone.base, MAT.grey.base, MAT.sand.base] },
  vale: { stone: ['#b9b2a2', '#aba494', '#9e9787', '#b3ab9a', '#8f887a', '#a69e8c'], grey: ['#b2ab9c', '#a49d8e', '#979081', '#aca495', '#8a8376', '#9f9889'],
          sand: ['#c4b597', '#b8a88a', '#ab9c7e', '#bfb091'], b: ['#a8a090', '#a29b8c', '#b8aa8c'] },
};
function setArtClimate(c) {
  if (c === CLIMATE && ART._climInit) return;
  CLIMATE = c; ART._climInit = true;
  const P = STONE_PAL[c] || STONE_PAL.vale;
  MAT.stone.pal = P.stone; MAT.grey.pal = P.grey; MAT.sand.pal = P.sand;
  [MAT.stone.base, MAT.grey.base, MAT.sand.base] = P.b;
  for (const k in TEXC) delete TEXC[k];
  ART.cache = {}; ART.props = [];
  if (typeof SIM !== 'undefined' && SIM.buildings) for (const b of SIM.buildings) { b._gc = null; b._gsig = null; }
}
function getSprite(id, v) {
  const k = spriteKey(id, v);
  let s = ART.cache[k];
  if (!s) {
    const def = BUILDINGS[id], d = (CLIMATE !== 'desert' && DESIGNS_VALE[id]) || DESIGNS[id];
    const aw = def.aw || def.w, ah = def.ah || def.h;
    s = ART.cache[k] = makeSprite(aw, ah, d.extra, 1000 + id.length * 97 + (v | 0) * 13, (g) => d.draw(g, v), def.w / (2 * aw));
  }
  return s;
}

// ---------- trees, rocks ----------
function makeConifer(seed, scale) {
  const c = makeCanvas(70, 110), g = c.getContext('2d'); AR = mulberry32(seed);
  const bx = 35, by = 100;
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(bx + 6, by - 1, 15 * scale, 6 * scale, 0, 0, 7); g.fill();
  g.fillStyle = '#4a321e'; g.fillRect(bx - 2, by - 12 * scale, 4, 12 * scale);
  const H = (55 + AR() * 20) * scale, tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers, yb = by - 8 * scale - H * t0 * 0.85, w = (17 - i * 2.6) * scale, ht = H * 0.34;
    const col = shade('#2e5a30', 0.85 + AR() * 0.25);
    g.fillStyle = col; g.beginPath(); g.moveTo(bx - w, yb);
    for (let k = 1; k < 6; k++) g.lineTo(bx - w + (w * 2 * k) / 6, yb + (k % 2 ? 3 : 0));
    g.lineTo(bx + w, yb); g.lineTo(bx, yb - ht); g.closePath(); g.fill();
    g.fillStyle = 'rgba(160,200,120,0.22)'; g.beginPath(); g.moveTo(bx - w, yb); g.lineTo(bx - 1, yb - ht); g.lineTo(bx - w * 0.3, yb); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,20,0,0.25)'; g.beginPath(); g.moveTo(bx + w, yb); g.lineTo(bx + 1, yb - ht); g.lineTo(bx + w * 0.4, yb); g.closePath(); g.fill();
  }
  return { c, ax: bx, ay: by };
}
function makeDeciduous(seed, scale) {
  const c = makeCanvas(80, 100), g = c.getContext('2d'); AR = mulberry32(seed);
  const bx = 40, by = 92;
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(bx + 7, by - 1, 19 * scale, 7 * scale, 0, 0, 7); g.fill();
  g.fillStyle = '#56391f'; g.beginPath(); g.moveTo(bx - 3, by); g.lineTo(bx - 1.5, by - 22 * scale); g.lineTo(bx + 1.5, by - 22 * scale); g.lineTo(bx + 3, by); g.fill();
  const cy = by - 36 * scale, base = pick(['#4c7d30', '#567f2e', '#4a7538', '#5e8a34']);
  const blobs = [];
  for (let i = 0; i < 16; i++) { const a = AR() * 6.28, d = AR() * 13 * scale; blobs.push([bx + Math.cos(a) * d * 1.1, cy + Math.sin(a) * d * 0.8, (7 + AR() * 5) * scale]); }
  blobs.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r] of blobs) {
    const f = 0.72 + (x < bx ? 0.18 : 0) + (y < cy ? 0.14 : -0.06) + AR() * 0.1;
    g.fillStyle = shade(base, f); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(200,230,140,0.25)'; g.fillRect(bx - 16 * scale + AR() * 22 * scale, cy - 14 * scale + AR() * 18 * scale, 2, 1.5); }
  return { c, ax: bx, ay: by };
}
function makeRock(seed, base, big) {
  const c = makeCanvas(70, 50), g = c.getContext('2d'); AR = mulberry32(seed);
  const bx = 35, by = 40, n = big ? 3 : 2;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(bx + 3, by, 20, 7, 0, 0, 7); g.fill();
  for (let k = 0; k < n; k++) {
    const ox = bx + (AR() - 0.5) * 22, oy = by - AR() * 4, r = 8 + AR() * (big ? 9 : 5);
    const pts = []; for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; pts.push([ox + Math.cos(a) * r * (0.8 + AR() * 0.3), oy + Math.sin(a) * r * (0.9 + AR() * 0.5)]); }
    g.fillStyle = shade(base, 0.85); g.beginPath(); g.moveTo(ox - r, oy); pts.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(ox + r, oy); g.closePath(); g.fill();
    g.fillStyle = shade(base, 1.1); g.beginPath(); g.moveTo(ox - r * 0.8, oy - 2); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.lineTo(ox, oy - 3); g.closePath(); g.fill();
    g.fillStyle = shade(base, 0.62); g.beginPath(); g.moveTo(ox, oy); g.lineTo(pts[4][0], pts[4][1]); g.lineTo(pts[5][0], pts[5][1]); g.lineTo(ox + r, oy); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(20,15,10,0.35)'; g.lineWidth = 0.8; g.stroke();
  }
  return { c, ax: bx, ay: by };
}
function initArt() {
  for (let i = 0; i < 6; i++) ART.conifers.push(makeConifer(100 + i, 0.85 + i * 0.05));
  for (let i = 0; i < 6; i++) ART.trees.push(makeDeciduous(200 + i, 0.85 + i * 0.05));
  for (let i = 0; i < 6; i++) ART.rocks.push(makeRock(300 + i, '#9b978d', i % 2 === 0));
  for (let i = 0; i < 4; i++) ART.ironRocks.push(makeRock(400 + i, '#8b5a44', i % 2 === 0));
  { const c = makeCanvas(30, 20), g = c.getContext('2d'); g.fillStyle = '#5a3d22'; g.beginPath(); g.ellipse(15, 13, 5, 2.5, 0, 0, 7); g.fill(); g.fillRect(10, 8, 10, 5); g.fillStyle = '#d6ae72'; g.beginPath(); g.ellipse(15, 8, 5, 2.5, 0, 0, 7); g.fill(); ART.stump = { c, ax: 15, ay: 13 }; }
  makeResIcons();
}

// ---------- people ----------
const SKIN = ['#e8c4a0', '#d9a87e', '#c48a62', '#a86e4a'];
function drawPerson(g, sx, sy, o) {
  const t = o.t || 0, f = o.face || 1, moving = o.moving;
  const sw = moving ? Math.sin(t * 11) : 0;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(sx, sy, 5, 2, 0, 0, 7); g.fill();
  let bob = moving ? Math.abs(Math.sin(t * 11)) * 1 : 0;
  let bend = 0;
  if (o.anim === 'tend' || o.anim === 'harvest') bend = 3 + Math.sin(t * 5) * 1.5;
  const hip = sy - 7 - bob;
  // legs
  g.strokeStyle = '#3b2e22'; g.lineWidth = 1.8;
  g.beginPath(); g.moveTo(sx - 1.2, hip); g.lineTo(sx - 1.2 + sw * 2.5 * f, sy - 0.5);
  g.moveTo(sx + 1.2, hip); g.lineTo(sx + 1.2 - sw * 2.5 * f, sy - 0.5); g.stroke();
  const sh = hip - 7 + bend * 0.4, hx = sx + bend * f;
  // back arm
  const armSw = moving ? -sw * 2.5 : 0;
  g.strokeStyle = shade(o.tunic, 0.7); g.lineWidth = 1.7;
  g.beginPath(); g.moveTo(hx - 2 * f, sh + 1); g.lineTo(hx - 2 * f - armSw * f, sh + 7); g.stroke();
  // body
  g.fillStyle = o.tunic;
  g.beginPath(); g.moveTo(sx - 3.6, hip + 1.5); g.lineTo(hx - 2.6, sh); g.lineTo(hx + 2.6, sh); g.lineTo(sx + 3.6, hip + 1.5); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.moveTo(sx + 0.5, hip + 1.5); g.lineTo(hx + 1, sh); g.lineTo(hx + 2.6, sh); g.lineTo(sx + 3.6, hip + 1.5); g.closePath(); g.fill();
  g.fillStyle = '#4a3420'; g.fillRect(sx - 3, hip - 1, 6, 1.2);
  // head
  g.fillStyle = o.skin || SKIN[0]; g.beginPath(); g.arc(hx, sh - 3, 2.6, 0, 7); g.fill();
  if (o.hood) { g.fillStyle = o.hood; g.beginPath(); g.arc(hx, sh - 3.8, 2.8, Math.PI, 0); g.fill(); }
  else { g.fillStyle = o.hair || '#4a3020'; g.beginPath(); g.arc(hx - 0.4 * f, sh - 4, 2.5, Math.PI * 0.9, Math.PI * 2.05); g.fill(); }
  // front arm / tool
  g.strokeStyle = o.tunic; g.lineWidth = 1.8;
  const ax = hx + 2 * f, ay = sh + 1;
  if (o.anim === 'chop' || o.anim === 'hammer' || o.anim === 'dig') {
    const a = -1.2 + Math.abs(Math.sin(t * 7)) * 2.2;
    const ex = ax + Math.cos(a) * 6 * f, ey = ay - Math.sin(a) * 6;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + Math.cos(a) * 6 * f, ey - Math.sin(a) * 6); g.stroke();
    g.fillStyle = '#b0b0b0'; g.fillRect(ex + Math.cos(a) * 6 * f - 1.5, ey - Math.sin(a) * 6 - 1.5, 3, 3);
  } else if (o.anim === 'preach') {
    const a = 0.8 + Math.sin(t * 2) * 0.4;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + Math.cos(a) * 6 * f, ay - Math.sin(a) * 6); g.stroke();
  } else if (o.carry) {
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - 0.5 * f, sh - 3); g.stroke();
  } else {
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + armSw * f, ay + 6); g.stroke();
  }
  if (o.carry) drawCarry(g, hx, sh - 6, o.carry, f);
  if (o.weapon) { g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(hx + 3 * f, sy); g.lineTo(hx + 3 * f, sh - 10); g.stroke(); g.fillStyle = '#c8c8c8'; g.beginPath(); g.moveTo(hx + 3 * f, sh - 14); g.lineTo(hx + 1.5 * f, sh - 10); g.lineTo(hx + 4.5 * f, sh - 10); g.fill(); }
}
function drawSoldier(g, sx, sy, o) {
  const archer = o.kind === 'archer';
  drawPerson(g, sx, sy, { tunic: archer ? '#3f6a3a' : '#8e2b2b', skin: o.skin, hair: o.hair, t: o.t, face: o.face, moving: o.moving, anim: 'idle', hood: '#8d929a', weapon: !archer });
  const f = o.face || 1, bob = o.moving ? Math.abs(Math.sin(o.t * 11)) : 0;
  const hip = sy - 7 - bob, sh = hip - 7;
  // helmet brim + tabard cross
  g.fillStyle = '#6d7279'; g.fillRect(sx - 3.3, sh - 4.2, 6.6, 1.2);
  g.fillStyle = archer ? '#d8c890' : '#e8d070'; g.fillRect(sx - 0.6, sh + 1, 1.2, 6); g.fillRect(sx - 2.2, sh + 2.6, 4.4, 1.1);
  if (archer) {
    const bx = sx - 3.5 * f;
    g.strokeStyle = '#6a4a2c'; g.lineWidth = 1.3; g.beginPath(); g.arc(bx, sh + 2, 7, f > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, f > 0 ? Math.PI * 1.4 : Math.PI * 0.4); g.stroke();
    g.strokeStyle = 'rgba(230,220,200,0.7)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(bx + Math.cos(Math.PI * 0.6) * 7 * f, sh + 2 + Math.sin(Math.PI * 0.6) * 7); g.lineTo(bx + Math.cos(Math.PI * 0.6) * 7 * f, sh + 2 - Math.sin(Math.PI * 0.6) * 7); g.stroke();
    g.fillStyle = '#5a3d22'; g.fillRect(sx + 2 * f - 1, sh - 1, 2.2, 7);
  } else {
    // kite shield
    const x = sx - 2.6 * f;
    g.fillStyle = '#c8c0a8'; g.beginPath(); g.moveTo(x - 3, sh + 0.5); g.lineTo(x + 3, sh + 0.5); g.lineTo(x + 3, sh + 5); g.lineTo(x, sh + 9.5); g.lineTo(x - 3, sh + 5); g.closePath(); g.fill();
    g.fillStyle = '#8e2b2b'; g.beginPath(); g.moveTo(x - 2, sh + 1.5); g.lineTo(x + 2, sh + 1.5); g.lineTo(x + 2, sh + 5); g.lineTo(x, sh + 8); g.lineTo(x - 2, sh + 5); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,20,10,0.6)'; g.lineWidth = 0.6; g.stroke();
  }
}
function drawKing(g, sx, sy, o) {
  g.save(); g.translate(sx, sy); g.scale(1.18, 1.18); g.translate(-sx, -sy);
  const f = o.face || 1, bob = o.moving ? Math.abs(Math.sin((o.t || 0) * 7)) : 0;
  const hip = sy - 7 - bob, sh = hip - 7;
  // cape flowing behind
  const sway = Math.sin((o.t || 0) * 3) * 0.8;
  g.fillStyle = '#9b1f2a';
  g.beginPath(); g.moveTo(sx - 3 * f, sh); g.lineTo(sx + 2.5 * f, sh); g.lineTo(sx + 3 * f - 1.5 * f + sway, sy - 0.5); g.lineTo(sx - 4.5 * f + sway, sy); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(sx - 3 * f, sh); g.lineTo(sx - 1 * f, sh); g.lineTo(sx - 2 * f + sway, sy); g.lineTo(sx - 4.5 * f + sway, sy); g.closePath(); g.fill();
  drawPerson(g, sx, sy, { tunic: '#4b2a6e', skin: '#e2b894', hair: '#8a7a6a', t: (o.t || 0) * 0.65, face: f, moving: o.moving, anim: 'idle' });
  // long robe hem, ermine collar and trim
  g.fillStyle = '#4b2a6e'; g.beginPath(); g.moveTo(sx - 3.8, hip + 1); g.lineTo(sx + 3.8, hip + 1); g.lineTo(sx + 3.2, sy - 1.5); g.lineTo(sx - 3.2, sy - 1.5); g.closePath(); g.fill();
  g.fillStyle = '#f2ece0'; g.fillRect(sx - 3.4, sy - 2.6, 6.8, 1.3); g.fillRect(sx - 3, sh - 0.6, 6, 1.6);
  g.fillStyle = '#222'; for (const dx of [-2, 0, 2]) g.fillRect(sx + dx, sy - 2.2, 0.6, 0.6); g.fillRect(sx - 1, sh - 0.2, 0.6, 0.6);
  // gold belt
  g.fillStyle = '#d9a93a'; g.fillRect(sx - 3, hip - 1, 6, 1.2);
  // beard
  g.fillStyle = '#9a8a78'; g.beginPath(); g.moveTo(sx - 1.6 + f, sh - 2.4); g.lineTo(sx + 1.6 + f, sh - 2.4); g.lineTo(sx + 0.4 * f, sh + 0.6); g.closePath(); g.fill();
  // crown
  const cx = sx, cy = sh - 5.4;
  g.fillStyle = '#f0c040';
  g.beginPath(); g.moveTo(cx - 3, cy + 1.6); g.lineTo(cx - 3, cy - 1); g.lineTo(cx - 1.8, cy + 0.2); g.lineTo(cx - 0.6, cy - 1.8); g.lineTo(cx + 0.6, cy + 0.2); g.lineTo(cx + 1.8, cy - 1.8); g.lineTo(cx + 3, cy - 1); g.lineTo(cx + 3, cy + 1.6); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(120,70,0,0.8)'; g.lineWidth = 0.5; g.stroke();
  g.fillStyle = '#d02838'; g.fillRect(cx - 0.6, cy + 0.2, 1.2, 1.1);
  // sceptre
  g.strokeStyle = '#d9a93a'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(sx + 3 * f, sh + 7); g.lineTo(sx + 4.5 * f, sh - 4); g.stroke();
  g.fillStyle = '#f6d36a'; g.beginPath(); g.arc(sx + 4.6 * f, sh - 4.8, 1.3, 0, 7); g.fill();
  g.restore();
}
function drawCarry(g, x, y, res, f) {
  switch (res) {
    case 'wood': g.fillStyle = '#9a6a3a'; g.fillRect(x - 6, y - 1, 12, 3); g.fillRect(x - 5, y - 3.5, 11, 2.8); g.fillStyle = '#d6ae72'; g.fillRect(x + 5 * f - 1, y - 3, 2, 5); break;
    case 'stone': g.fillStyle = '#b9b4a8'; g.fillRect(x - 4, y - 4, 8, 6); g.fillStyle = '#8f8a80'; g.fillRect(x, y - 4, 4, 6); break;
    case 'iron': g.fillStyle = '#6a6e74'; g.fillRect(x - 4, y - 2, 8, 3); g.fillStyle = '#8a4a32'; g.fillRect(x - 3, y - 4, 6, 2); break;
    case 'apples': g.fillStyle = '#7a5634'; g.fillRect(x - 4, y - 2, 8, 4); g.fillStyle = '#c63a2a'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x - 2.5 + i * 2.5, y - 2.5, 1.6, 0, 7); g.fill(); } break;
    case 'cheese': g.fillStyle = '#cfae52'; g.beginPath(); g.ellipse(x, y - 1, 4.5, 3, 0, 0, 7); g.fill(); g.fillStyle = '#c8a83a'; g.fillRect(x - 4.5, y - 1, 9, 2); break;
    case 'bread': g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(x, y - 1, 5, 2.6, 0, 0, 7); g.fill(); g.strokeStyle = '#8a5a25'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(x - 2, y - 2); g.lineTo(x - 1, y); g.moveTo(x + 1, y - 2); g.lineTo(x + 2, y); g.stroke(); break;
    case 'peaches': g.fillStyle = '#7a5634'; g.fillRect(x - 4, y - 2, 8, 4); for (let i = 0; i < 3; i++) { g.fillStyle = i % 2 ? '#e8704a' : '#f0a05a'; g.beginPath(); g.arc(x - 2.5 + i * 2.5, y - 2.5, 1.8, 0, 7); g.fill(); } break;
    case 'applepie': case 'peachpie': g.fillStyle = '#b8743a'; g.beginPath(); g.ellipse(x, y - 1, 5, 2.6, 0, 0, 7); g.fill(); g.fillStyle = res === 'peachpie' ? '#e8a050' : '#d8a868'; g.beginPath(); g.ellipse(x, y - 1.8, 4, 1.8, 0, 0, 7); g.fill(); break;
    case 'fish': g.fillStyle = '#9aa8b0'; g.beginPath(); g.ellipse(x, y - 1.5, 4.5, 1.8, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(x + 4, y - 1.5); g.lineTo(x + 6.5, y - 3.5); g.lineTo(x + 6.5, y + 0.5); g.fill(); g.fillStyle = '#6a7880'; g.fillRect(x - 3, y - 2.6, 5, 0.8); break;
    case 'pots': g.fillStyle = '#b8683a'; g.beginPath(); g.ellipse(x, y - 2, 3.2, 3.6, 0, 0, 7); g.fill(); g.fillStyle = '#8a4a2a'; g.fillRect(x - 1.5, y - 6.5, 3, 1.4); break;
    case 'cloth': case 'clothes': g.fillStyle = res === 'cloth' ? '#7a3a5a' : '#2a4a8a'; g.fillRect(x - 5, y - 3, 10, 4); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x - 5, y - 3, 10, 1); break;
    case 'meat': case 'pigs': g.fillStyle = '#b86a4a'; g.beginPath(); g.ellipse(x, y - 1.5, 3.5, 2.6, 0.3, 0, 7); g.fill(); g.fillStyle = '#e8d8c0'; g.fillRect(x + 2.5, y - 3, 2.5, 1.2); break;
    case 'veg': g.fillStyle = '#7a5634'; g.fillRect(x - 4, y - 2, 8, 4); g.fillStyle = '#6f9a3a'; g.beginPath(); g.arc(x - 1.5, y - 3, 2.2, 0, 7); g.fill(); g.fillStyle = '#e07a2a'; g.fillRect(x + 1, y - 4, 1.4, 3); break;
    case 'candles': g.fillStyle = '#f2ead0'; for (let i = 0; i < 4; i++) g.fillRect(x - 3 + i * 1.8, y - 6, 1.1, 6); break;
    case 'honey': g.fillStyle = '#9a6a3a'; g.beginPath(); g.ellipse(x, y - 2.5, 3, 3.6, 0, 0, 7); g.fill(); g.fillStyle = '#e8b030'; g.fillRect(x - 2, y - 6.4, 4, 1.2); break;
    case 'wool': case 'herbs': case 'hides': case 'leather': g.fillStyle = { wool: '#efe8dc', herbs: '#5a8a4a', hides: '#a87a4a', leather: '#6a4a2a' }[res]; g.beginPath(); g.ellipse(x, y - 1.5, 4.5, 3, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(60,40,20,0.4)'; g.lineWidth = 0.6; g.stroke(); break;
    case 'cider':
    case 'ale': g.fillStyle = '#8b6339'; g.beginPath(); g.ellipse(x, y - 1, 3.5, 4.5, 0, 0, 7); g.fill(); g.strokeStyle = '#3a3a3a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - 3.5, y - 2); g.lineTo(x + 3.5, y - 2); g.moveTo(x - 3.5, y + 1); g.lineTo(x + 3.5, y + 1); g.stroke(); break;
    case 'hops': g.fillStyle = '#7ab04a'; g.beginPath(); g.ellipse(x, y - 1, 4.5, 3.5, 0, 0, 7); g.fill(); g.fillStyle = '#c9e08a'; g.beginPath(); g.arc(x - 1, y - 2, 1.2, 0, 7); g.fill(); break;
    default: g.fillStyle = res === 'flour' ? '#cfc4a8' : '#b8a57c'; g.beginPath(); g.ellipse(x, y - 1, 4, 4.2, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(80,60,30,0.5)'; g.lineWidth = 0.6; g.stroke(); break;
  }
}
function drawCow(g, sx, sy, f, t, moving) {
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(sx, sy, 8, 3, 0, 0, 7); g.fill();
  const lg = moving ? Math.sin(t * 8) * 1.5 : 0;
  g.strokeStyle = '#4a3a2a'; g.lineWidth = 1.5;
  for (const dx of [-5, -3, 3, 5]) { g.beginPath(); g.moveTo(sx + dx, sy - 5); g.lineTo(sx + dx + (dx < 0 ? lg : -lg), sy); g.stroke(); }
  g.fillStyle = '#efe9dc'; g.beginPath(); g.ellipse(sx, sy - 7, 7.5, 4, 0, 0, 7); g.fill();
  g.fillStyle = '#4a3a2a'; g.beginPath(); g.ellipse(sx - 2, sy - 8, 2.5, 1.8, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(sx + 3, sy - 6, 2, 1.5, 0, 0, 7); g.fill();
  g.fillStyle = '#e4ddce'; g.beginPath(); g.ellipse(sx + 7.5 * f, sy - 8, 3, 2.4, 0, 0, 7); g.fill();
  g.fillStyle = '#d8a090'; g.beginPath(); g.ellipse(sx + 9.5 * f, sy - 7.5, 1.5, 1.4, 0, 0, 7); g.fill();
}

// ---------- icons ----------
function spriteIcon(id) {
  if (ART.icons[id]) return ART.icons[id];
  const s = getSprite(id, (id === 'wheatfarm' || id === 'hopfarm' || id === 'orchard' || id === 'peachorchard' || id === 'veggarden' || id === 'herbgarden' || id === 'apiary') ? 3 : (BUILDINGS[id].drag && id !== 'path' ? 10 : undefined));
  const c = makeCanvas(72, 60), g = c.getContext('2d');
  if (id === 'path') {
    g.translate(36, 22); poly(g, [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], '#a08a5c');
    poly(g, [[-0.6, 0.4, 0], [0.4, 0.4, 0], [0.4, 1.4, 0], [-0.6, 1.4, 0]], '#a08a5c');
  } else {
    const sc = Math.min(68 / s.c.width, 56 / s.c.height, 1.1);
    g.drawImage(s.c, (72 - s.c.width * sc) / 2, (60 - s.c.height * sc) / 2 + 2, s.c.width * sc, s.c.height * sc);
  }
  return (ART.icons[id] = c.toDataURL());
}
function makeResIcons() {
  const draw = (k, fn) => { const c = makeCanvas(20, 20), g = c.getContext('2d'); g.lineJoin = 'round'; fn(g); ART.resIcons[k] = c.toDataURL(); };
  draw('gold', g => { g.fillStyle = '#8a6a1a'; g.beginPath(); g.arc(10, 11, 7, 0, 7); g.fill(); g.fillStyle = '#e8c04a'; g.beginPath(); g.arc(10, 10, 6.5, 0, 7); g.fill(); g.fillStyle = '#fff0a0'; g.beginPath(); g.arc(8, 8, 2, 0, 7); g.fill(); g.strokeStyle = '#a8801a'; g.lineWidth = 1; g.beginPath(); g.arc(10, 10, 4, 0, 7); g.stroke(); });
  draw('pop', g => { g.fillStyle = '#e8c4a0'; g.beginPath(); g.arc(10, 6, 3.5, 0, 7); g.fill(); g.fillStyle = '#6a8ab0'; g.beginPath(); g.moveTo(4, 18); g.lineTo(6, 10); g.lineTo(14, 10); g.lineTo(16, 18); g.fill(); });
  draw('food', g => { g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(9, 12, 7, 4, 0, 0, 7); g.fill(); g.fillStyle = '#c63a2a'; g.beginPath(); g.arc(14, 8, 3.5, 0, 7); g.fill(); g.fillStyle = '#3f7a2a'; g.fillRect(14, 3, 1.5, 3); });
  draw('spears', g => { g.lineCap = 'round'; for (const [x, c] of [[5, '#7a5634'], [10, '#8a6440'], [15, '#7a5634']]) { g.strokeStyle = c; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 2, 19); g.lineTo(x + 1, 6); g.stroke(); g.fillStyle = '#c8ccd0'; g.beginPath(); g.moveTo(x + 1.6, 1); g.lineTo(x - 0.6, 6.5); g.lineTo(x + 2.6, 6.8); g.closePath(); g.fill(); } });
  draw('bows', g => { g.lineCap = 'round'; g.strokeStyle = '#7a5030'; g.lineWidth = 2.2; g.beginPath(); g.arc(4, 10, 9, -1.15, 1.15); g.stroke(); g.strokeStyle = '#e8dcc0'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(7.7, 1.8); g.lineTo(7.7, 18.2); g.stroke(); g.strokeStyle = '#6a4a2a'; g.lineWidth = 1; g.beginPath(); g.moveTo(3, 10); g.lineTo(18, 10); g.stroke(); g.fillStyle = '#c8ccd0'; g.beginPath(); g.moveTo(19.5, 10); g.lineTo(16.5, 8.4); g.lineTo(16.5, 11.6); g.fill(); g.fillStyle = '#b8402a'; g.fillRect(3, 8.6, 2.6, 2.8); });
  draw('swords', g => { g.lineCap = 'round'; g.strokeStyle = '#d8dce0'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(5, 15); g.lineTo(16.5, 3.5); g.stroke(); g.strokeStyle = '#8a9098'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(6, 14.5); g.lineTo(16.5, 4); g.stroke(); g.strokeStyle = '#b08a3a'; g.lineWidth = 2; g.beginPath(); g.moveTo(3, 12); g.lineTo(8, 17); g.stroke(); g.strokeStyle = '#5a3a22'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(5.2, 14.8); g.lineTo(2.6, 17.4); g.stroke(); g.fillStyle = '#c8a040'; g.beginPath(); g.arc(2.2, 17.8, 1.4, 0, 7); g.fill(); });
  draw('wood', g => { for (const [y, x] of [[12, 3], [12, 9], [7, 6]]) { g.fillStyle = '#8b6339'; g.fillRect(x, y - 2, 9, 5); g.fillStyle = '#d6ae72'; g.beginPath(); g.ellipse(x + 9, y + 0.5, 2, 2.5, 0, 0, 7); g.fill(); } });
  draw('stone', g => { g.fillStyle = '#c0bbb0'; g.fillRect(3, 6, 14, 10); g.fillStyle = '#8f8a80'; g.fillRect(12, 6, 5, 10); g.fillStyle = '#d8d4ca'; g.fillRect(3, 6, 14, 2); });
  draw('iron', g => { g.fillStyle = '#5a5e66'; g.beginPath(); g.moveTo(2, 15); g.lineTo(5, 8); g.lineTo(18, 8); g.lineTo(16, 15); g.fill(); g.fillStyle = '#8a9098'; g.beginPath(); g.moveTo(5, 8); g.lineTo(7, 5); g.lineTo(18, 5); g.lineTo(18, 8); g.fill(); });
  draw('wheat', g => { g.strokeStyle = '#b8902a'; g.lineWidth = 1.2; for (const x of [6, 10, 14]) { g.beginPath(); g.moveTo(10, 19); g.lineTo(x, 5); g.stroke(); g.fillStyle = '#e8c860'; g.beginPath(); g.ellipse(x, 6, 1.6, 3.5, 0, 0, 7); g.fill(); } });
  draw('flour', g => { g.fillStyle = '#efe8d8'; g.beginPath(); g.ellipse(10, 12, 7, 7, 0, 0, 7); g.fill(); g.fillStyle = '#c8b890'; g.fillRect(7, 3, 6, 3); g.strokeStyle = '#a89870'; g.stroke(); });
  draw('hops', g => { g.fillStyle = '#7ab04a'; g.beginPath(); g.ellipse(10, 11, 5, 7, 0, 0, 7); g.fill(); g.strokeStyle = '#4f7a2a'; g.lineWidth = 0.8; for (let y = 6; y < 17; y += 3) { g.beginPath(); g.moveTo(6, y); g.lineTo(14, y + 1); g.stroke(); } });
  draw('ale', g => { g.fillStyle = '#8b6339'; g.fillRect(4, 6, 10, 12); g.strokeStyle = '#8b6339'; g.lineWidth = 2; g.beginPath(); g.arc(15, 12, 3, -1.5, 1.5); g.stroke(); g.fillStyle = '#f4ecd0'; g.beginPath(); g.ellipse(9, 6, 6, 2.5, 0, 0, 7); g.fill(); });
  draw('apples', g => { g.fillStyle = '#c63a2a'; g.beginPath(); g.arc(10, 12, 6.5, 0, 7); g.fill(); g.fillStyle = '#e86a5a'; g.beginPath(); g.arc(8, 10, 2, 0, 7); g.fill(); g.fillStyle = '#3f7a2a'; g.beginPath(); g.ellipse(12, 4, 3, 1.5, -0.5, 0, 7); g.fill(); });
  draw('cheese', g => { g.fillStyle = '#e8c95a'; g.beginPath(); g.moveTo(2, 15); g.lineTo(18, 15); g.lineTo(18, 9); g.lineTo(4, 7); g.fill(); g.fillStyle = '#f4dc80'; g.beginPath(); g.moveTo(4, 7); g.lineTo(18, 9); g.lineTo(16, 5); g.fill(); g.fillStyle = '#c8a83a'; g.beginPath(); g.arc(9, 12, 1.4, 0, 7); g.fill(); });
  draw('bread', g => { g.fillStyle = '#c08a45'; g.beginPath(); g.ellipse(10, 12, 8, 5, 0, 0, 7); g.fill(); g.strokeStyle = '#8a5a25'; g.lineWidth = 1; for (const x of [6, 10, 14]) { g.beginPath(); g.moveTo(x - 1, 9); g.lineTo(x + 1, 13); g.stroke(); } });
  draw('peaches', g => { g.fillStyle = '#f0a05a'; g.beginPath(); g.arc(10, 12, 6.5, 0, 7); g.fill(); g.fillStyle = '#e0603e'; g.beginPath(); g.arc(12.5, 13, 4, 0, 7); g.fill(); g.strokeStyle = 'rgba(150,60,30,0.6)'; g.lineWidth = 0.8; g.beginPath(); g.arc(7, 12, 5, -1, 1); g.stroke(); g.fillStyle = '#3f7a2a'; g.beginPath(); g.ellipse(12, 4.5, 3, 1.5, -0.5, 0, 7); g.fill(); });
  const pieIcon = (fill) => g => { g.fillStyle = '#9a5a2a'; g.beginPath(); g.ellipse(10, 13, 9, 4.5, 0, 0, 7); g.fill(); g.fillStyle = '#d89a50'; g.beginPath(); g.ellipse(10, 11, 8.5, 4, 0, 0, 7); g.fill(); g.fillStyle = fill; for (const [x, y] of [[6, 10], [10, 9.5], [14, 10], [8, 12], [12, 12]]) { g.beginPath(); g.arc(x, y, 1.1, 0, 7); g.fill(); } g.strokeStyle = '#a8662a'; g.lineWidth = 0.9; for (const x of [6, 10, 14]) { g.beginPath(); g.moveTo(x - 1.5, 8); g.lineTo(x + 1.5, 14); g.stroke(); } };
  draw('applepie', pieIcon('#c63a2a'));
  draw('peachpie', pieIcon('#f08a3a'));
  draw('veg', g => { g.fillStyle = '#e07a2a'; g.beginPath(); g.moveTo(13, 5); g.lineTo(17, 6); g.lineTo(9, 18); g.closePath(); g.fill(); g.strokeStyle = '#4f8a2a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(15, 5.5); g.lineTo(17, 1); g.moveTo(15, 5.5); g.lineTo(19, 3); g.stroke(); g.fillStyle = '#6f9a3a'; g.beginPath(); g.arc(7, 12, 5.5, 0, 7); g.fill(); g.fillStyle = '#9ac25a'; g.beginPath(); g.arc(6, 11, 2.6, 0, 7); g.fill(); });
  draw('fish', g => { g.fillStyle = '#8a9aa4'; g.beginPath(); g.ellipse(9, 10, 7, 3.6, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(15, 10); g.lineTo(19.5, 6); g.lineTo(19.5, 14); g.closePath(); g.fill(); g.fillStyle = '#c0ccd2'; g.beginPath(); g.ellipse(8, 9, 5, 1.4, 0, 0, 7); g.fill(); g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(4.5, 9.5, 0.9, 0, 7); g.fill(); });
  draw('honey', g => { g.fillStyle = '#9a6a3a'; g.beginPath(); g.ellipse(10, 12, 6.5, 6.5, 0, 0, 7); g.fill(); g.fillStyle = '#e8b030'; g.beginPath(); g.ellipse(10, 6, 5.5, 2, 0, 0, 7); g.fill(); g.fillStyle = '#d8c090'; g.fillRect(5, 3.5, 10, 2); g.fillStyle = '#f0c040'; g.beginPath(); g.moveTo(8, 7); g.lineTo(9, 13); g.lineTo(10, 7); g.fill(); });
  draw('meat', g => { g.fillStyle = '#b05a40'; g.beginPath(); g.ellipse(9, 11, 7, 5.5, 0.4, 0, 7); g.fill(); g.fillStyle = '#d88a70'; g.beginPath(); g.ellipse(8, 10, 4, 3, 0.4, 0, 7); g.fill(); g.fillStyle = '#efe4d0'; g.fillRect(14, 3, 3, 6); g.beginPath(); g.arc(15.5, 3, 2, 0, 7); g.fill(); });
  draw('cider', g => { g.fillStyle = '#c89a3a'; g.beginPath(); g.moveTo(5, 5); g.lineTo(15, 5); g.lineTo(13.5, 18); g.lineTo(6.5, 18); g.closePath(); g.fill(); g.fillStyle = '#f0d070'; g.fillRect(6, 6, 8, 3); g.fillStyle = '#c63a2a'; g.beginPath(); g.arc(15, 4, 2.8, 0, 7); g.fill(); g.fillStyle = '#3f7a2a'; g.fillRect(15, 0.5, 1.5, 2); });
  draw('pigs', g => { g.fillStyle = '#e0a090'; g.beginPath(); g.ellipse(9, 12, 7, 5, 0, 0, 7); g.fill(); g.beginPath(); g.arc(15.5, 10, 3.5, 0, 7); g.fill(); g.fillStyle = '#c87a70'; g.beginPath(); g.ellipse(18, 11, 1.6, 1.4, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(14, 7.5); g.lineTo(15, 4.5); g.lineTo(16.5, 7); g.fill(); g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(16, 9.5, 0.7, 0, 7); g.fill(); });
  draw('hides', g => { g.fillStyle = '#a87a4a'; g.beginPath(); g.moveTo(3, 4); g.lineTo(9, 6); g.lineTo(17, 3); g.lineTo(15, 10); g.lineTo(18, 17); g.lineTo(10, 15); g.lineTo(2, 17); g.lineTo(5, 10); g.closePath(); g.fill(); g.fillStyle = 'rgba(80,50,20,0.35)'; g.beginPath(); g.arc(10, 10, 3, 0, 7); g.fill(); });
  draw('leather', g => { g.fillStyle = '#6a4228'; g.beginPath(); g.ellipse(10, 11, 8, 5.5, 0, 0, 7); g.fill(); g.fillStyle = '#8a5a36'; g.beginPath(); g.ellipse(10, 9.5, 8, 4, 0, 0, 7); g.fill(); g.strokeStyle = '#3a2414'; g.lineWidth = 1; g.beginPath(); g.ellipse(10, 9.5, 5, 2.4, 0, 0, 7); g.stroke(); });
  draw('wool', g => { g.fillStyle = '#d8d0c0'; for (const [x, y, r] of [[6, 11, 4.5], [11, 8, 5], [14, 13, 4.5], [9, 14, 4]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } g.fillStyle = '#f4efe6'; for (const [x, y, r] of [[6, 10, 3], [11, 7, 3.4], [14, 12, 3]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } });
  draw('cloth', g => { g.fillStyle = '#7a3a5a'; g.fillRect(3, 7, 14, 9); g.fillStyle = '#9a5a7a'; g.fillRect(3, 7, 14, 2.5); g.fillStyle = '#5a2a42'; g.beginPath(); g.ellipse(17, 11.5, 2.2, 4.5, 0, 0, 7); g.fill(); });
  draw('clothes', g => { g.fillStyle = '#2a4a8a'; g.beginPath(); g.moveTo(6, 3); g.lineTo(14, 3); g.lineTo(19, 8); g.lineTo(16, 10); g.lineTo(15, 8); g.lineTo(15, 18); g.lineTo(5, 18); g.lineTo(5, 8); g.lineTo(4, 10); g.lineTo(1, 8); g.closePath(); g.fill(); g.fillStyle = '#e8c860'; g.fillRect(9, 4, 2, 13); });
  draw('candles', g => { for (const [x, h] of [[5, 12], [10, 15], [15, 10]]) { g.fillStyle = '#f2ead0'; g.fillRect(x - 1.8, 19 - h, 3.6, h); g.fillStyle = '#d8ccaa'; g.fillRect(x + 0.6, 19 - h, 1.2, h); g.fillStyle = '#f0a020'; g.beginPath(); g.ellipse(x, 19 - h - 2.4, 1.2, 2.2, 0, 0, 7); g.fill(); } });
  draw('pots', g => { g.fillStyle = '#b8683a'; g.beginPath(); g.ellipse(10, 12, 6.5, 6.5, 0, 0, 7); g.fill(); g.fillStyle = '#8a4a2a'; g.fillRect(6.5, 3, 7, 3); g.fillStyle = '#d88a5a'; g.beginPath(); g.ellipse(8, 10, 2, 3, 0, 0, 7); g.fill(); g.strokeStyle = '#6a3a1a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(4, 12); g.lineTo(16, 12); g.stroke(); });
  draw('herbs', g => { g.strokeStyle = '#4f7a3a'; g.lineWidth = 1; for (const a of [-0.5, 0, 0.5]) { g.beginPath(); g.moveTo(10, 19); g.lineTo(10 + Math.sin(a) * 8, 19 - Math.cos(a) * 14); g.stroke(); } g.fillStyle = '#5a8a4a'; for (const [x, y] of [[6, 8], [10, 5], [14, 8], [8, 12], [12, 12]]) { g.beginPath(); g.ellipse(x, y, 2.2, 1.4, 0.6, 0, 7); g.fill(); } g.fillStyle = '#a070d0'; g.beginPath(); g.arc(10, 4, 1.4, 0, 7); g.fill(); g.fillStyle = '#c8a050'; g.fillRect(8, 15, 4, 2); });
  draw('happy', g => { g.fillStyle = '#e8c04a'; g.beginPath(); g.arc(10, 10, 8, 0, 7); g.fill(); g.fillStyle = '#3a2a10'; g.fillRect(6.5, 7, 2, 2); g.fillRect(11.5, 7, 2, 2); g.strokeStyle = '#3a2a10'; g.lineWidth = 1.4; g.beginPath(); g.arc(10, 10, 4.5, 0.3, 2.8); g.stroke(); });
  draw('fear', g => { g.fillStyle = '#7a2a2a'; g.beginPath(); g.arc(10, 10, 8, 0, 7); g.fill(); g.fillStyle = '#f0d0c0'; g.beginPath(); g.moveTo(5, 6); g.lineTo(9, 8); g.lineTo(5, 9); g.fill(); g.beginPath(); g.moveTo(15, 6); g.lineTo(11, 8); g.lineTo(15, 9); g.fill(); g.strokeStyle = '#f0d0c0'; g.lineWidth = 1.4; g.beginPath(); g.arc(10, 16, 4, 3.6, 5.8); g.stroke(); });
}
