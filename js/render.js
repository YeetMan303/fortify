'use strict';
// ================= Rendering =================
const CAM = { x: 0, y: 0, z: 1, tx: null, ty: null };
const FX = { particles: [], clouds: [], time: 0, marks: [] };
const FLAT = { stockpile: 1, market: 1, garden: 1, wheatfarm: 1, hopfarm: 1, orchard: 1, peachorchard: 1, dairy: 1, pigfarm: 1, sheepfarm: 1, veggarden: 1, herbgarden: 1, apiary: 1, tiltyard: 1, quarry: 1, path: 1, campfire: 1 };

function initClouds() {
  FX.clouds = [];
  for (let i = 0; i < 7; i++) FX.clouds.push({ x: rr(-3000, 3000), y: rr(0, MAP * WTH), r: rr(160, 320), s: rr(6, 12) });
}
function centerOn(tx, ty) { const p = proj(tx, ty, 0); CAM.x = p[0]; CAM.y = p[1]; }
function screenToTile(mx, my, vw, vh) {
  const sx = (mx - vw / 2) / CAM.z + CAM.x, sy = (my - vh / 2) / CAM.z + CAM.y;
  return screenToWorld(sx, sy);
}
function tileToScreen(x, y, z, vw, vh) { const p = proj(x, y, z || 0); return [(p[0] - CAM.x) * CAM.z + vw / 2, (p[1] - CAM.y) * CAM.z + vh / 2]; }

function wallMask(b) {
  let m = 0; const t = b.type;
  const same = (x, y) => { const o = buildingAt(x, y); return o && (o.type === 'wall' || o.type === 'palisade' || o.type === 'tower' || o.type === 'roundtower' || o.type === 'gatehouse' || o.type === 'woodgate'); };
  const W_ = BUILDINGS[t].w, H_ = BUILDINGS[t].h;
  if (same(b.x, b.y - 1)) m |= 1; if (same(b.x + W_, b.y)) m |= 2; if (same(b.x, b.y + H_)) m |= 4; if (same(b.x - 1, b.y)) m |= 8;
  return m;
}
// which quarters of a tower's footprint have a wall running into them (bits: 1 NW, 2 NE, 4 SE, 8 SW)
function towerMask(b) {
  const isW = (x, y) => { const o = buildingAt(x, y); return o && o !== b && (o.type === 'wall' || o.type === 'palisade' || o.type === 'gatehouse' || o.type === 'stairs'); };
  const w = BUILDINGS[b.type].w, h2 = w / 2, X = b.x, Y = b.y; let m = 0;
  for (let i = 0; i < w; i++) {
    const left = i < h2;
    if (isW(X + i, Y - 1)) m |= left ? 1 : 2;          // north side
    if (isW(X + i, Y + w)) m |= left ? 8 : 4;          // south side
    if (isW(X - 1, Y + i)) m |= left ? 1 : 8;          // west side
    if (isW(X + w, Y + i)) m |= left ? 2 : 4;          // east side
  }
  return m;
}
function farmStage(b) { const g = b.growth; return g < 0.2 ? 0 : g < 0.5 ? 1 : g < 0.85 ? 2 : 3; }
function spriteForBuilding(b) {
  const t = b.type;
  if (t === 'wall' || t === 'palisade') return getSprite(t, rotMask(wallMask(b)));
  if (t === 'keep') return getSprite('keep', b.tier || 0);
  if (t === 'tower' || t === 'roundtower') return getSprite(t, rotMask(towerMask(b)));
  if (t === 'stairs') return getSprite('stairs', rotMask(b.dir || 2));
  if (t === 'wheatfarm' || t === 'hopfarm' || t === 'orchard' || t === 'peachorchard' || t === 'veggarden' || t === 'herbgarden' || t === 'apiary') return getSprite(t, farmStage(b));
  if (t === 'granary') {
    if (b.progress < 1 || !b.inv) return getSprite('granary', 0);
    const used = Object.values(b.inv).reduce((s, n) => s + n, 0), cap = BUILDINGS.granary.storage.cap;
    const lvl = used <= 0 ? 0 : Math.min(4, 1 + Math.floor(used / cap * 4));
    return getSprite('granary', (lvl << 3) | ((b.inv.apples >= 1 || b.inv.peaches >= 1) ? 1 : 0) | ((b.inv.cheese >= 1) ? 2 : 0) | ((b.inv.bread >= 1 || b.inv.applepie >= 1 || b.inv.peachpie >= 1) ? 4 : 0));
  }
  return getSprite(t);
}

// ---------- stockpile goods ----------
function goodsCanvas(b) {
  const keys = Object.keys(b.inv).filter(k => b.inv[k] >= 1).sort();
  const sig = keys.map(k => k + Math.ceil(b.inv[k] / 4)).join(',');
  if (b._gsig === sig && b._gc) return b._gc;
  const base = getSprite('stockpile');
  const c = makeCanvas(base.c.width, base.c.height), g = c.getContext('2d');
  const R = base.res || 1, K = base.k || 1; g.setTransform(R * K, 0, 0, R * K, base.ox * R, base.oy * R); AR = mulberry32(b.id);
  artScale(() => {
  const cells = [[0.25, 0.25], [1.05, 0.25], [1.85, 0.25], [0.25, 1.05], [1.05, 1.05], [1.85, 1.05], [0.25, 1.85], [1.05, 1.85], [1.85, 1.85]];
  keys.slice(0, 9).forEach((k, ci) => {
    const [cx, cy] = cells[ci];
    const n = Math.min(16, Math.ceil(b.inv[k] / 4));
    for (let i = 0; i < n; i++) {
      const layer = Math.floor(i / 4), slot = i % 4;
      const x = cx + (slot % 2) * 0.38, y = cy + Math.floor(slot / 2) * 0.38, z = layer * 5;
      switch (k) {
        case 'wood': xLog(g, x, x + 0.34, y + 0.15, z + 2.5, 2.4); xLog(g, x, x + 0.34, y + 0.3, z + 2.5, 2.4); break;
        case 'stone': box(g, x, y, z, 0.3, 0.3, 5, 'stone'); break;
        case 'iron': plainBox(g, x, y + 0.05, z, 0.3, 0.2, 3.5, '#5e5650'); plainBox(g, x + 0.05, y + 0.1, z + 3.5, 0.2, 0.1, 2, '#74685e'); break;
        case 'ale': if (layer < 2) barrel(g, x + 0.17, y + 0.17, z * 1.8); break;
        case 'hops': plainBox(g, x, y, z, 0.3, 0.3, 5, '#7c8a48'); break;
        default: if (layer < 2) sack(g, x + 0.17, y + 0.2 + layer * 0.05, k === 'flour' ? '#cfc4a8' : k === 'wheat' ? '#bfa25a' : '#b8a57c');
      }
    }
  });
  });
  try { gradeSprite(c); } catch (e) {}
  b._gsig = sig; b._gc = c;
  return c;
}

// ---------- particles ----------
function emit(type, x, y, n) {
  for (let i = 0; i < (n || 1); i++) {
    if (FX.particles.length > 900) return;
    const p = { type, x, y, vx: 0, vy: 0, life: 0, max: 1, s: 1 };
    if (type === 'smoke') { p.vx = rr(2, 7); p.vy = rr(-14, -9); p.max = rr(2.5, 4); p.s = rr(2, 3.5); }
    else if (type === 'chip') { p.vx = rr(-25, 25); p.vy = rr(-40, -15); p.max = 0.7; p.s = rr(1, 2); }
    else if (type === 'dust') { p.vx = rr(-10, 10); p.vy = rr(-12, -4); p.max = rr(0.8, 1.6); p.s = rr(2, 4); }
    else if (type === 'drop') { p.vx = rr(-14, 14); p.vy = rr(-46, -30); p.max = 0.9; p.s = 1.4; }
    else if (type === 'leaf') { p.vx = rr(-10, 10); p.vy = rr(-10, 5); p.max = 2; p.s = 1.5; }
    else if (type === 'spark') { p.vx = rr(-6, 6); p.vy = rr(-30, -14); p.max = rr(0.5, 1.1); p.s = 1.2; }
    else if (type === 'blood') { p.vx = rr(-14, 14); p.vy = rr(-26, -10); p.max = 0.5; p.s = 1.3; }
    else if (type === 'puff') { p.vx = rr(-20, 20); p.vy = rr(-20, -5); p.max = rr(0.6, 1.2); p.s = rr(3, 6); }
    FX.particles.push(p);
  }
}
function updateParticles(dt) {
  for (const p of FX.particles) {
    p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.type === 'chip' || p.type === 'drop') p.vy += 90 * dt;
    if (p.type === 'smoke') { p.s += dt * 3.2; p.vx += dt * 2; }
    if (p.type === 'dust' || p.type === 'puff') p.s += dt * 4;
  }
  FX.particles = FX.particles.filter(p => p.life < p.max);
}
function drawParticles(g) {
  for (const p of FX.particles) {
    const a = 1 - p.life / p.max;
    if (p.type === 'smoke') g.fillStyle = `rgba(215,212,205,${0.45 * a})`;
    else if (p.type === 'chip') g.fillStyle = `rgba(214,174,114,${a})`;
    else if (p.type === 'dust' || p.type === 'puff') g.fillStyle = `rgba(190,170,130,${0.35 * a})`;
    else if (p.type === 'drop') g.fillStyle = `rgba(190,225,245,${0.9 * a})`;
    else if (p.type === 'blood') g.fillStyle = `rgba(150,20,14,${a})`;
    else if (p.type === 'spark') g.fillStyle = `rgba(255,${180 + 60 * a | 0},80,${a})`;
    else g.fillStyle = `rgba(120,160,60,${a})`;
    g.beginPath(); g.arc(p.x, p.y, p.s, 0, 7); g.fill();
  }
}

// ---------- dynamic overlays ----------
function drawFlag(g, x, y, t, col) {
  g.strokeStyle = '#3a2a1c'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 26); g.stroke();
  g.fillStyle = col || '#8e2b2b'; g.beginPath(); g.moveTo(x, y - 26);
  for (let i = 0; i <= 6; i++) { const u = i / 6; g.lineTo(x + u * 18, y - 26 + Math.sin(t * 5 + u * 4) * 2 * u); }
  for (let i = 6; i >= 0; i--) { const u = i / 6; g.lineTo(x + u * 18, y - 16 + Math.sin(t * 5 + u * 4) * 2 * u); }
  g.closePath(); g.fill();
  g.fillStyle = '#b89850'; g.beginPath(); g.arc(x + 8, y - 21 + Math.sin(t * 5 + 2) * 0.8, 2.2, 0, 7); g.fill();
}
function drawSails(g, x, y, t, spinning) {
  const a0 = spinning ? t * 1.6 : 0.4;
  g.save(); g.translate(x, y);
  for (let k = 0; k < 4; k++) {
    const a = a0 + k * Math.PI / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    // sail arm (squashed horizontally: the mill faces the viewer at an angle)
    const ex = ca * 30 * 0.75, ey = sa * 30;
    g.strokeStyle = '#4a3020'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(ex, ey); g.stroke();
    const px = -sa * 7 * 0.75, py = ca * 7;
    g.fillStyle = 'rgba(235,225,200,0.92)';
    g.beginPath(); g.moveTo(ca * 8 * 0.75, sa * 8); g.lineTo(ex, ey); g.lineTo(ex + px, ey + py); g.lineTo(ca * 8 * 0.75 + px, sa * 8 + py); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(90,60,30,0.6)'; g.lineWidth = 0.6; g.stroke();
  }
  g.fillStyle = '#3a2a1c'; g.beginPath(); g.arc(0, 0, 3, 0, 7); g.fill();
  g.restore();
}
function drawFire(g, x, y, t, scale) {
  scale = scale || 1;
  for (let i = 0; i < 5; i++) {
    const h = (10 + Math.sin(t * 9 + i * 1.7) * 3) * scale, w = (4 - i * 0.4) * scale;
    const ox = (i - 2) * 1.6 * scale;
    g.fillStyle = i % 2 ? 'rgba(255,200,60,0.9)' : 'rgba(240,110,30,0.9)';
    g.beginPath(); g.moveTo(x + ox - w, y); g.quadraticCurveTo(x + ox, y - h * 1.2, x + ox + w, y); g.fill();
  }
}

function drawBuilding(g, b) {
  const d = BUILDINGS[b.type];
  const s = spriteForBuilding(b);
  const o = footOrigin(b.x, b.y, d.w, d.h, 0);
  const t = FX.time;
  if (b.progress < 1) {
    // foundation + rising structure + scaffolding
    poly(g, [[b.x, b.y, 0], [b.x + d.w, b.y, 0], [b.x + d.w, b.y + d.h, 0], [b.x, b.y + d.h, 0]], 'rgba(120,95,60,0.55)', 'rgba(70,50,30,0.6)', 1);
    const p = b.progress, R = s.res || 1, hh = s.dh || s.c.height;
    const showH = Math.max(2, hh * (0.15 + 0.85 * p));
    g.globalAlpha = 0.55 + 0.45 * p;
    g.drawImage(s.c, 0, (hh - showH) * R, s.c.width, showH * R, o[0] - s.ox, o[1] - s.oy + hh - showH, s.dw || s.c.width, showH);
    g.globalAlpha = 1;
    const H = Math.min(d.w + d.h, 4) * 14 * Math.min(1, p * 1.5) + 6;
    g.strokeStyle = 'rgba(110,80,45,0.95)'; g.lineWidth = 1.4;
    const corners = [[b.x, b.y + d.h], [b.x + d.w, b.y + d.h], [b.x + d.w, b.y], [b.x + d.w / 2, b.y + d.h]];
    for (const [cx, cy] of corners) { const a = proj(cx, cy, 0); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0], a[1] - H); g.stroke(); }
    for (let z = 10; z < H; z += 12) { const a = proj(b.x, b.y + d.h, z), c = proj(b.x + d.w, b.y + d.h, z), e = proj(b.x + d.w, b.y, z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.lineTo(e[0], e[1]); g.stroke(); }
    drawSiteMaterials(g, b, d);
    return;
  }
  blit(g, s, o[0] - s.ox, o[1] - s.oy);
  if (b.cond !== undefined && b.cond < 0.85) { g.globalAlpha = Math.min(1, (0.85 - b.cond) * 1.5); g.drawImage(damageOf(s), o[0] - s.ox, o[1] - s.oy, s.dw, s.dh); g.globalAlpha = 1; }
  if (b.type === 'stockpile') { const gc = goodsCanvas(b); g.drawImage(gc, o[0] - s.ox, o[1] - s.oy, s.dw, s.dh); }
  const A = s.anchors;
  if (A.flag) drawFlag(g, o[0] + A.flag[0], o[1] + A.flag[1], t + b.id, b.type === 'keep' ? '#7e3326' : '#4e5868');
  if (A.hub) drawSails(g, o[0] + A.hub[0], o[1] + A.hub[1], t, b.workers.length > 0 && b.status === 'Working');
  if (A.fire) drawFire(g, o[0] + A.fire[0], o[1] + A.fire[1], t, 1);
  if (A.jet) {
    const x = o[0] + A.jet[0], y = o[1] + A.jet[1];
    g.strokeStyle = 'rgba(200,230,250,0.8)'; g.lineWidth = 1.5;
    for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + k * 6, y - 16 - Math.sin(t * 6) * 1.5, x + k * 12, y + 8); g.stroke(); }
  }
}

// building materials stacked on a site as they are delivered
function drawSiteMaterials(g, b, d) {
  if (!b.got) return;
  const res = Object.keys(BUILDINGS[b.type].cost).filter(r => r !== 'gold');
  const left = b.need ? (1 - b.progress) : 0, n = Math.min(8, Math.ceil(b.got / Math.max(1, b.need) * 8 * left + 0.01));
  const bx = b.x + d.w - 0.15, by = b.y + d.h - 0.15;
  for (let i = 0; i < n; i++) {
    const r = res[i % res.length], x = bx - 0.35 - (i % 2) * 0.28, y = by - 0.1 - Math.floor(i / 4) * 0.28, z = (Math.floor(i / 2) % 2) * 4;
    if (r === 'wood') { xLog(g, x - 0.12, x + 0.12, y, z + 2, 2); }
    else if (r === 'iron') plainBox(g, x - 0.1, y - 0.06, z, 0.2, 0.12, 3, '#6c7078');
    else plainBox(g, x - 0.1, y - 0.1, z, 0.2, 0.2, 4, '#c2bdb2');
  }
}
// small progress pill above building sites
function drawSiteBar(g, b) {
  const d = BUILDINGS[b.type], p = proj(b.x + d.w / 2, b.y + d.h / 2, Math.min(d.w + d.h, 4) * 14 + 16);
  const w = 26 + Math.min(d.w, 3) * 4, x = p[0] - w / 2, y = p[1];
  g.fillStyle = 'rgba(20,15,10,0.72)'; roundRect(g, x - 2, y - 2, w + 4, 8, 4); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(g, x, y, w, 4, 2); g.fill();
  if (b.need) { g.fillStyle = 'rgba(200,190,170,0.5)'; roundRect(g, x, y, w * siteCap(b), 4, 2); g.fill(); }
  g.fillStyle = '#f0cf7a'; roundRect(g, x, y, Math.max(2, w * b.progress), 4, 2); g.fill();
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------- main render ----------
let _vis = { i0: 0, i1: 0, j0: 0, j1: 0 };
function render(ctx, vw, vh, dpr, ui) {
  const z = CAM.z;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1b2113'; ctx.fillRect(0, 0, vw, vh);
  ctx.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - CAM.x * z) * dpr, (vh / 2 - CAM.y * z) * dpr);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const L = CAM.x - vw / 2 / z, R = CAM.x + vw / 2 / z, Tp = CAM.y - vh / 2 / z, B = CAM.y + vh / 2 / z;
  // map edge glow
  const e0 = proj(0, 0, 0), e1 = proj(MAP, 0, 0), e2 = proj(MAP, MAP, 0), e3 = proj(0, MAP, 0);
  ctx.fillStyle = '#2a331c'; ctx.beginPath(); ctx.moveTo(e0[0], e0[1] - 6); ctx.lineTo(e1[0] + 10, e1[1]); ctx.lineTo(e2[0], e2[1] + 8); ctx.lineTo(e3[0] - 10, e3[1]); ctx.closePath(); ctx.fill();
  // terrain chunks
  let rendered = 0;
  for (let cy = 0; cy < W.nc; cy++) for (let cx = 0; cx < W.nc; cx++) {
    const b = chunkBounds(cx, cy);
    if (b.left > R || b.left + b.w < L || b.top > B || b.top + b.h < Tp - 200) continue;
    const k = cy * W.nc + cx;
    if (W.chunkDirty[k] || !W.chunks[k]) { if (rendered < 2 || (!W.chunks[k] && rendered < 4)) { renderChunk(cx, cy); rendered++; } }
    if (W.chunks[k]) ctx.drawImage(W.chunks[k], b.left, b.top);
  }
  // warm one off-screen chunk per frame so panning and zooming never stall
  if (!rendered) {
    for (let k = 0; k < W.chunks.length; k++) if (!W.chunks[k] || W.chunkDirty[k]) { renderChunk(k % W.nc, Math.floor(k / W.nc)); break; }
  }
  // water shimmer
  const corners = [screenToWorld(L, Tp), screenToWorld(R, Tp), screenToWorld(L, B + 220), screenToWorld(R, B + 220)];
  const i0 = clamp(Math.floor(Math.min(...corners.map(c => c[0]))) - 1, 0, MAP - 1), i1 = clamp(Math.ceil(Math.max(...corners.map(c => c[0]))) + 1, 0, MAP - 1);
  const j0 = clamp(Math.floor(Math.min(...corners.map(c => c[1]))) - 1, 0, MAP - 1), j1 = clamp(Math.ceil(Math.max(...corners.map(c => c[1]))) + 1, 0, MAP - 1);
  _vis = { i0, i1, j0, j1 };
  const t = FX.time;
  ctx.lineWidth = 1;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    if (W.terr[idx(i, j)] !== T.WATER) continue;
    const h = hash2(i, j, 77);
    if (h < 0.75) continue;
    const ph = (t * 0.5 + h * 10) % 3;
    if (ph > 1.6) continue;
    const p = proj(i + 0.3 + h * 0.4, j + 0.5, 0), a = Math.sin(ph / 1.6 * Math.PI) * 0.14;
    ctx.strokeStyle = `rgba(235,245,255,${a})`;
    ctx.beginPath(); ctx.moveTo(p[0] - 5, p[1]); ctx.lineTo(p[0] + 5, p[1]); ctx.stroke();
  }
  // placement overlays (terrain highlighting)
  if (ui.tool && ui.tool.type) {
    const d = BUILDINGS[ui.tool.type];
    const want = d.terrain === 'meadow' ? -2 : d.terrain === 'rock' ? T.ROCK : d.terrain === 'iron' ? T.IRON : -1;
    if (want >= 0) {
      ctx.fillStyle = want === T.MEADOW ? 'rgba(140,255,90,0.22)' : want === T.ROCK ? 'rgba(255,255,255,0.22)' : 'rgba(255,140,80,0.28)';
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (W.terr[idx(i, j)] !== want || W.occ[idx(i, j)]) continue;
        poly(ctx, [[i, j, 0], [i + 1, j, 0], [i + 1, j + 1, 0], [i, j + 1, 0]], ctx.fillStyle);
      }
    }
    if (ui.tool.type === 'woodcutter' && ui.hover) {
      const c = proj(ui.hover[0] + 1, ui.hover[1] + 1, 0);
      ctx.strokeStyle = 'rgba(255,240,180,0.5)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(c[0], c[1], d.job.radius * WHW * 1.414, d.job.radius * WHH * 1.414, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // selection footprint
  if (ui.selected) {
    const b = ui.selected, d = BUILDINGS[b.type];
    poly(ctx, [[b.x, b.y, 0], [b.x + d.w, b.y, 0], [b.x + d.w, b.y + d.h, 0], [b.x, b.y + d.h, 0]], 'rgba(255,220,120,0.18)', 'rgba(255,220,120,0.95)', 2);
    if (b.type === 'woodcutter') { const c = proj(b.x + 1.5, b.y + 1.5, 0); ctx.strokeStyle = 'rgba(255,240,180,0.45)'; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.ellipse(c[0], c[1], d.job.radius * WHW * 1.414, d.job.radius * WHH * 1.414, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  }
  // ---------- collect drawables ----------
  const list = [];
  const seenB = new Set();
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = idx(i, j);
    const ti = W.tree[k];
    const vd = vdepth(i + 0.5, j + 0.5) - 1;
    if (ti) { const tr = W.trees[ti - 1]; if (tr && !tr.dead) list.push({ k: vd + 1 + tr.oy * 0.1, tree: tr }); }
    if (W.rockDecor[k] && !W.occ[k]) list.push({ k: vd + 0.9, rock: W.rockDecor[k] - 1, i, j, iron: W.terr[k] === T.IRON });
    { const pc = clutterAt(i, j); if (pc >= 0) list.push({ k: vd + 0.85, prop: pc, i, j }); }
    const bid = W.occ[k];
    if (bid && !seenB.has(bid)) {
      seenB.add(bid); const b = getB(bid);
      if (b) { const d = BUILDINGS[b.type]; list.push({ k: footDepth(b.x, b.y, d.w, d.h, FLAT[b.type]), b }); }
    }
  }
  // buildings partially outside the tile window (tall ones) are caught by a wider pass
  for (const b of SIM.buildings.concat([...FOREIGN.values()])) {
    if (seenB.has(b.foreign ? -b.id : b.id)) continue;
    const d = BUILDINGS[b.type]; const p = footOrigin(b.x, b.y, d.w, d.h, 0);
    if (p[0] + (d.w) * WHW < L - 50 || p[0] - d.h * WHW > R + 50 || p[1] > B + 50 || p[1] + (d.w + d.h) * WHH < Tp - 50) continue;
    list.push({ k: footDepth(b.x, b.y, d.w, d.h, FLAT[b.type]), b });
  }
  for (const b of SIM.buildings) if (b.cows && b.progress >= 1) for (const c of b.cows) list.push({ k: vdepth(c.x, c.y), cow: c });
  for (const id of seenB) { const b = getB(id); if (b && (b.type === 'hovel' || b.type === 'cottage') && b.progress >= 1) for (const f of householdFigures(b, t)) list.push(f); if (b && b.type === 'maypole' && b.progress >= 1) for (const f of maypoleDancers(b, t)) list.push(f); }
  for (const w of SIM.workers) {
    const p = proj(w.x, w.y, 0);
    if (p[0] < L - 20 || p[0] > R + 20 || p[1] < Tp - 10 || p[1] > B + 30) continue;
    list.push({ k: workerKey(w), w });
  }
  for (const s of SIM.soldiers) {
    const p = proj(s.x, s.y, s.z);
    if (p[0] < L - 20 || p[0] > R + 20 || p[1] < Tp - 10 || p[1] > B + 30) continue;
    list.push({ k: soldierKey(s), s });
  }
  if (SIM.king && SIM.keep) { const kp = kingPos(); const kd = BUILDINGS.keep; list.push({ k: SIM.king.unit ? vdepth(kp[0], kp[1]) + (SIM.king.unit.L ? 1.2 : 0) : footDepth(SIM.keep.x, SIM.keep.y, kd.w, kd.h) + 0.02, king: kp }); }
  for (const it of threatDrawables(L, R, Tp, B)) list.push(it);
  for (const it of netDrawables(L, R, Tp, B)) list.push(it);
  list.sort((a, b) => a.k - b.k);
  drawShadows(ctx, list, vw, vh, dpr, ui.dayNight ? nightAmount() : 0);
  // order markers under the troops
  for (const m of FX.marks) {
    const a = 1 - m.t / 0.9; if (a <= 0) continue;
    const c = proj(m.x + 0.5, m.y + 0.5, m.z);
    ctx.strokeStyle = `rgba(255,${m.patrol ? 200 : 230},${m.patrol ? 90 : 140},${a})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(c[0], c[1], 6 + m.t * 26, 3 + m.t * 13, 0, 0, 7); ctx.stroke();
  }
  for (const it of list) {
    if (it.b) drawBuilding(ctx, it.b);
    else if (it.tree) drawTree(ctx, it.tree);
    else if (it.w) drawWorker(ctx, it.w);
    else if (it.s) drawSoldierIt(ctx, it.s, ui);
    else if (it.king) { const p = proj(it.king[0], it.king[1], it.king[2]); if (ui.selKing) { ctx.strokeStyle = 'rgba(255,215,90,0.95)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(p[0], p[1], 9, 4.5, 0, 0, 7); ctx.stroke(); } const K = SIM.king, f0 = K.face; K.face = viewFace(K, p[0]); drawKing(ctx, p[0], p[1], K); K.face = f0; if (K.unit && K.unit.hp < 100) drawHpBar(ctx, p[0], p[1] - 32, K.unit.hp / 100); }
    else if (it.cow) { const p = proj(it.cow.x, it.cow.y, 0); (it.cow.k === 'pig' ? drawPig : it.cow.k === 'sheep' ? drawSheep : drawCow)(ctx, p[0], p[1], it.cow.f, t + it.cow.t, it.cow.moving); }
    else if (it.fam) { const p = proj(it.x, it.y, 0); if (it.ribbon) { const top = proj(it.ribbon[0], it.ribbon[1], 44); ctx.strokeStyle = it.ribbon[2]; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.quadraticCurveTo((top[0] + p[0]) / 2, (top[1] + p[1]) / 2 - 2, p[0] + (it.fam.face > 0 ? 2 : -2), p[1] - 8); ctx.stroke(); } drawPerson(ctx, p[0], p[1], it.fam); }
    else if (it.den || it.foe) drawThreatItem(ctx, it);
    else if (it.nu || it.cart || it.banner) drawNetItem(ctx, it);
    else if (it.prop !== undefined) { const s = propSprite(it.prop); const p = footOrigin(it.i, it.j, 1, 1, 0); blit(ctx, s, p[0] - s.ox, p[1] - s.oy); }
    else { const vr = W.climate !== 'desert' && ART.rocksVale && ART.rocksVale.length; const s = (it.iron ? (vr ? ART.ironRocksVale : ART.ironRocks) : (vr ? ART.rocksVale : ART.rocks))[it.rock % (it.iron ? 4 : 6)]; const p = proj(it.i + 0.5, it.j + 0.5, 0); ctx.drawImage(s.c, p[0] - s.ax, p[1] - s.ay); }
  }
  drawArrows(ctx);
  drawArrivalBar(ctx);
  // build progress pills (only for multi-tile sites, or a selected one)
  for (const it of list) if (it.b && it.b.progress < 1 && (BUILDINGS[it.b.type].w > 1 || ui.selected === it.b)) drawSiteBar(ctx, it.b);
  drawParticles(ctx);
  // placement ghost
  if (ui.tool) drawGhost(ctx, ui);
  // cloud shadows
  for (const c of FX.clouds) {
    const gr = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
    gr.addColorStop(0, 'rgba(20,30,40,0.13)'); gr.addColorStop(1, 'rgba(20,30,40,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r * 1.6, c.r * 0.8, 0, 0, 7); ctx.fill();
  }
  // storm: driving rain
  const storm = SIM.events.some(e => e.id === 'storm');
  if (storm) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(30,40,55,0.28)'; ctx.fillRect(0, 0, vw, vh);
    ctx.strokeStyle = 'rgba(190,205,225,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath();
    const tt = FX.time;
    for (let i = 0; i < 260; i++) { const h = hash2(i, 3, 9), x = ((h * 9973 + tt * 300) % (vw + 100)) - 50, y = ((hash2(i, 7, 2) * 7919 + tt * 900) % (vh + 60)) - 30; ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16); }
    ctx.stroke();
    ctx.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - CAM.x * z) * dpr, (vh / 2 - CAM.y * z) * dpr);
  }
  // day / night
  const night = ui.dayNight ? nightAmount() : 0;
  if (night > 0.01) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = `rgba(18,26,60,${night * 0.5})`; ctx.fillRect(0, 0, vw, vh);
    const dusk = Math.max(0, 0.5 - Math.abs(night - 0.35)) * 0.3;
    if (dusk > 0) { ctx.fillStyle = `rgba(255,120,40,${dusk * 0.4})`; ctx.fillRect(0, 0, vw, vh); }
    ctx.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - CAM.x * z) * dpr, (vh / 2 - CAM.y * z) * dpr);
    ctx.globalCompositeOperation = 'lighter';
    for (const it of list) {
      if (!it.b || it.b.progress < 1) continue;
      const s = spriteForBuilding(it.b), bd = BUILDINGS[it.b.type]; const o = footOrigin(it.b.x, it.b.y, bd.w, bd.h, 0);
      for (const l of s.lights) glow(ctx, o[0] + l[0], o[1] + l[1], 14, night * 0.55);
      if (s.anchors.fire) glow(ctx, o[0] + s.anchors.fire[0], o[1] + s.anchors.fire[1] - 6, 60, night * 0.6);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // colour grade: warm sunlight from the west, cool shade in the east
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (night < 0.6) {
    ctx.globalCompositeOperation = 'soft-light';
    const gg = ctx.createLinearGradient(0, 0, vw, vh);
    gg.addColorStop(0, `rgba(255,206,140,${0.26 * (1 - night)})`); gg.addColorStop(0.6, `rgba(255,200,130,${0.14 * (1 - night)})`); gg.addColorStop(1, `rgba(110,110,140,${0.14 * (1 - night)})`);
    ctx.fillStyle = gg; ctx.fillRect(0, 0, vw, vh);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (ui.box) {
    const [x0, y0, x1, y1] = ui.box;
    ctx.fillStyle = 'rgba(255,225,150,0.12)'; ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeStyle = 'rgba(255,225,150,0.9)'; ctx.lineWidth = 1.2; ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
  // vignette
  const vg = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.45, vw / 2, vh / 2, Math.max(vw, vh) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(30,20,10,0.24)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, vw, vh);
}
// ---------- soft shadows (drawn to their own layer so overlaps don't double up) ----------
let SHL = null, SHADOW_STRENGTH = 0.5;
function drawShadows(ctx, list, vw, vh, dpr, night) {
  const alpha = SHADOW_STRENGTH * (1 - night * 0.85);
  if (alpha < 0.03) return;
  const W2 = Math.ceil(vw * dpr), H2 = Math.ceil(vh * dpr);
  if (!SHL || SHL.width !== W2 || SHL.height !== H2) SHL = makeCanvas(W2, H2);
  const g = SHL.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W2, H2);
  const z = CAM.z;
  g.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - CAM.x * z) * dpr, (vh / 2 - CAM.y * z) * dpr);
  for (const it of list) {
    if (it.b) {
      const b = it.b; if (b.progress < 1 || FLAT[b.type]) continue;
      const s = spriteForBuilding(b), sh = shadowOf(s), d = BUILDINGS[b.type], o = footOrigin(b.x, b.y, d.w, d.h, 0);
      g.drawImage(sh.c, o[0] - s.ox + sh.dx, o[1] - s.oy + sh.dy, sh.dw, sh.dh);
    } else if (it.tree) {
      const tr = it.tree; if (tr.stump || tr.grow < 0.5) continue;
      const s = (tr.kind === 'conifer' ? ART.conifers : ART.trees)[tr.v % 6], sh = shadowOf(s);
      const p = proj(tr.x + 0.5 + tr.ox, tr.y + 0.5 + tr.oy, 0), sc = tr.grow < 1 ? 0.3 + 0.7 * tr.grow : 1;
      g.drawImage(sh.c, p[0] + (sh.dx - s.ax) * sc, p[1] + (sh.dy - s.ay) * sc, sh.c.width * sc, sh.c.height * sc);
    } else if (it.s && it.s.L) {
      const s = it.s, p = proj(s.x, s.y, 0);
      g.fillStyle = '#000'; g.beginPath(); g.ellipse(p[0] + s.z * SUN.a + 4, p[1] + s.z * SUN.b, 5, 2, 0, 0, 7); g.fill();
    }
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(SHL, 0, 0); ctx.restore();
}
function soldierKey(s) {
  if (s.L) { const b = buildingAt(Math.floor(s.x), Math.floor(s.y)); if (b) { const d = BUILDINGS[b.type]; return footDepth(b.x, b.y, d.w, d.h) + 0.03; } }
  return workerKey(s);
}
function drawSoldierIt(g, s, ui) {
  const p = proj(s.x, s.y, s.z);
  if (ui.selSoldiers && ui.selSoldiers.has(s.id)) {
    g.strokeStyle = 'rgba(255,230,120,0.95)'; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(p[0], p[1], 8, 4, 0, 0, 7); g.stroke();
    g.fillStyle = 'rgba(255,230,120,0.18)'; g.fill();
  }
  { const f0 = s.face; s.face = viewFace(s, p[0]); drawSoldier(g, p[0], p[1], s); s.face = f0; }
  if (s.hp !== undefined && s.hp < 100) drawHpBar(g, p[0], p[1] - 30, s.hp / 100);
  // the parapet in front of a sentry hides his legs
  if (s.L && !s.moving) { const b = buildingAt(Math.floor(s.x), Math.floor(s.y)); if (b && b.type === 'wall') { const sp = getSprite('wall', rotMask(wallMask(b) | 32)); const o = footOrigin(b.x, b.y, BUILDINGS.wall.w, BUILDINGS.wall.h, 0); blit(g, sp, o[0] - sp.ox, o[1] - sp.oy); } }
}
function glow(g, x, y, r, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(255,190,90,${a})`); gr.addColorStop(1, 'rgba(255,150,50,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
}
function nightAmount() {
  const cycle = DAY_SECONDS * 3;
  const ph = (SIM.t / cycle) % 1; // 0 = noon
  const c = Math.cos(ph * Math.PI * 2); // 1 noon, -1 midnight
  return clamp((0.25 - c) / 1.0, 0, 1) * 0.9;
}
function workerKey(w) {
  const [vx, vy] = rotXY(w.x, w.y);
  let k = vx + vy;
  const wi = Math.floor(w.x), wj = Math.floor(w.y);
  const seen = {};
  for (let j = wj - 5; j <= wj + 5; j++) for (let i = wi - 5; i <= wi + 5; i++) {
    if (!inMap(i, j)) continue;
    const id = W.occ[idx(i, j)]; if (!id || seen[id]) continue; seen[id] = 1;
    const b = getB(id); if (!b || FLAT[b.type]) continue;
    const d = BUILDINGS[b.type], [bx, by] = footView(b.x, b.y, d.w, d.h), kb = bx + by + d.w + d.h - 1;
    const front = vx >= bx + d.w || vy >= by + d.h;
    const behind = vx <= bx || vy <= by;
    if (front && kb >= k) k = kb + 0.01;
    else if (!front && behind && kb <= k) k = kb - 0.01;
  }
  return k;
}
function drawTree(g, tr) {
  const p = proj(tr.x + 0.5 + tr.ox, tr.y + 0.5 + tr.oy, 0);
  if (tr.stump) { const s = ART.stump; g.drawImage(s.c, p[0] - s.ax, p[1] - s.ay); return; }
  const vale = W.climate !== 'desert';
  const s = (tr.kind === 'conifer' ? (vale && ART.conifersVale && ART.conifersVale.length ? ART.conifersVale : ART.conifers) : (vale && ART.treesVale && ART.treesVale.length ? ART.treesVale : ART.trees))[tr.v % 6];
  if (tr.grow < 1) {
    const sc = 0.3 + 0.7 * tr.grow;
    g.drawImage(s.c, p[0] - s.ax * sc, p[1] - s.ay * sc, s.c.width * sc, s.c.height * sc);
  } else {
    const sway = Math.sin(FX.time * 1.3 + tr.x * 0.7 + tr.y) * 0.012;
    g.save(); g.translate(p[0], p[1]); g.transform(1, 0, sway, 1, 0, 0);
    g.drawImage(s.c, -s.ax, -s.ay); g.restore();
  }
}
function drawWorker(g, w) {
  const p = proj(w.x, w.y, 0);
  const jt = jobType(w);
  let tunic = JOB_COLORS[jt] || JOB_COLORS.idle;
  if (jt === 'idle' || w.dressed === false) tunic = w.mason ? JOB_COLORS.mason : ['#8a7a5c', '#7a6a8a', '#6a7a5a', '#8a6a5a', '#5a6a7a'][w.id % 5];
  // the tailors' fine clothes: well-dressed folk wear dyed reds, blues and greens
  if ((SIM.clothed || 0) > 0 && !w.mason && (w.id % 10) < SIM.clothed * 8) tunic = ['#9a2a2a', '#2a4a8a', '#2a6a3a', '#7a2a6a', '#b07a1a'][w.id % 5];
  const priest = jt === 'chapel' || jt === 'church' || jt === 'cathedral';
  let anim = w.anim;
  const sit = anim === 'sit', warm = anim === 'warm';
  if (sit || warm) anim = 'idle';
  drawPerson(g, p[0], p[1], {
    sit, warm,
    tunic, skin: w.skin, hair: w.hair, t: w.t, face: viewFace(w, p[0]), moving: w.moving, anim,
    carry: w.carry && w.carry.amt > 0 ? w.carry.res : (w.carry && w.carry.res === 'wood' ? 'wood' : null),
    hood: priest ? '#2a2630' : (jt === 'guardpost' ? '#6a6e78' : (w.female ? w.hair : null)),
    weapon: jt === 'guardpost' && w.dressed !== false, id: w.id, child: false,
  });
  if (w.hp !== undefined && w.hp < 100) drawHpBar(g, p[0], p[1] - 28, w.hp / 100);
  // the moment he changes into his work clothes: a puff of cloth and his new trade above his head
  const since = w.dressT !== undefined ? SIM.t - w.dressT : 99;
  if (since < 2.6) {
    const a = 1 - since / 2.6;
    if (since < 0.7) { g.save(); g.globalAlpha = (0.7 - since) * 0.9; g.fillStyle = '#efe4c8'; for (let k = 0; k < 7; k++) { const an = k / 7 * 6.28 + since * 3, r = 4 + since * 14; g.beginPath(); g.arc(p[0] + Math.cos(an) * r, p[1] - 10 + Math.sin(an) * r * 0.6, 2.4 - since * 2, 0, 6.28); g.fill(); } g.restore(); }
    g.save(); g.globalAlpha = Math.min(1, a * 2); g.font = 'italic 600 9px Palatino, Georgia, serif'; g.textAlign = 'center';
    g.fillStyle = 'rgba(20,14,8,0.8)'; g.fillText(w.dressAs || '', p[0] + 0.7, p[1] - 30 - since * 6 + 0.7);
    g.fillStyle = '#f4e2a8'; g.fillText(w.dressAs || '', p[0], p[1] - 30 - since * 6); g.restore();
  }
}
function drawGhost(g, ui) {
  const tool = ui.tool;
  if (tool.demolish) {
    if (ui.hoverB) { const b = ui.hoverB, d = BUILDINGS[b.type]; poly(g, [[b.x, b.y, 0], [b.x + d.w, b.y, 0], [b.x + d.w, b.y + d.h, 0], [b.x, b.y + d.h, 0]], 'rgba(255,60,40,0.3)', 'rgba(255,80,60,0.9)', 2); }
    return;
  }
  const d = BUILDINGS[tool.type];
  const tiles = ui.linePreview || ui.ghostTiles || [];
  const inLine = new Set((ui.linePreview || []).map(t => t[0] + ',' + t[1]));
  const isW = (x, y) => inLine.has(Math.floor(x / d.w) * d.w + ',' + Math.floor(y / d.h) * d.h) || (() => { const o = buildingAt(x, y); return o && (o.type === 'wall' || o.type === 'palisade' || BUILDINGS[o.type].rampart); })();
  const sorted = [...tiles].sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  // needed clearance around homes and workshops
  if (!ui.linePreview && needsGap(tool.type) && tiles[0]) {
    const [x, y] = tiles[0];
    poly(g, [[x - 1, y - 1, 0], [x + d.w + 1, y - 1, 0], [x + d.w + 1, y + d.h + 1, 0], [x - 1, y + d.h + 1, 0]], null, 'rgba(255,240,200,0.35)', 1);
  }
  for (const [x, y, ok] of sorted) {
    poly(g, [[x, y, 0], [x + d.w, y, 0], [x + d.w, y + d.h, 0], [x, y + d.h, 0]], ok ? 'rgba(120,255,120,0.25)' : 'rgba(255,70,50,0.3)', ok ? 'rgba(160,255,160,0.8)' : 'rgba(255,90,70,0.9)', 1.5);
    if (tool.type !== 'path') {
      let m = 0; if (isW(x, y - 1)) m |= 1; if (isW(x + d.w, y)) m |= 2; if (isW(x, y + d.h)) m |= 4; if (isW(x - 1, y)) m |= 8;
      const s = tool.type === 'wall' || tool.type === 'palisade' ? getSprite(tool.type, rotMask(ui.linePreview ? m : 10)) : tool.type === 'stairs' ? getSprite('stairs', rotMask(stairsDir(x, y) || 2)) : (d.farm ? getSprite(tool.type, 3) : getSprite(tool.type));
      const o = footOrigin(x, y, d.w, d.h, 0);
      g.globalAlpha = ok ? 0.75 : 0.4; blit(g, s, o[0] - s.ox, o[1] - s.oy); g.globalAlpha = 1;
    }
  }
}

// ---------- effects tick ----------
let _smokeT = 0;
function fxUpdate(dt, simDt) {
  FX.time += dt;
  for (const m of FX.marks) m.t += dt; FX.marks = FX.marks.filter(m => m.t < 0.9);
  for (const c of FX.clouds) { c.x += c.s * dt * 2; c.y += c.s * dt * 0.6; const lim = MAP * WHW + 600; if (c.x > lim) { c.x = -lim; c.y = rr(0, MAP * WTH); } }
  updateParticles(dt);
  if (simDt <= 0) return;
  _smokeT += simDt;
  if (_smokeT < 0.18) return;
  _smokeT = 0;
  const { i0, i1, j0, j1 } = _vis;
  const _crew = crewCounts();
  for (const b of SIM.buildings) {
    if (b.x + 4 < i0 || b.x > i1 + 1 || b.y + 4 < j0 || b.y > j1 + 4) continue;
    const d = BUILDINGS[b.type];
    if (b.progress >= 1 && b.cond !== undefined && b.cond < 0.35 && rand() < 0.08) { const p = proj(b.x + rand() * d.w, b.y + rand() * d.h, rand() * 20); emit('dust', p[0], p[1]); }
    if (b.progress < 1) { if (_crew.get(b.id) && rand() < 0.3) { const p = proj(b.x + rand() * d.w, b.y + rand() * d.h, 0); emit('dust', p[0], p[1] - 4); } continue; }
    const s = spriteForBuilding(b); const o = proj(b.x, b.y, 0);
    const active = !d.workers || b.workers.length > 0;
    if (d.smoke && active && s.smoke.length && rand() < 0.45) for (const sm of s.smoke) emit('smoke', o[0] + sm[0], o[1] + sm[1]);
    if (s.anchors.fire && rand() < 0.5) emit('spark', o[0] + s.anchors.fire[0], o[1] + s.anchors.fire[1] - 4);
    if (s.anchors.jet) emit('drop', o[0] + s.anchors.jet[0], o[1] + s.anchors.jet[1] - 4, 2);
    if (s.anchors.fire && rand() < 0.4) emit('smoke', o[0] + s.anchors.fire[0], o[1] + s.anchors.fire[1] - 14);
  }
}
SIM.hooks.chip = (x, y) => { const p = proj(x, y, 6); emit('chip', p[0], p[1] - 4, 2); };
SIM.hooks.built = (b) => { const d = BUILDINGS[b.type]; for (let k = 0; k < 10; k++) { const p = proj(b.x + rand() * d.w, b.y + rand() * d.h, 0); emit('puff', p[0], p[1]); } };

// ---------- minimap ----------
const MINI = { base: null, t: 0 };
function renderMinimapBase() {
  const S = 2; // px per tile step
  const w = MAP * 2 * S, h = MAP * S + 2;
  const c = MINI.base || makeCanvas(w, h); MINI.base = c;
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h);
  const col = { 0: '#6e8c3c', 1: '#5fa036', 2: '#8c7a52', 3: '#cdb685', 4: '#2f6684', 5: '#9a968c', 6: '#a0624a', 7: '#b89a68' };
  for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
    const k = idx(i, j);
    let cl = col[W.terr[k]];
    if (W.tree[k]) { const tr = W.trees[W.tree[k] - 1]; if (tr && !tr.dead && !tr.stump) cl = '#2f5a2a'; }
    if (W.occ[k]) { const b = getB(W.occ[k]); if (b) { const cat = BUILDINGS[b.type].cat; cl = cat === 'castle' || b.type === 'keep' ? '#e8e0d0' : cat === 'farm' ? '#d8c060' : cat === 'faith' ? '#f0e8a0' : '#c87850'; } }
    const x = (i - j + MAP) * S, y = (i + j) * S / 2;
    g.fillStyle = cl; g.fillRect(x, y, S * 2, S);
  }
}
function drawMinimap(mc, vw, vh) {
  const g = mc.getContext('2d');
  MINI.t -= 1;
  if (!MINI.base || MINI.t <= 0) { renderMinimapBase(); MINI.t = 60; }
  g.clearRect(0, 0, mc.width, mc.height);
  const sc = Math.min(mc.width / MINI.base.width, mc.height / MINI.base.height);
  const ox = (mc.width - MINI.base.width * sc) / 2, oy = (mc.height - MINI.base.height * sc) / 2;
  g.drawImage(MINI.base, ox, oy, MINI.base.width * sc, MINI.base.height * sc);
  // workers
  g.fillStyle = '#fff';
  for (const w of SIM.workers) { const x = (w.x - w.y + MAP) * 2 * sc + ox, y = (w.x + w.y) * sc + oy; g.fillRect(x, y, 1.2, 1.2); }
  g.fillStyle = '#ff5a4a';
  for (const w of SIM.soldiers) { const x = (w.x - w.y + MAP) * 2 * sc + ox, y = (w.x + w.y) * sc + oy; g.fillRect(x - 0.5, y - 0.5, 2, 2); }
  g.fillStyle = '#ff3a28'; for (const e of SIM.enemies || []) if (e.state === 'hunt' || e.kind === 'thief') { const x = (e.x - e.y + MAP) * 2 * sc + ox, y = (e.x + e.y) * sc + oy; g.fillRect(x - 1, y - 1, 3, 3); }
  // camera rect: world-screen units -> minimap: x_m = (sx/WHW + MAP)*2*sc, y_m = (sy/WHH)*sc
  const toM = (sx, sy) => [(sx / WHW + MAP) * 2 * sc + ox, (sy / WHH) * sc + oy];
  const a = toM(CAM.x - vw / 2 / CAM.z, CAM.y - vh / 2 / CAM.z), b = toM(CAM.x + vw / 2 / CAM.z, CAM.y + vh / 2 / CAM.z);
  g.strokeStyle = '#ffe8a0'; g.lineWidth = 1.2; g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  MINI.sc = sc; MINI.ox = ox; MINI.oy = oy;
}
function minimapToWorldScreen(mx, my) {
  const sc = MINI.sc, ox = MINI.ox, oy = MINI.oy;
  return [((mx - ox) / (2 * sc) - MAP) * WHW, ((my - oy) / sc) * WHH];
}

// ---------- life around the homes: the household's homemaker and children outside the door ----------
function householdFigures(b, t) {
  const res = residents(b); if (!res.length) return [];
  const out = [], seen = new Set(), kids = [];
  for (const w of res) for (const k of familyKids(w)) { if (!seen.has(k)) { seen.add(k); kids.push([k, w]); } }
  const married = res.some(w => w.spouse);
  const d = BUILDINGS[b.type], fx = b.x + d.w / 2, fy = b.y + d.h + 0.4; // the yard in front of the door
  if (married || kids.length) {
    const mum = res.find(w => w.female) || res[0];
    const ph = t * 0.25 + b.id, x = fx - 0.45 + Math.sin(ph) * 0.18, y = fy + 0.05;
    out.push({ k: x + y, x, y, fam: { tunic: ['#7a4a3a', '#5a6248', '#6a5a7a', '#8a6a4a'][b.id % 4], skin: mum.skin, hair: mum.hair, hood: '#d8ceb4', t: t + b.id, face: Math.cos(ph) > 0 ? 1 : -1, moving: false, anim: (Math.floor(t / 4 + b.id) % 3 === 0) ? 'hammer' : 'idle', female: true } });
  }
  kids.slice(0, 3).forEach(([k, par], i) => {
    const ph = t * (0.7 + i * 0.13) + b.id * 1.7 + i * 2.1, run = Math.sin(t * 0.21 + i + b.id) > 0.2;
    const x = fx + 0.2 + i * 0.32 + (run ? Math.sin(ph) * 0.45 : 0), y = fy + 0.3 + (run ? Math.cos(ph) * 0.22 : 0);
    out.push({ k: x + y, x, y, fam: { child: true, tunic: ['#a58e6a', '#7a3a2a', '#5a6a7a', '#8a8a5a'][(b.id + i) % 4], skin: par.skin, hair: par.hair, t: t * 1.3 + i, face: run ? (Math.cos(ph) > 0 ? 1 : -1) : 1, moving: run, anim: run ? 'walk' : 'idle', hood: k.female ? par.hair : null } });
  });
  return out;
}
// ---------- the newcomer bar over the gathering fire ----------
function drawArrivalBar(ctx) {
  const c = SIM.camp; if (!c) return;
  const pop = population(), cap = housingCap();
  const p = proj(c.x + 1, c.y + 1, 50), w = 46, h = 6, x = p[0] - w / 2, y = p[1];
  ctx.save();
  ctx.fillStyle = 'rgba(28,20,12,0.78)'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = '#3a2c1e'; ctx.fillRect(x, y, w, h);
  const full = pop >= cap, f = full ? 1 : (SIM.migProg || 0);
  const gr = ctx.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, full ? '#7a6a50' : '#b8862e'); gr.addColorStop(1, full ? '#9a8a6a' : '#e8c060');
  ctx.fillStyle = gr; ctx.fillRect(x, y, w * f, h);
  ctx.font = '600 10px Palatino, Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(20,14,8,0.85)'; ctx.fillText(full ? 'Homes full ' + pop + '/' + cap : pop + '/' + cap, p[0] + 1, y - 2);
  ctx.fillStyle = full ? '#d9c79c' : '#f2dc9a'; ctx.fillText(full ? 'Homes full ' + pop + '/' + cap : pop + '/' + cap, p[0], y - 3);
  ctx.restore();
}

// ---------- the village children dance round the maypole, each holding a ribbon ----------
function maypoleDancers(b, t) {
  let kids = 0; for (const w of SIM.workers) kids += w.kids ? w.kids.length : 0;
  const day = !(typeof isNight === 'function' && isNight());
  const n = Math.min(8, Math.max(day ? 4 : 0, Math.ceil(kids / 2))); if (!n) return [];
  const cx = b.x + 1, cy = b.y + 1, cols = ['#b23a2a', '#2f4f8a', '#e8e0c8', '#d6a830', '#4a7a3a'], tun = ['#a58e6a', '#7a3a2a', '#5a6a7a', '#8a8a5a', '#6a5a7a'];
  const out = [];
  for (let k = 0; k < n; k++) {
    const dir = k % 2 ? 1 : -1, an = t * 0.7 * dir + k / n * Math.PI * 2, r = 1.75 + 0.35 * Math.sin(t * 2.2 + k * Math.PI);
    const x = cx + Math.cos(an) * r, y = cy + Math.sin(an) * r;
    const vx = -Math.sin(an) * dir, vy = Math.cos(an) * dir;
    out.push({ k: x + y, x, y, ribbon: [cx, cy, cols[k % cols.length]], fam: { child: true, id: 9000 + b.id * 10 + k, tunic: tun[(k + b.id) % 5], skin: ['#e0b48c', '#c8946a', '#a8764c'][k % 3], hair: ['#3a2a1c', '#7a5230', '#c8a060', '#2a1e14'][k % 4], female: k % 3 === 0, t: t * 1.4 + k, face: vx - vy >= 0 ? 1 : -1, moving: true, anim: 'walk' } });
  }
  return out;
}
