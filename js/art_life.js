'use strict';
// Realistic trees, rocks, people and animals. Functions here replace the earlier versions in art.js.
// Sun from the upper-left: lit faces warm, shaded faces darker and cooler. No outlines anywhere.

// ---------- shared helpers ----------
const LF_L = (() => { const x = -0.55, y = -0.62, z = 0.56, n = Math.hypot(x, y, z); return [x / n, y / n, z / n]; })();
const LF_GREENS = ['#1f2712', '#2a3418', '#36411f', '#3f4a24', '#4b572b', '#5d6b33', '#6f7a3a', '#838b47', '#9a9c5a'];
const LF_OLIVE = ['#252a1c', '#323826', '#3f4730', '#4d563a', '#5c6645', '#6c7550', '#7e865e', '#939870', '#aaa986'];
const LF_DARK = ['#161d10', '#1d2614', '#253019', '#2e3a1e', '#384524', '#43502a', '#525e32', '#646e3c', '#787f4a'];
function lfRamp(ramp, b) { return ramp[clamp(Math.round(b * (ramp.length - 1)), 0, ramp.length - 1)]; }

// Paint foliage clumps out of many small leaf dabs. Each clump is shaded like a rough sphere,
// plus a per-clump offset (c.g) for crown-level light / occlusion. Clumps are drawn in array order.
function lfClumps(g, clumps, ramp, R, dens) {
  for (const c of clumps) {
    const ry = c.ry || c.r * 0.85, n = Math.ceil(Math.PI * c.r * ry * (dens || 1.1));
    // dark under-layer so gaps read as deep interior, not holes
    for (let i = 0; i < n * 0.25; i++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * 0.8;
      g.fillStyle = lfRamp(ramp, 0.08 + R() * 0.12 + c.g * 0.3);
      g.beginPath(); g.arc(c.x + Math.cos(a) * d * c.r, c.y + Math.sin(a) * d * ry, 1.3 + R(), 0, 7); g.fill();
    }
    const dabs = [];
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, edge = 0.82 + 0.3 * Math.sin(a * 3 + c.x) * R(), d = Math.sqrt(R()) * edge;
      const u = Math.cos(a) * d, v = Math.sin(a) * d, nz = Math.sqrt(Math.max(0, 1 - Math.min(1, u * u + v * v)));
      const lit = u * LF_L[0] + v * LF_L[1] + nz * LF_L[2];
      const b = clamp(0.5 * lit + 0.42 + c.g + (R() - 0.5) * 0.28, 0, 1);
      dabs.push([c.x + u * c.r, c.y + v * ry, nz + R() * 0.3, b, 0.55 + R() * 0.75]);
    }
    dabs.sort((p, q) => p[2] - q[2]);
    for (const [x, y, , b, s] of dabs) {
      g.fillStyle = lfRamp(ramp, b);
      if (s < 0.9) g.fillRect(x - 0.5, y - 0.5, 1.2, 1.2);
      else { g.beginPath(); g.ellipse(x, y, s, s * 0.8, R() * 3, 0, 7); g.fill(); }
    }
  }
}
function lfContact(g, x, y, rx, ry, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rx);
  gr.addColorStop(0, `rgba(25,20,8,${a})`); gr.addColorStop(1, 'rgba(25,20,8,0)');
  g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y);
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, 7); g.fill(); g.restore();
}
function lfTufts(g, x, y, R, n, spread) {
  for (let i = 0; i < n; i++) {
    const tx = x + (R() - 0.5) * spread, ty = y + (R() - 0.3) * spread * 0.35;
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = R() < 0.5 ? '#8a8a4a' : (R() < 0.5 ? '#6f7238' : '#a49a62'); g.lineWidth = 0.7;
      const a = -Math.PI / 2 + (R() - 0.5) * 1.6, l = 2 + R() * 3;
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + Math.cos(a) * l, ty + Math.sin(a) * l); g.stroke();
    }
  }
}
// tapered limb, shaded lit-left / dark-right
function lfLimb(g, x0, y0, x1, y1, w0, w1, dark, lite) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, px = -dy / L, py = dx / L;
  g.fillStyle = dark; g.beginPath();
  g.moveTo(x0 + px * w0, y0 + py * w0); g.lineTo(x1 + px * w1, y1 + py * w1);
  g.lineTo(x1 - px * w1, y1 - py * w1); g.lineTo(x0 - px * w0, y0 - py * w0); g.closePath(); g.fill();
  const s = px < 0 ? 1 : -1; // side facing the upper-left light
  g.fillStyle = lite; g.beginPath();
  g.moveTo(x0 + s * px * w0, y0 + s * py * w0); g.lineTo(x1 + s * px * w1, y1 + s * py * w1);
  g.lineTo(x1 + s * px * w1 * 0.1, y1 + s * py * w1 * 0.1); g.lineTo(x0 + s * px * w0 * 0.1, y0 + s * py * w0 * 0.1); g.closePath(); g.fill();
}

// ---------- conifers: tall Mediterranean cypress and umbrella / Aleppo pines ----------
function makeConifer(seed, scale) {
  const R = mulberry32(seed * 7 + 3); AR = R;
  const cypress = seed % 2 === 0;
  if (cypress) {
    // each variant gets its own height, girth and tip shape; ragged, very dark foliage
    const c = makeCanvas(44, 104), g = c.getContext('2d'), bx = 22, by = 96;
    const H = (38 + R() * 40) * scale, W = (4.2 + R() * 4.2) * scale, tipP = 0.5 + R() * 0.7;
    lfContact(g, bx + 1, by, W * 1.5, W * 0.6, 0.45);
    lfLimb(g, bx, by, bx + (R() - 0.5), by - 6, 1.5, 1.1, '#33271b', '#56442f');
    const clumps = [];
    for (let i = 0; i < Math.round(H * 1.3); i++) {
      const t = R(), y = by - 4 - t * H;
      const prof = Math.pow(Math.sin(Math.min(1, t + 0.07) * Math.PI), tipP) * (1 - t * 0.3);
      const rag = R() < 0.18 ? 1.35 : 1; // a few tufts poke out of the silhouette
      const w = W * prof * rag, x = bx + (R() * 2 - 1) * w * 0.8;
      const side = (x - bx) / (W + 0.01);
      clumps.push({ x, y, r: (1.6 + R() * 1.9) * scale * (0.6 + prof * 0.5), ry: (2 + R() * 2.2) * scale, g: -side * 0.2 - 0.16 + t * 0.07 });
    }
    clumps.sort((a, b) => a.y - b.y);
    lfClumps(g, clumps, LF_DARK, R, 1.35);
    return { c, ax: bx, ay: by };
  }
  // umbrella / Aleppo pine: tall leaning bare trunk, flat dark crown in layered pads
  const c = makeCanvas(96, 84), g = c.getContext('2d'), bx = 48, by = 76;
  lfContact(g, bx + 2, by, 10 * scale, 4 * scale, 0.4);
  const lean = (R() - 0.5) * 9 * scale, th = (24 + R() * 9) * scale, tx = bx + lean, ty = by - th;
  lfLimb(g, bx, by, tx, ty, 2.2 * scale, 1.1, '#3b2d20', '#6b553b');
  for (let k = 0; k < 4; k++) {
    const a = -Math.PI / 2 + (k - 1.5) * 0.7 + (R() - 0.5) * 0.3, l = (9 + R() * 8) * scale;
    const y0 = ty + 4 + R() * 6, x0 = bx + lean * ((by - y0) / th);
    lfLimb(g, x0, y0, x0 + Math.cos(a) * l, y0 + Math.sin(a) * l * 0.55, 0.9, 0.4, '#3b2d20', '#5f4b34');
  }
  const pads = [], RX = (20 + R() * 5) * scale;
  for (let i = 0; i < 16; i++) {
    const a = R() * 6.283, d = Math.sqrt(R());
    const x = tx + Math.cos(a) * d * RX, y = ty - 5 * scale + Math.sin(a) * d * RX * 0.5 - (1 - d) * 7 * scale;
    pads.push({ x, y, r: (6 + R() * 4) * scale, ry: (4 + R() * 2.5) * scale, g: -(x - tx) / RX * 0.12 - (y - ty) / RX * 0.4 - 0.06 });
  }
  pads.sort((a, b) => a.y - b.y);
  lfClumps(g, pads, LF_DARK, R, 1.25);
  return { c, ax: bx, ay: by };
}

// ---------- broad trees: olive, oak and date palms ----------
function makeDeciduous(seed, scale) {
  const R = mulberry32(seed * 13 + 5); AR = R;
  const kind = ['olive', 'palm', 'agave', 'palm', 'oak', 'palm'][seed % 6];
  if (kind === 'palm') return lfPalm(R, scale);
  if (kind === 'agave') return lfAgave(R, scale);
  return lfOrchardTree(R, scale, kind === 'olive');
}
const LF_ORCH = ['#1b2610', '#243314', '#2e4119', '#3f5a24', '#4a672a', '#587631', '#6f8a3a', '#83994a', '#98aa5e'];
const LF_SILV = ['#222a1a', '#2e3824', '#3c4a2e', '#4a5a38', '#5a6a44', '#6a7a50', '#7e8c62', '#929e76', '#a8b08c'];
// olive / oak: short thick gnarled trunk branching low, wide irregular canopy of separate clumps with gaps
function lfOrchardTree(R, scale, olive) {
  const c = makeCanvas(96, 80), g = c.getContext('2d'), bx = 48, by = 72;
  const RX = (olive ? 17 : 20) * scale * (0.85 + R() * 0.3), RY = RX * (0.52 + R() * 0.12);
  const cx = bx + (R() - 0.5) * 4, cy = by - (olive ? 15 : 18) * scale - RY * 0.5;
  lfContact(g, bx + 3, by, RX * 0.95, RX * 0.32, 0.42);
  const bark = olive ? ['#463e32', '#7a6e58'] : ['#3a2c1f', '#6a543a'];
  // gnarled trunk: two kinked segments, then 3-5 limbs fanning out low
  const k1x = bx + (R() - 0.5) * 3 * scale, k1y = by - 4 * scale, fx = bx + (R() - 0.5) * 4 * scale, fy = by - (olive ? 7 : 9) * scale;
  lfLimb(g, bx, by, k1x, k1y, 3.4 * scale, 2.8 * scale, bark[0], bark[1]);
  lfLimb(g, k1x, k1y, fx, fy, 2.8 * scale, 2.2 * scale, bark[0], bark[1]);
  g.fillStyle = bark[0]; g.beginPath(); g.ellipse(bx, by - 0.5, 4.2 * scale, 1.5, 0, 0, 7); g.fill();
  const groups = [], ng = 4 + Math.floor(R() * 3);
  for (let k = 0; k < ng; k++) {
    const a = Math.PI + (k + 0.5) / ng * Math.PI + (R() - 0.5) * 0.4; // spread across the upper half
    const d = 0.45 + R() * 0.5;
    const gx = cx + Math.cos(a) * RX * d * 1.05, gy = cy + Math.sin(a) * RY * d * 0.8 + RY * 0.35 * (R() - 0.3);
    groups.push([gx, gy]);
    const mx = (fx + gx) / 2 + (R() - 0.5) * 5, my = (fy + gy) / 2 + 2;
    lfLimb(g, fx, fy, mx, my, 1.7 * scale, 1.1 * scale, bark[0], bark[1]);
    lfLimb(g, mx, my, gx, gy, 1.1 * scale, 0.45, bark[0], bark[1]);
  }
  groups.push([cx + (R() - 0.5) * 4, cy - RY * 0.3]);
  const clumps = [];
  for (const [gx, gy] of groups) {
    const n = 2 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const x = gx + (R() - 0.5) * 7 * scale, y = gy + (R() - 0.5) * 4 * scale;
      const dc = Math.hypot((x - cx) / RX, (y - cy) / RY);
      clumps.push({ x, y, r: (olive ? 4.2 : 5) * scale * (0.7 + R() * 0.5), ry: (olive ? 3.2 : 3.8) * scale * (0.7 + R() * 0.45),
        g: -0.14 * (1 - Math.min(1, dc)) - (x - cx) / RX * 0.12 - (y - cy) / RY * 0.1 - 0.07 });
    }
  }
  clumps.sort((a, b) => a.y - b.y);
  lfClumps(g, clumps, olive ? LF_SILV : LF_ORCH, R, 1.2);
  lfTufts(g, bx, by + 1, R, 2, 14);
  return { c, ax: bx, ay: by };
}
function lfAgave(R, scale) {
  const c = makeCanvas(64, 46), g = c.getContext('2d'), bx = 32, by = 38;
  lfContact(g, bx + 1, by, 16, 5, 0.45);
  { // dry scrub growing behind the agaves
    const cl = [];
    for (let i = 0; i < 5; i++) { const x = bx + (R() - 0.5) * 26 * scale; cl.push({ x, y: by - 6 * scale + (R() - 0.8) * 5, r: (4 + R() * 3) * scale, ry: (3 + R() * 2) * scale, g: -(x - bx) / 26 * 0.2 }); }
    cl.sort((p, q) => p.y - q.y); lfClumps(g, cl, LF_DRY, R, 1.2);
  }
  const n = 2 + Math.floor(R() * 3);
  for (let p = 0; p < n; p++) {
    const px = bx + (R() - 0.5) * 22 * scale, py = by - 1 + (R() - 0.5) * 6, sz = (8 + R() * 5) * scale;
    const lv = [];
    for (let i = 0; i < 22; i++) lv.push(R() * 6.283);
    lv.sort((a, b) => Math.sin(a) - Math.sin(b)); // back leaves first
    for (const a of lv) {
      const up = 0.4 + R() * 0.9, L = sz * (0.7 + R() * 0.5);
      const ex = px + Math.cos(a) * L * 0.8, ey = py + Math.sin(a) * L * 0.35 - L * up;
      const lit = clamp(0.5 - Math.cos(a) * 0.3 - Math.sin(a) * 0.15 + (R() - 0.5) * 0.2, 0, 1);
      const col = shade('#5e7a3a', 0.55 + lit * 0.6), w = 1.4 * scale;
      const dx = ex - px, dy = ey - py, l = Math.hypot(dx, dy) || 1;
      g.fillStyle = col; g.beginPath(); g.moveTo(px - dy / l * w, py + dx / l * w); g.lineTo(ex, ey); g.lineTo(px + dy / l * w, py - dx / l * w); g.closePath(); g.fill();
    }
    if (R() < 0.35) { g.strokeStyle = '#6e5a38'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(px, py - 2); g.lineTo(px + 1, py - sz * 2.2); g.stroke(); }
  }
  lfTufts(g, bx, by + 1, R, 2, 14);
  return { c, ax: bx, ay: by };
}
const LF_DRY = ['#3a3820', '#4a4628', '#5c5632', '#6e6a3e', '#7f7a48', '#8a8a4a', '#9c9660', '#aea676', '#beb58a'];
function lfShrub(R, scale) {
  const c = makeCanvas(64, 46), g = c.getContext('2d'), bx = 32, by = 38;
  lfContact(g, bx + 1, by, 17, 5, 0.45);
  const cl = [];
  for (let i = 0; i < 10; i++) {
    const x = bx + (R() - 0.5) * 26 * scale, y = by - 6 * scale + (R() - 0.5) * 7;
    cl.push({ x, y, r: (5 + R() * 4) * scale, ry: (4 + R() * 2.5) * scale, g: -(x - bx) / 20 * 0.2 - 0.04 });
  }
  cl.sort((a, b) => a.y - b.y);
  // a few bare twigs poking out
  for (let i = 0; i < 5; i++) { g.strokeStyle = '#5a4830'; g.lineWidth = 0.6; const x = bx + (R() - 0.5) * 22; g.beginPath(); g.moveTo(x, by - 2); g.lineTo(x + (R() - 0.5) * 8, by - 14 - R() * 6); g.stroke(); }
  lfClumps(g, cl, LF_DRY, R, 1.2);
  lfTufts(g, bx, by + 1, R, 2, 16);
  return { c, ax: bx, ay: by };
}
function lfPalm(R, scale) {
  const c = makeCanvas(70, 80), g = c.getContext('2d'), bx = 35, by = 72;
  lfContact(g, bx + 2, by, 7, 2.6, 0.45);
  const H = (30 + R() * 9) * scale, lean = (R() < 0.5 ? -1 : 1) * (3 + R() * 5) * scale;
  const tx = bx + lean, ty = by - H;
  const P = (t) => [bx + lean * t * t, by - H * t]; // curved trunk
  // trunk: ringed segments, lit left
  for (let i = 0; i < 26; i++) {
    const t0 = i / 26, t1 = (i + 1) / 26, a = P(t0), b = P(t1), w = 1.8 - t0 * 0.45;
    const ring = i % 2 === 0;
    lfLimb(g, a[0], a[1], b[0], b[1], w, w * 0.96, ring ? '#5a4630' : '#66513a', ring ? '#8a7050' : '#7a6040');
  }
  // dead hanging fronds and date clusters under the crown
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * 6.283 + R(), ex = tx + Math.cos(a) * 4, ey = ty + 8 + R() * 4;
    g.strokeStyle = R() < 0.5 ? '#6e5a38' : '#5a4a30'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(tx, ty + 1); g.quadraticCurveTo(tx + Math.cos(a) * 4, ty + 2, ex, ey); g.stroke();
  }
  for (let k = 0; k < 3; k++) { g.fillStyle = k % 2 ? '#8a5a24' : '#a0682a'; g.beginPath(); g.ellipse(tx + (k - 1) * 2.2, ty + 2.5, 1.4, 1.9, 0, 0, 7); g.fill(); }
  // living fronds: back ones first (darker), front ones last
  const fr = [], nf = 9 + Math.floor(R() * 4);
  for (let k = 0; k < nf; k++) fr.push((k / nf) * 6.283 + R() * 0.4);
  fr.sort((a, b) => Math.sin(a) - Math.sin(b));
  for (const a of fr) {
    const L = (13 + R() * 6) * scale, dx = Math.cos(a), dy = Math.sin(a) * 0.5;
    const lift = (5 + R() * 3) * scale;
    const ex = tx + dx * L, ey = ty + dy * L + L * 0.38, mx = tx + dx * L * 0.5, my = ty + dy * L * 0.5 - lift;
    const front = Math.sin(a), litSide = -dx * 0.6 - Math.sin(a) * 0.3;
    const bb = clamp(0.45 + litSide * 0.3 + front * 0.1, 0.1, 0.95);
    g.strokeStyle = lfRamp(LF_GREENS, bb * 0.7); g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
    for (let i = 2; i <= 16; i++) {
      const t = i / 17, it = 1 - t;
      const px = it * it * tx + 2 * it * t * mx + t * t * ex, py = it * it * ty + 2 * it * t * my + t * t * ey;
      const ll = (3.6 * (1 - t * 0.6) + R()) * scale;
      for (const s of [-1, 1]) {
        const ang = Math.atan2(dy, dx) + s * 1.1;
        g.strokeStyle = lfRamp(LF_GREENS, clamp(bb + (s < 0 ? 0.08 : -0.1) + (R() - 0.5) * 0.25, 0, 1));
        g.lineWidth = 0.75;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(ang) * ll * 0.8, py + Math.sin(ang) * ll * 0.5 + ll * 0.55); g.stroke();
      }
    }
  }
  lfTufts(g, bx, by + 1, R, 2, 10);
  return { c, ax: bx, ay: by };
}

// ---------- rocks: weathered sandstone / limestone boulders, rusty iron outcrops ----------
function makeRock(seed, base, big) {
  const R = mulberry32(seed * 31 + 11); AR = R;
  const W = 96, Hh = 64, bx = 48, by = 52;
  const c = makeCanvas(W, Hh), g = c.getContext('2d');
  const iron = base === '#8b5a44' || base === '#7e5a3a' || base === '#8c8780';
  const huge = big && seed % 3 !== 1; // a few wide 30-50 px outcrop clusters
  lfContact(g, bx + 3, by + 1, huge ? 34 : big ? 26 : 19, huge ? 10 : big ? 8 : 6, 0.5);
  // boulders (front ones last)
  const bs = [], n = huge ? 5 + (R() < 0.5 ? 1 : 0) : big ? 3 : 2;
  for (let k = 0; k < n; k++) {
    const rx = (huge ? 10 : big ? 9 : 7) + R() * (huge ? 8 : big ? 7 : 5) - k * 1.1;
    const vr = []; for (let i = 0; i < 7; i++) vr.push(0.86 + R() * 0.2);
    bs.push({ x: bx + (R() - 0.5) * (huge ? 40 : big ? 26 : 18), y: by - 1 - R() * (huge ? 8 : 5) + k * 1.5, rx, h: rx * (0.75 + R() * 0.55), seeds: [], sq: 1.6 + R() * 0.9, vr });
  }
  bs.sort((a, b) => a.y - b.y);
  for (const b of bs) for (let i = 0; i < 6 + Math.floor(R() * 4); i++) {
    const a = R() * 6.283, d = Math.sqrt(R()) * 0.95, u = Math.cos(a) * d, v = -Math.abs(Math.sin(a)) * d;
    const nz = Math.sqrt(Math.max(0.05, 1 - u * u - v * v));
    let nx = u * 1.2 + (R() - 0.5) * 0.9, ny = v * 1.1 + (R() - 0.5) * 0.8, nzz = nz * 0.8 + (R() - 0.3) * 0.4, l = Math.hypot(nx, ny, nzz);
    b.seeds.push({ x: b.x + u * b.rx, y: b.y + v * b.h, n: [nx / l, ny / l, nzz / l] });
  }
  const img = g.getImageData(0, 0, W, Hh), D = img.data, bc = hexToRgb(base);
  const rust = hexToRgb('#9a4e2a'), dark = hexToRgb('#3a2c24');
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let hit = null, cov = 0, su = 0, sv = 0;
    for (let k = bs.length - 1; k >= 0; k--) {
      const b = bs[k], u = (x + 0.5 - b.x) / b.rx;
      const ang = (Math.atan2(y - b.y, x - b.x) / 6.2832 + 1) % 1 * 7, i0 = Math.floor(ang), fr = ang - i0, wob = b.vr[i0 % 7] * (1 - fr) + b.vr[(i0 + 1) % 7] * fr; // angular polygonal outline
      let v, r;
      if (y + 0.5 <= b.y) { v = (y + 0.5 - b.y) / b.h; r = Math.pow(Math.pow(Math.abs(u), b.sq) + Math.pow(Math.abs(v), b.sq), 1 / b.sq); }
      else { v = (y + 0.5 - b.y) / (b.rx * 0.3); r = Math.hypot(u, v); }
      r /= wob;
      if (r < 1) { hit = b; cov = clamp((1 - r) * b.rx * 0.9, 0, 1); su = u; sv = v; break; }
    }
    if (!hit) continue;
    // nearest two facets
    let d1 = 1e9, d2 = 1e9, f1 = null, f2 = null;
    for (const s of hit.seeds) {
      const dd = (x - s.x) * (x - s.x) + (y - s.y) * (y - s.y) * 1.6;
      if (dd < d1) { d2 = d1; f2 = f1; d1 = dd; f1 = s; } else if (dd < d2) { d2 = dd; f2 = s; }
    }
    const smz = Math.sqrt(Math.max(0, 1 - su * su - Math.min(1, sv * sv)));
    const nx = f1.n[0], ny = f1.n[1], nz = f1.n[2] + smz * 0;
    const nl = Math.hypot(nx, ny, nz);
    let lit = Math.max(0, (nx * LF_L[0] + ny * LF_L[1] + nz * LF_L[2]) / nl);
    let k = 0.56 + 0.62 * lit;
    const edge = Math.sqrt(d2) - Math.sqrt(d1);
    if (edge < 0.7 && f2) {
      const l2 = Math.max(0, f2.n[0] * LF_L[0] + f2.n[1] * LF_L[1] + f2.n[2] * LF_L[2]);
      k *= l2 > lit ? 0.9 : 1.02; // creases dark, ridges catch light
    }
    if (sv > 0) k *= 0.78 - sv * 0.2; // occluded underside near the ground
    const grain = (hash2(x, y, seed) - 0.5) * 0.07 + (vnoise(x * 0.35, y * 1.4, seed + 5) - 0.5) * 0.08;
    k *= 1 + grain;
    let col = bc;
    if (iron) {
      const m = vnoise(x * 0.55, y * 0.09, seed + 9), m2 = vnoise(x * 0.3, y * 0.3, seed + 4); // vertical rust streaks
      col = m > 0.6 ? mixRgb(bc, rust, Math.min(0.85, (m - 0.6) * 2.6)) : m2 < 0.28 ? mixRgb(bc, dark, (0.28 - m2) * 2) : bc;
    } else {
      const m = vnoise(x * 0.25, y * 0.6, seed + 3);
      col = mixRgb(bc, [bc[0] * 0.9, bc[1] * 0.88, bc[2] * 0.85], m); // ochre staining
    }
    const cool = lit < 0.35 ? (0.35 - lit) * 0.18 : 0;
    const i4 = (y * W + x) * 4, a = cov * 255, A = a / 255, oa = D[i4 + 3] / 255;
    const rr = clamp(col[0] * k * (1 - cool), 0, 255), gg = clamp(col[1] * k, 0, 255), b2 = clamp(col[2] * k * (1 + cool * 0.8), 0, 255);
    D[i4] = rr * A + D[i4] * (1 - A); D[i4 + 1] = gg * A + D[i4 + 1] * (1 - A); D[i4 + 2] = b2 * A + D[i4 + 2] * (1 - A);
    D[i4 + 3] = Math.min(255, (A + oa * (1 - A)) * 255);
  }
  g.putImageData(img, 0, 0);
  // cracks clipped to the stone
  g.save(); g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < (big ? 4 : 2); i++) {
    const b = bs[Math.floor(R() * bs.length)];
    let x = b.x + (R() - 0.5) * b.rx * 0.8, y = b.y - b.h * (0.4 + R() * 0.4);
    g.strokeStyle = 'rgba(35,25,15,0.38)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 3; s++) { x += (R() - 0.5) * 3; y += 1.2 + R() * 1.8; g.lineTo(x, y); }
    g.stroke();
  }
  g.restore();
  // loose pebbles and scrub at the foot
  for (let i = 0; i < (big ? 7 : 4); i++) {
    const x = bx + (R() - 0.5) * (big ? 46 : 34), y = by + R() * 4 - 1, r = 0.8 + R() * 1.2;
    g.fillStyle = shade(base, 0.55); g.beginPath(); g.ellipse(x + 0.4, y + 0.3, r, r * 0.7, 0, 0, 7); g.fill();
    g.fillStyle = shade(base, 1.05); g.beginPath(); g.ellipse(x - 0.2, y - 0.2, r * 0.7, r * 0.5, 0, 0, 7); g.fill();
  }
  if (!iron && R() < 0.7) lfTufts(g, bx + (R() - 0.5) * 20, by + 1, R, 1, 6);
  return { c, ax: bx, ay: by };
}

function lfStump() {
  const c = makeCanvas(30, 22), g = c.getContext('2d'), R = mulberry32(77);
  lfContact(g, 16, 14, 9, 3.5, 0.45);
  // roots
  for (const [dx, dy] of [[-5, 1], [5, 1.5], [1, 2.5]]) lfLimb(g, 15, 13, 15 + dx, 13 + dy, 1.3, 0.4, '#3e2f21', '#5e4a33');
  g.fillStyle = '#3e2f21'; g.fillRect(11, 8, 8, 5); g.beginPath(); g.ellipse(15, 13, 4, 1.8, 0, 0, 7); g.fill();
  g.fillStyle = '#6a543a'; g.fillRect(11, 8, 3, 5);
  for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(20,14,8,0.5)'; g.fillRect(12 + R() * 6, 8.5 + R() * 3, 0.6, 1.8); }
  g.fillStyle = '#b89668'; g.beginPath(); g.ellipse(15, 8, 4, 1.8, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(110,80,45,0.8)'; g.lineWidth = 0.5;
  for (const r of [1, 2.2, 3.2]) { g.beginPath(); g.ellipse(15.2, 8, r, r * 0.45, 0, 0, 7); g.stroke(); }
  return { c, ax: 15, ay: 13 };
}

function initArt() {
  for (let i = 0; i < 6; i++) ART.conifers.push(makeConifer(100 + i, 0.85 + i * 0.05));
  for (let i = 0; i < 6; i++) ART.trees.push(makeDeciduous(200 + i, 0.85 + i * 0.05));
  for (let i = 0; i < 6; i++) ART.rocks.push(makeRock(300 + i, i % 3 === 1 ? '#82603e' : '#8a6440', i % 2 === 0));
  for (let i = 0; i < 4; i++) ART.ironRocks.push(makeRock(400 + i, '#7e5a3a', i % 2 === 0));
  // temperate 'vale' set (green countryside maps)
  ART.conifersVale = []; ART.treesVale = []; ART.rocksVale = []; ART.ironRocksVale = [];
  for (let i = 0; i < 6; i++) ART.conifersVale.push(makeConiferVale(500 + i, 0.85 + i * 0.05));
  for (let i = 0; i < 6; i++) ART.treesVale.push(makeBroadVale(600 + i, 0.9 + (i % 3) * 0.06));
  for (let i = 0; i < 6; i++) ART.rocksVale.push(makeRock(700 + i, i % 3 === 1 ? '#8e8b84' : '#96928a', i % 2 === 0));
  for (let i = 0; i < 4; i++) ART.ironRocksVale.push(makeRock(800 + i, '#8c8780', i % 2 === 0));
  ART.stump = lfStump();
  makeResIcons();
}

// ---------- people ----------
// muted cloth palettes, computed once per colour
const LF_CLOTH = {};
// job colours mapped to muted but distinct period dyes
const LF_DYES = { '#7a2e2e': '#8e3b2c', '#9a4a3a': '#8e3b2c', '#7a3f2e': '#7a4a32', '#3a4f7a': '#4c5e7a', '#5a6a7a': '#4c5e7a', '#7a6a8a': '#5f5870',
  '#c49a3a': '#a8843e', '#a8713e': '#9a7046', '#e2dccb': '#ddd3bb', '#efe7d2': '#ddd3bb', '#d9d2bf': '#d4c9ac', '#4f6b2e': '#5a6a38', '#5e8a3a': '#5f7440',
  '#8a7a5c': '#8a7a5c', '#8a5a2e': '#86603a', '#7d7a72': '#6e6c66' };
function lfCloth(hex) {
  let p = LF_CLOTH[hex]; if (p) return p;
  const c = hexToRgb(hex), grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  let m = LF_DYES[hex] ? hexToRgb(LF_DYES[hex]) : [c[0] + (grey * 1.04 + 6 - c[0]) * 0.25, c[1] + (grey - c[1]) * 0.25, c[2] + (grey * 0.88 - 4 - c[2]) * 0.25];
  if (!LF_DYES[hex] && grey > 200) m = [221, 211, 187]; // whites become undyed linen
  const k = 0.95;
  p = LF_CLOTH[hex] = {
    lit: rgbStr([m[0] * k * 1.12, m[1] * k * 1.1, m[2] * k * 1.05]), base: rgbStr([m[0] * k, m[1] * k, m[2] * k]),
    dark: rgbStr([m[0] * 0.62, m[1] * 0.63, m[2] * 0.7]), deep: rgbStr([m[0] * 0.42, m[1] * 0.42, m[2] * 0.48]),
  };
  return p;
}
const LF_SKINP = {};
function lfSkinPal(hex) {
  let p = LF_SKINP[hex]; if (p) return p;
  const c = mixRgb(hexToRgb(hex || '#b07a52'), [176, 122, 82], 0.45);
  return (LF_SKINP[hex] = { base: rgbStr(c), dark: rgbStr([c[0] * 0.66, c[1] * 0.62, c[2] * 0.62]), hi: rgbStr(mixRgb(c, [255, 235, 205], 0.35)) });
}

// stable per-person look (beard, hair style, coif colour): from o.id if given, else from skin/hair/tunic
const LF_HASHC = {};
function lfHash(o) {
  if (o.id !== undefined) return (Math.imul((o.id | 0) + 7, 2654435761) >>> 0) >>> 3;
  const k = (o.hair || '') + (o.skin || '') + (o.tunic || '') + (o.female ? 'f' : 'm');
  let h = LF_HASHC[k];
  if (h === undefined) { h = 5381; for (let i = 0; i < k.length; i++) h = (Math.imul(h, 33) + k.charCodeAt(i)) | 0; h = LF_HASHC[k] = (h >>> 0) >>> 3; }
  return h;
}
const LF_COIFS = ['#ddd3bb', '#cfc4a6', '#e6dfcc', '#8e6a4a', '#6e7a86'];
const LF_LIGHT_TUNIC = { '#efe7d2': 1, '#e2dccb': 1, '#d9d2bf': 1 };
const LF_APRON = { '#efe7d2': '#6e5038', '#e2dccb': '#6e5038', '#d9d2bf': '#6e5038', '#8a5a2e': '#d8ceb4', '#7a2e2e': '#d8ceb4', '#a8713e': '#5e4430', '#7a3f2e': '#4e3a28' };
// Core figure (~15 units tall). Returns the head / shoulder geometry for overlays.
function lfFigure(g, sx, sy, o) {
  const t = o.t || 0, f = o.face || 1, child = !!o.child, sit = !!o.sit, warm = !!o.warm;
  const moving = o.moving && !sit;
  const h = lfHash(o);
  const sw = moving ? Math.sin(t * 11) : 0, bob = moving ? Math.abs(Math.sin(t * 11)) * 0.7 : 0;
  const cl = lfCloth(o.tunic || '#8a7a5c'), sk = lfSkinPal(o.skin);
  const anim = child || sit || warm ? 'idle' : o.anim;
  let bend = 0;
  if (anim === 'tend' || anim === 'harvest') bend = 2.2 + Math.sin(t * 5) * 1.1;
  const hr = child ? 1.75 : 1.45;
  const hip = sit ? sy - 3.3 : sy - 7 - bob, sh = hip - (child ? 4.2 : 4.8) + bend * 0.5, hx = sx + bend * f, hy = sh - hr - 0.3;
  // soft contact shadow
  g.fillStyle = 'rgba(20,14,6,0.17)'; g.beginPath(); g.ellipse(sx + 1.4 + (sit ? f * 1.5 : 0), sy + 0.6, sit ? 4 : 3.1, 1.25, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(sx + 1.2, sy + 0.5, 1.9, 0.8, 0, 0, 7); g.fill();
  const female = !!o.female, long = (female && !child) || o.robe;
  // legs: dark hose and boots
  const hose = long ? cl.dark : (o.hose || '#463a2c'), hoseD = long ? cl.deep : (o.hoseD || '#2c241a');
  g.lineCap = 'butt'; g.lineWidth = 1.15;
  if (sit) {
    for (const [dx, col] of [[0.6, hoseD], [-0.4, hose]]) {
      g.strokeStyle = col; g.beginPath(); g.moveTo(sx + dx, hip); g.lineTo(sx + dx + 3.2 * f, hip + 0.3); g.lineTo(sx + dx + 3.6 * f, sy - 0.4); g.stroke();
    }
    g.fillStyle = '#2a1e14'; g.fillRect(sx + 3.2 * f - 0.4, sy - 1, 1.6, 1);
  } else if (!long || moving) {
    g.strokeStyle = hoseD; g.beginPath(); g.moveTo(sx + 0.7, hip); g.lineTo(sx + 0.7 - sw * 1.8 * f, sy - 0.3); g.stroke();
    g.strokeStyle = hose; g.beginPath(); g.moveTo(sx - 0.7, hip); g.lineTo(sx - 0.7 + sw * 1.8 * f, sy - 0.3); g.stroke();
    if (!long) { g.fillStyle = '#2a1e14'; g.fillRect(sx - 1.45 + sw * 1.8 * f, sy - 1.4, 1.5, 1.4); g.fillRect(sx + 0.05 - sw * 1.8 * f, sy - 1.4, 1.5, 1.4); }
  }
  // back arm (sleeve + hand)
  const armSw = moving ? -sw * 1.8 : 0;
  g.lineCap = 'round'; g.strokeStyle = cl.dark; g.lineWidth = 1.1;
  let bhx = hx - 1.6 * f - armSw * f, bhy = sh + 4.4;
  if (warm) { bhx = hx + 2.4 * f; bhy = sh + 1.9 + Math.sin(t * 2) * 0.2; }
  else if (sit) { bhx = sx + 2.2 * f; bhy = hip - 0.2; }
  g.beginPath(); g.moveTo(hx - 1.2 * f, sh + 0.8); g.lineTo(bhx, bhy); g.stroke();
  g.fillStyle = sk.dark; g.fillRect(bhx - 0.45, bhy - 0.2, 0.9, 0.9);
  // body: tunic to the knee (children shorter), long dress / robe, sitting lap
  const hem = sit ? hip + 1 : long ? sy - 0.6 : hip + (child ? 1.2 : 1.8), hw = long ? 2.3 : child ? 1.6 : 1.85, shw = child ? 1.3 : 1.55;
  g.fillStyle = cl.lit;
  g.beginPath(); g.moveTo(sx - hw, hem); g.lineTo(hx - shw, sh); g.lineTo(hx + shw, sh); g.lineTo(sx + hw, hem); g.closePath(); g.fill();
  if (sit && long) { g.beginPath(); g.moveTo(sx, hip - 0.6); g.lineTo(sx + 3.6 * f, hip - 0.2); g.lineTo(sx + 3.9 * f, sy - 0.5); g.lineTo(sx, sy - 0.8); g.closePath(); g.fill(); }
  g.fillStyle = cl.dark;
  g.beginPath(); g.moveTo(sx + 0.3, hem); g.lineTo(hx + 0.4, sh); g.lineTo(hx + shw, sh); g.lineTo(sx + hw, hem); g.closePath(); g.fill();
  g.strokeStyle = cl.deep; g.lineWidth = 0.55; g.beginPath(); g.moveTo(hx + shw, sh); g.lineTo(sx + hw, hem); g.lineTo(sx - hw * 0.6, hem); g.stroke();
  // apron for trades (o.apron = colour, or by job colour)
  const apron = o.apron || (!child && LF_APRON[o.tunic]);
  if (apron && !sit) {
    const ap = lfCloth(apron);
    g.fillStyle = ap.lit; g.fillRect(sx - 1.2 + 0.3 * f, hip - 1.6, 2.1, hem - hip + 1.5);
    g.fillStyle = ap.dark; g.fillRect(sx + 0.3 + 0.3 * f, hip - 1.6, 0.6, hem - hip + 1.5);
  }
  // belt with a pouch / girdle
  g.fillStyle = cl.deep; g.fillRect(sx - (long ? 1.9 : 1.6), hip - 0.6, long ? 3.8 : 3.2, 0.7);
  if (!child && !long && (h & 1)) { g.fillStyle = '#4e3826'; g.fillRect(sx - 1.2 * f - 0.4, hip - 0.2, 0.9, 1); }
  if (long && !sit) { g.fillStyle = cl.deep; g.fillRect(sx - hw, hem - 0.6, hw * 2, 0.6); }
  // ---- head ----
  g.fillStyle = sk.base; g.beginPath(); g.arc(hx, hy, hr, 0, 7); g.fill();
  g.fillStyle = sk.dark; g.beginPath(); g.arc(hx, hy, hr, -1.2, 1.9); g.fill();
  const hair = o.hair || '#4a3020', style = h % 4;
  const coif = female && !o.noHair;
  if (coif) {
    // coif / headscarf in linen or a dyed cloth, falling behind the shoulders
    const cc = lfCloth(o.coif || LF_COIFS[(h >> 2) % LF_COIFS.length]);
    g.fillStyle = cc.base; g.beginPath(); g.arc(hx - 0.15 * f, hy - 0.45, hr + 0.25, Math.PI, 0); g.closePath(); g.fill();
    g.fillRect(f > 0 ? hx - hr - 0.45 : hx + 0.1, hy - 0.5, hr + 0.35, sh - hy + 1.4);
    g.fillStyle = cc.dark; g.fillRect(hx + 0.5, hy - 0.6, hr - 0.1, f > 0 ? 0.5 : sh - hy + 1.3);
  } else if (o.hood) {
    const hc = lfCloth(o.hood);
    g.fillStyle = hc.base; g.beginPath(); g.arc(hx - 0.15 * f, hy - 0.3, hr + 0.3, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(hx + hr + 0.3, sh + 0.7); g.lineTo(hx - hr - 0.3, sh + 0.7); g.closePath(); g.fill();
    g.fillStyle = hc.dark; g.fillRect(hx + 0.4, hy - 1, hr - 0.1, sh - hy + 1.6);
    g.fillStyle = sk.base; g.beginPath(); g.arc(hx + 0.45 * f, hy + 0.2, hr * 0.7, 0, 7); g.fill();
  } else if (!o.noHair) {
    g.fillStyle = hair;
    if (style === 2 && !child) { // balding: fringe round the back and sides
      g.fillRect(hx - (f > 0 ? hr + 0.1 : -0.2), hy - 0.6, hr * 0.8, 1.4);
    } else {
      const r = hr + (style === 3 ? 0.35 : 0.12);
      g.beginPath(); g.arc(hx - 0.3 * f, hy - 0.3, r, Math.PI * 0.9, Math.PI * 2.08); g.fill();
      if (style === 1 || child && female) g.fillRect(f > 0 ? hx - hr - 0.2 : hx + 0.1, hy - 0.4, hr * 0.9, 2.3); // longer hair at the back
    }
  }
  // face on the side he is facing: lit cheek, eyes, nose shade, mouth or beard
  const fx = hx + (o.hood && !coif ? 0.45 * f : 0);
  g.fillStyle = sk.hi; g.fillRect(fx - 0.95, hy + 0.05, 0.75, 0.65);
  g.fillStyle = '#21160f';
  g.fillRect(fx + 0.6 * f - 0.25, hy - 0.3, 0.5, 0.5);
  g.fillRect(fx - 0.25 * f - 0.2, hy - 0.3, 0.42, 0.45);
  g.fillStyle = sk.dark; g.fillRect(fx + 1.05 * f - 0.22, hy - 0.05, 0.44, 0.6);
  const beard = !female && !child && !o.noBeard && (o.beard || ((h >> 3) % 3 === 0));
  if (beard) {
    g.fillStyle = o.hair === undefined ? '#4a3020' : hair;
    g.beginPath(); g.arc(fx + 0.25 * f, hy + 0.3, hr * 0.92, Math.PI * 0.08, Math.PI * 0.92); g.closePath(); g.fill();
  } else { g.fillStyle = 'rgba(80,36,26,0.85)'; g.fillRect(fx + 0.45 * f - 0.3, hy + 0.75, 0.6, 0.32); }
  // front arm / tool
  const ax = hx + 1.5 * f, ay = sh + 0.8;
  g.strokeStyle = cl.base; g.lineWidth = 1.1;
  let hand = null;
  if (warm) {
    const ex = hx + 3 * f, ey = sh + 1.5 + Math.sin(t * 2 + 1) * 0.2;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey); g.stroke(); hand = [ex, ey];
  } else if (sit) {
    const ex = sx + 2.8 * f, ey = hip - 0.4;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey); g.stroke(); hand = [ex, ey];
  } else if (anim === 'chop' || anim === 'hammer' || anim === 'dig') {
    const a = -1.2 + Math.abs(Math.sin(t * 7)) * 2.2, ca = Math.cos(a) * f, sa = Math.sin(a);
    const ex = ax + ca * 3.6, ey = ay - sa * 3.6;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey); g.stroke();
    const tx = ex + ca * 4.5, ty = ey - sa * 4.5;
    g.strokeStyle = '#6a5034'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(ex - ca, ey + sa); g.lineTo(tx, ty); g.stroke();
    g.fillStyle = anim === 'dig' ? '#6e6a62' : '#8d8f90';
    if (anim === 'hammer') g.fillRect(tx - 1.1, ty - 1.1, 2.2, 2.2);
    else { g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + sa * 1.8 * f + ca * 0.6, ty + ca * 1.8 * f); g.lineTo(tx - ca * 1.2, ty + sa * 1.2); g.closePath(); g.fill(); }
    hand = [ex, ey];
  } else if (anim === 'tend' || anim === 'harvest') {
    const r = Math.sin(t * 5) * 1;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + (1.8 + r) * f, ay + 4); g.stroke(); hand = [ax + (1.8 + r) * f, ay + 4];
  } else if (anim === 'preach') {
    const a = 0.8 + Math.sin(t * 2) * 0.4;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + Math.cos(a) * 4.2 * f, ay - Math.sin(a) * 4.2); g.stroke(); hand = [ax + Math.cos(a) * 4.2 * f, ay - Math.sin(a) * 4.2];
  } else if (o.carry && !child) {
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - 0.3 * f, hy - 1.6); g.stroke();
  } else if (!o.armBusy) {
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + armSw * f, ay + (child ? 3.4 : 4)); g.stroke(); hand = [ax + armSw * f, ay + (child ? 3.4 : 4)];
  }
  if (hand) { g.fillStyle = sk.base; g.fillRect(hand[0] - 0.45, hand[1] - 0.3, 0.9, 0.9); }
  return { f, hx, hy, hr, sh, hip, ax, ay };
}
const LF_FIG = 1.2;
// extra options: o.id (stable look), o.child, o.warm (hands to the fire), o.sit, o.beard / o.noBeard, o.coif (colour), o.apron (colour)
function drawPerson(g, sx, sy, o) {
  const s = o.child ? LF_FIG * 0.65 : LF_FIG;
  g.save(); g.translate(sx, sy); g.scale(s, s); lfPerson(g, 0, 0, o); g.restore();
}
function lfPerson(g, sx, sy, o) {
  const P = lfFigure(g, sx, sy, o);
  if (o.child || o.sit) return;
  if (o.carry) { g.save(); g.translate(P.hx, P.hy - 2.3); g.scale(0.72, 0.72); drawCarry(g, 0, 0, o.carry, P.f); g.restore(); }
  if (o.weapon) {
    const x = P.hx + 2.2 * P.f;
    g.strokeStyle = '#5e4630'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, sy); g.lineTo(x, P.hy - 5); g.stroke();
    g.fillStyle = '#a9abac'; g.beginPath(); g.moveTo(x, P.hy - 8); g.lineTo(x - 0.9, P.hy - 5); g.lineTo(x + 0.9, P.hy - 5); g.closePath(); g.fill();
  }
}
function drawSoldier(g, sx, sy, o) {
  if (o.kind === 'knight') {
    // a warhorse in a blue and gold caparison, the knight riding high on its back
    const f = o.face || 1;
    drawHorse(g, sx, sy, f, o.t || 0, o.moving, '#4a3020');
    g.fillStyle = '#2a4a8a'; g.beginPath(); g.moveTo(sx - 6.4 * f, sy - 10.6); g.lineTo(sx + 4.6 * f, sy - 10.6); g.lineTo(sx + 5.4 * f, sy - 5); g.lineTo(sx - 6.8 * f, sy - 5); g.closePath(); g.fill();
    g.fillStyle = '#e8c860'; g.fillRect(sx - 6.8, sy - 5.6, 12.2, 0.7); g.beginPath(); g.arc(sx - 1, sy - 8, 1.2, 0, 7); g.fill();
    g.save(); g.translate(sx - 0.6 * f, sy - 7.2); g.scale(LF_FIG, LF_FIG); lfSoldier(g, 0, 0, Object.assign({}, o, { kind: 'sword', knight: true, moving: false })); g.restore();
    return;
  }
  g.save(); g.translate(sx, sy); g.scale(LF_FIG, LF_FIG); lfSoldier(g, 0, 0, o); g.restore();
}
function lfSoldier(g, sx, sy, o) {
  const archer = o.kind === 'archer', sword = o.kind === 'sword', guard = o.kind === 'guard';
  const tunic = archer ? '#8a7a58' : guard ? '#2f4e86' : sword ? '#6a6e72' : '#7c7e80';
  const P = lfFigure(g, sx, sy, { tunic, skin: o.skin, hair: o.hair, t: o.t, face: o.face, moving: o.moving,
    anim: 'idle', noHair: true, armBusy: true, hose: archer ? '#4e4434' : guard ? '#3a3226' : '#55575a', hoseD: archer ? '#302a20' : guard ? '#241e16' : '#35373a' });
  const { f, hx, hy, sh, hip } = P;
  if (guard) {
    // blue coat with a gold badge, felt hat with a brim, a lantern at the belt and a halberd
    g.fillStyle = '#e8c860'; g.beginPath(); g.arc(sx - 0.2 * f, sh + 1.8, 0.75, 0, 7); g.fill();
    g.fillStyle = '#4a3622'; g.fillRect(sx - 1.9, hip - 0.5, 3.8, 0.6);
    g.fillStyle = '#3a2a1c'; g.beginPath(); g.ellipse(hx, hy - P.hr + 0.5, P.hr + 1.3, 0.8, 0, 0, 7); g.fill();
    g.fillStyle = '#4a3828'; g.beginPath(); g.arc(hx, hy - P.hr + 0.4, P.hr * 0.8, Math.PI, 0); g.fill();
    g.fillStyle = '#b8302a'; g.fillRect(hx - 0.3 * f, hy - P.hr - 0.6, 0.8, 0.8);
    const t = o.t || 0, ax = hx + 1.6 * f, ay = sh + 0.8, x = hx + 2.1 * f, sway = o.moving ? Math.sin(t * 9) * 0.4 : 0;
    g.strokeStyle = lfCloth(tunic).base; g.lineWidth = 1.1; g.beginPath(); g.moveTo(ax, ay); g.lineTo(x, ay + 1.6); g.stroke();
    g.strokeStyle = '#5e4630'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, sy - 0.5); g.lineTo(x + sway, hy - 7); g.stroke();
    g.fillStyle = '#b0b3b6'; g.beginPath(); g.moveTo(x + sway, hy - 10); g.lineTo(x + sway + 0.7, hy - 7); g.lineTo(x + sway - 0.7, hy - 7); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + sway, hy - 7.6); g.lineTo(x + sway - 2.2 * f, hy - 8.4); g.lineTo(x + sway - 2.2 * f, hy - 5.6); g.lineTo(x + sway, hy - 6.2); g.closePath(); g.fill();
    const lx = sx - 1.8 * f, ly = hip + 0.3; g.fillStyle = '#2a2420'; g.fillRect(lx - 0.8, ly, 1.6, 2); g.fillStyle = '#ffd070'; g.fillRect(lx - 0.5, ly + 0.3, 1, 1.3);
    return;
  }
  if (sword) {
    // mail coat, red surcoat with a white cross, great helm, sword and round shield
    g.fillStyle = o.knight ? '#2a4a8a' : '#9a2a24'; g.fillRect(sx - 1.7, sh + 0.3, 3.4, hip - sh + 2.2);
    g.fillStyle = o.knight ? '#1a3060' : '#6e1e1a'; g.fillRect(sx + 0.3, sh + 0.3, 1.4, hip - sh + 2.2);
    g.fillStyle = o.knight ? '#e8c860' : '#e8e0d0'; g.fillRect(sx - 0.35, sh + 0.6, 0.7, hip - sh + 1.4); g.fillRect(sx - 1.4, sh + 1.8, 2.8, 0.7);
    g.fillStyle = '#4a3a2a'; g.fillRect(sx - 1.8, hip - 0.3, 3.6, 0.5);
    g.fillStyle = '#9aa0a6'; g.fillRect(hx - P.hr - 0.15, hy - P.hr - 0.4, (P.hr + 0.15) * 2, P.hr * 2 + 0.6);
    g.fillStyle = '#6a7076'; g.fillRect(hx + 0.2, hy - P.hr - 0.4, P.hr - 0.05, P.hr * 2 + 0.6);
    g.fillStyle = '#1e1a18'; g.fillRect(hx - P.hr + 0.1, hy - 0.5, P.hr * 2 - 0.2, 0.45); g.fillRect(hx - 0.15 + 0.6 * f, hy - 0.5, 0.3, 1.5);
    const t = o.t || 0, ax = hx + 1.6 * f, ay = sh + 0.8, sw = o.moving ? Math.sin(t * 9) * 0.3 : 0;
    g.strokeStyle = lfCloth(tunic).base; g.lineWidth = 1.1; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + 0.6 * f, ay + 2.2); g.stroke();
    g.strokeStyle = '#d8dce0'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(ax + 0.6 * f, ay + 2.2); g.lineTo(ax + (2.6 + sw) * f, ay - 4.6); g.stroke();
    g.strokeStyle = '#b08a3a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(ax - 0.3 * f, ay + 1.6); g.lineTo(ax + 1.5 * f, ay + 2.4); g.stroke();
    const kx = hx - 2.1 * f, ky = sh + 2.6;
    g.fillStyle = '#7a5634'; g.beginPath(); g.arc(kx, ky, 2.5, 0, 7); g.fill();
    g.fillStyle = '#d8b04a'; g.beginPath(); g.arc(kx, ky, 2.5, 0, 7); g.lineWidth = 0.5; g.strokeStyle = '#b08a3a'; g.stroke();
    g.fillStyle = '#c8ccd0'; g.beginPath(); g.arc(kx, ky, 0.8, 0, 7); g.fill();
    return;
  }
  if (!archer) {
    // red-and-white tabard over mail
    g.fillStyle = '#d8d0bc'; g.fillRect(sx - 1.6, sh + 0.3, 3.2, hip - sh + 1.8);
    g.fillStyle = '#9a9282'; g.fillRect(sx + 0.3, sh + 0.3, 1.3, hip - sh + 1.8);
    g.fillStyle = '#8c2e26'; g.fillRect(sx - 0.45, sh + 0.4, 0.9, hip - sh + 1.6); g.fillRect(sx - 1.6, sh + 1.8, 3.2, 0.9);
  } else {
    g.fillStyle = '#7a3a2a'; g.fillRect(sx - 1.9, hip - 0.6, 3.8, 0.7); // red sash
  }
  // helmet: steel kettle / nasal helm, archers a leather cap
  g.fillStyle = archer ? '#5e4a32' : '#8c9096';
  g.beginPath(); g.arc(hx, hy - 0.25, P.hr + 0.2, Math.PI, 0); g.closePath(); g.fill();
  g.fillStyle = archer ? '#3e3020' : '#5a5e64'; g.fillRect(hx, hy - P.hr - 0.05, P.hr + 0.2, P.hr - 0.1);
  if (!archer) { g.fillStyle = '#b8bcc0'; g.fillRect(hx - 1.1, hy - 1.5, 0.6, 0.6); g.fillStyle = '#6a6e74'; g.fillRect(hx - 1.9, hy - 0.45, 3.8, 0.5); }
  const t = o.t || 0, ax = hx + 1.6 * f, ay = sh + 0.8;
  if (archer) {
    const bx = hx + 2.4 * f;
    g.strokeStyle = '#5e4630'; g.lineWidth = 0.9;
    g.beginPath(); g.arc(bx - 2.6 * f, sh + 1.6, 4.4, f > 0 ? -0.95 : Math.PI - 0.95, f > 0 ? 0.95 : Math.PI + 0.95); g.stroke();
    g.strokeStyle = 'rgba(220,210,190,0.6)'; g.lineWidth = 0.35;
    g.beginPath(); g.moveTo(bx - 2.6 * f + Math.cos(0.95) * 4.4 * f, sh + 1.6 - Math.sin(0.95) * 4.4); g.lineTo(bx - 2.6 * f + Math.cos(0.95) * 4.4 * f, sh + 1.6 + Math.sin(0.95) * 4.4); g.stroke();
    g.strokeStyle = lfCloth('#8a7a58').base; g.lineWidth = 1.1; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx - 0.4 * f, sh + 1.8); g.stroke();
    g.fillStyle = '#4a3622'; g.fillRect(hx - 2.4 * f - 0.7, sh - 0.6, 1.4, 4.6); // quiver
    g.fillStyle = '#d8d0bc'; g.fillRect(hx - 2.4 * f - 0.6, sh - 1.3, 1.2, 0.8);
  } else {
    // spear held upright, kite shield on the off arm
    const x = hx + 2.1 * f, sway = o.moving ? Math.sin(t * 11) * 0.4 : 0;
    g.strokeStyle = lfCloth('#7c7e80').base; g.lineWidth = 1.1; g.beginPath(); g.moveTo(ax, ay); g.lineTo(x, ay + 1.6); g.stroke();
    g.strokeStyle = '#5e4630'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, sy - 0.5); g.lineTo(x + sway, hy - 6); g.stroke();
    g.fillStyle = '#b0b3b6'; g.beginPath(); g.moveTo(x + sway, hy - 9); g.lineTo(x + sway - 0.8, hy - 6); g.lineTo(x + sway + 0.8, hy - 6); g.closePath(); g.fill();
    const kx = hx - 2 * f;
    g.fillStyle = '#c9c1aa'; g.beginPath(); g.moveTo(kx - 1.8, sh + 0.5); g.lineTo(kx + 1.8, sh + 0.5); g.lineTo(kx + 1.8, sh + 3.4); g.lineTo(kx, sh + 6.4); g.lineTo(kx - 1.8, sh + 3.4); g.closePath(); g.fill();
    g.fillStyle = '#8c2e26'; g.fillRect(kx - 0.4, sh + 0.7, 0.8, 5); g.fillRect(kx - 1.6, sh + 1.9, 3.2, 0.8);
    g.fillStyle = 'rgba(30,22,14,0.35)'; g.beginPath(); g.moveTo(kx + 0.4, sh + 0.5); g.lineTo(kx + 1.8, sh + 0.5); g.lineTo(kx + 1.8, sh + 3.4); g.lineTo(kx, sh + 6.4); g.closePath(); g.fill();
  }
}
function drawKing(g, sx, sy, o) {
  g.save(); g.translate(sx, sy); g.scale(LF_FIG * 1.1, LF_FIG * 1.1); g.translate(-sx, -sy);
  const t = o.t || 0, f = o.face || 1, moving = o.moving;
  const bob = moving ? Math.abs(Math.sin(t * 7)) * 0.6 : 0, sh = sy - 7 - bob - 4.8;
  // cape behind the body
  const sway = Math.sin(t * 3) * 0.6 + (moving ? -f * 0.8 : 0);
  g.fillStyle = '#5c1e24';
  g.beginPath(); g.moveTo(sx - 2.2, sh + 0.2); g.lineTo(sx + 2.2, sh + 0.2); g.lineTo(sx + 3.2 + sway, sy - 0.4); g.lineTo(sx - 3.4 + sway, sy - 0.2); g.closePath(); g.fill();
  g.fillStyle = '#3e1418'; g.beginPath(); g.moveTo(sx + 0.6, sh + 0.2); g.lineTo(sx + 2.2, sh + 0.2); g.lineTo(sx + 3.2 + sway, sy - 0.4); g.lineTo(sx + 0.8 + sway, sy - 0.3); g.closePath(); g.fill();
  const P = lfFigure(g, sx, sy, { tunic: '#6a3550', skin: o.skin || '#c89878', hair: '#7a6e62', t: t * 0.65, face: f, moving, anim: 'idle', robe: true, noBeard: true });
  const { hx, hy } = P;
  // ermine collar and hem, gold belt
  g.fillStyle = '#e6dfd0'; g.fillRect(hx - 1.8, sh - 0.3, 3.6, 1.1); g.fillRect(sx - 2.3, sy - 1.5, 4.6, 0.8);
  g.fillStyle = '#9a9488'; g.fillRect(hx + 0.5, sh - 0.3, 1.3, 1.1); g.fillRect(sx + 0.6, sy - 1.6, 2, 0.9);
  g.fillStyle = '#1e1a18'; g.fillRect(hx - 1.3, sh + 0.1, 0.5, 0.5); g.fillRect(hx + 0.5, sh + 0.2, 0.5, 0.5); g.fillRect(sx - 1.6, sy - 1.4, 0.5, 0.5); g.fillRect(sx + 0.9, sy - 1.4, 0.5, 0.5);
  g.fillStyle = '#b8902e'; g.fillRect(sx - 2, P.hip - 0.5, 4, 0.7);
  // grey beard
  g.fillStyle = '#8e8478'; g.beginPath(); g.moveTo(hx - 0.7 + 0.4 * f, hy + 0.3); g.lineTo(hx + 0.9 + 0.3 * f, hy + 0.3); g.lineTo(hx + 0.3 * f, hy + 1.8); g.closePath(); g.fill();
  // crown
  const cx = hx, cy = hy - P.hr - 0.05;
  g.fillStyle = '#c9a03a';
  g.beginPath(); g.moveTo(cx - 1.3, cy + 0.8); g.lineTo(cx - 1.3, cy - 0.8); g.lineTo(cx - 0.65, cy - 0.1); g.lineTo(cx, cy - 1.1); g.lineTo(cx + 0.65, cy - 0.1); g.lineTo(cx + 1.3, cy - 0.8); g.lineTo(cx + 1.3, cy + 0.8); g.closePath(); g.fill();
  g.fillStyle = '#8a6a1e'; g.fillRect(cx + 0.3, cy - 0.2, 1.4, 1.1);
  g.fillStyle = '#f0d27a'; g.fillRect(cx - 1.5, cy - 0.6, 0.6, 0.6);
  g.fillStyle = '#a02a30'; g.fillRect(cx - 0.35, cy + 0.1, 0.7, 0.6);
  // sceptre
  g.strokeStyle = '#b8902e'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(P.ax, P.ay + 3.5); g.lineTo(P.ax + 0.9 * f, P.ay - 3.6); g.stroke();
  g.fillStyle = '#e8c86a'; g.beginPath(); g.arc(P.ax + 0.95 * f, P.ay - 4.2, 0.9, 0, 7); g.fill();
  g.strokeStyle = lfCloth('#6a3550').base; g.lineWidth = 1.1; g.beginPath(); g.moveTo(P.ax, P.ay - 0.6); g.lineTo(P.ax + 0.3 * f, P.ay + 2.6); g.stroke();
  g.restore();
}

// ---------- livestock ----------
function drawPig(g, sx, sy, f, t, moving) {
  g.fillStyle = 'rgba(20,14,6,0.3)'; g.beginPath(); g.ellipse(sx + 1, sy, 5, 1.7, 0, 0, 7); g.fill();
  const lg = moving ? Math.sin(t * 10) * 0.8 : 0, root = moving ? 0 : (Math.sin(t * 0.9) > 0.3 ? 1 : 0);
  g.lineCap = 'butt'; g.lineWidth = 1.1;
  g.strokeStyle = '#a8706a'; for (const dx of [-2.4, 2.2]) { g.beginPath(); g.moveTo(sx + dx * f + 0.5, sy - 2.6); g.lineTo(sx + dx * f + 0.5 - lg * f, sy - 0.3); g.stroke(); }
  g.strokeStyle = '#c8867a'; for (const dx of [-3, 1.6]) { g.beginPath(); g.moveTo(sx + dx * f, sy - 2.6); g.lineTo(sx + dx * f + lg * f, sy); g.stroke(); }
  g.lineCap = 'round';
  g.fillStyle = '#d8968a'; g.beginPath(); g.ellipse(sx, sy - 3.8, 4.6, 2.5, 0, 0, 7); g.fill();
  g.fillStyle = '#eab0a2'; g.beginPath(); g.ellipse(sx - 0.6 * f, sy - 4.8, 3.6, 1.2, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(90,60,40,0.35)'; g.beginPath(); g.ellipse(sx - 1.5 * f, sy - 3, 2, 1, 0, 0, 7); g.fill(); // a bit of mud
  const hx = sx + 4.4 * f, hy = sy - 3.9 + root * 1.4;
  g.fillStyle = '#d8968a'; g.beginPath(); g.ellipse(hx, hy, 1.9, 1.7, 0, 0, 7); g.fill();
  g.fillStyle = '#c87a70'; g.beginPath(); g.ellipse(hx + 1.6 * f, hy + 0.5, 0.9, 0.8, 0, 0, 7); g.fill();
  g.fillStyle = '#c87a70'; g.beginPath(); g.moveTo(hx - 0.6 * f, hy - 1.4); g.lineTo(hx + 0.4 * f, hy - 2.8); g.lineTo(hx + 0.8 * f, hy - 1.2); g.fill();
  g.strokeStyle = '#c87a70'; g.lineWidth = 0.5; g.beginPath(); g.arc(sx - 4.8 * f, sy - 4.6, 0.8, 0, 5); g.stroke();
}
function drawSheep(g, sx, sy, f, t, moving) {
  g.fillStyle = 'rgba(20,14,6,0.3)'; g.beginPath(); g.ellipse(sx + 1, sy, 5, 1.7, 0, 0, 7); g.fill();
  const lg = moving ? Math.sin(t * 9) * 0.9 : 0, graze = moving ? 0 : (Math.sin(t * 0.6 + 1) > 0 ? 1 : 0);
  g.lineCap = 'butt'; g.lineWidth = 0.9; g.strokeStyle = '#2a2420';
  for (const dx of [-2.4, 2.0]) { g.beginPath(); g.moveTo(sx + dx * f + 0.5, sy - 3); g.lineTo(sx + dx * f + 0.5 - lg * f, sy - 0.3); g.stroke(); }
  for (const dx of [-2.9, 1.4]) { g.beginPath(); g.moveTo(sx + dx * f, sy - 3); g.lineTo(sx + dx * f + lg * f, sy); g.stroke(); }
  g.lineCap = 'round';
  // fleece: a cloud of puffs, lit from the upper left
  const puffs = [[-2.6, -4.6, 2.1], [-0.6, -5.4, 2.3], [1.5, -5.0, 2.1], [-1.6, -3.6, 2.0], [0.8, -3.6, 2.1], [2.6, -4.2, 1.6]];
  g.fillStyle = '#cfc6b4'; for (const [dx, dy, r] of puffs) { g.beginPath(); g.arc(sx + dx * f, sy + dy + 0.5, r, 0, 7); g.fill(); }
  g.fillStyle = '#f0ebe0'; for (const [dx, dy, r] of puffs) { g.beginPath(); g.arc(sx + dx * f - 0.4, sy + dy - 0.2, r * 0.8, 0, 7); g.fill(); }
  const hx = sx + 4.2 * f, hy = sy - 5 + graze * 2.6;
  g.fillStyle = '#2a2420'; g.beginPath(); g.ellipse(hx, hy, 1.5, 1.9, 0.4 * f, 0, 7); g.fill();
  g.beginPath(); g.ellipse(hx - 1.2 * f, hy - 0.8, 1.2, 0.5, 0, 0, 7); g.fill();
}
function drawHorse(g, sx, sy, f, t, moving, coat) {
  coat = coat || '#6a4428';
  const mane = shade(coat, 0.45);
  g.fillStyle = 'rgba(20,14,6,0.3)'; g.beginPath(); g.ellipse(sx + 1, sy, 8, 2.4, 0, 0, 7); g.fill();
  const lg = moving ? Math.sin(t * 11) * 1.8 : 0;
  g.lineCap = 'butt'; g.lineWidth = 1.3;
  g.strokeStyle = shade(coat, 0.62); for (const dx of [-4.4, 4.0]) { g.beginPath(); g.moveTo(sx + dx * f + 0.6, sy - 7); g.lineTo(sx + dx * f + 0.6 - lg * f, sy - 0.4); g.stroke(); }
  g.strokeStyle = shade(coat, 0.85); for (const dx of [-5.0, 3.2]) { g.beginPath(); g.moveTo(sx + dx * f, sy - 7); g.lineTo(sx + dx * f + lg * f, sy); g.stroke(); }
  g.fillStyle = '#2a2018'; for (const dx of [-5.0, 3.2]) g.fillRect(sx + dx * f + lg * f - 0.8, sy - 0.8, 1.6, 0.9);
  g.lineCap = 'round';
  g.fillStyle = coat; g.beginPath(); g.ellipse(sx - 0.3 * f, sy - 8.6, 7, 3.2, 0, 0, 7); g.fill();
  g.fillStyle = shade(coat, 1.22); g.beginPath(); g.ellipse(sx - 0.9 * f, sy - 9.9, 5.6, 1.4, 0, 0, 7); g.fill();
  g.fillStyle = shade(coat, 0.7); g.beginPath(); g.ellipse(sx + 0.3, sy - 6.9, 5.6, 1.3, 0, 0, Math.PI); g.fill();
  g.strokeStyle = mane; g.lineWidth = 1.5; g.beginPath(); g.moveTo(sx - 6.8 * f, sy - 9.6); g.quadraticCurveTo(sx - 9 * f, sy - 7, sx - 8.2 * f + Math.sin(t * 2.5) * 0.6, sy - 3.4); g.stroke();
  g.fillStyle = coat; g.beginPath(); g.moveTo(sx + 4.2 * f, sy - 10.8); g.lineTo(sx + 7.6 * f, sy - 15.8); g.lineTo(sx + 9.4 * f, sy - 14.4); g.lineTo(sx + 6.6 * f, sy - 7.4); g.closePath(); g.fill();
  g.fillStyle = shade(coat, 1.05); g.beginPath(); g.ellipse(sx + 9.4 * f, sy - 14.4, 2.7, 1.5, 0.55 * f, 0, 7); g.fill();
  g.fillStyle = shade(coat, 0.55); g.beginPath(); g.arc(sx + 11.2 * f, sy - 13.2, 1, 0, 7); g.fill();
  g.strokeStyle = mane; g.lineWidth = 1.2; g.beginPath(); g.moveTo(sx + 4.4 * f, sy - 11); g.lineTo(sx + 7.8 * f, sy - 16.2); g.stroke();
  g.fillStyle = mane; g.beginPath(); g.moveTo(sx + 8 * f, sy - 15.8); g.lineTo(sx + 8.2 * f, sy - 17.6); g.lineTo(sx + 8.9 * f, sy - 15.6); g.fill();
}
function drawCow(g, sx, sy, f, t, moving) {
  g.fillStyle = 'rgba(20,14,6,0.3)'; g.beginPath(); g.ellipse(sx + 1, sy, 7, 2.2, 0, 0, 7); g.fill();
  const lg = moving ? Math.sin(t * 8) * 1.2 : 0, graze = moving ? 0 : (Math.sin(t * 0.7) > 0.2 ? 1 : 0);
  // legs (far pair darker)
  g.lineCap = 'butt'; g.lineWidth = 1.1;
  g.strokeStyle = '#3a2a1c';
  for (const dx of [-3.6, 3.2]) { g.beginPath(); g.moveTo(sx + dx * f + 0.6, sy - 4.5); g.lineTo(sx + dx * f + 0.6 - lg * f, sy - 0.4); g.stroke(); }
  g.strokeStyle = '#5a4128';
  for (const dx of [-4.2, 2.6]) { g.beginPath(); g.moveTo(sx + dx * f, sy - 4.5); g.lineTo(sx + dx * f + lg * f, sy); g.stroke(); }
  g.lineCap = 'round';
  // body: lit back, dark belly
  g.fillStyle = '#7a5636'; g.beginPath(); g.ellipse(sx - 0.3 * f, sy - 6.2, 6.2, 2.9, 0, 0, 7); g.fill();
  g.fillStyle = '#9a7450'; g.beginPath(); g.ellipse(sx - 0.8 * f - 0.6, sy - 7.3, 5.2, 1.6, 0, 0, 7); g.fill();
  g.fillStyle = '#4e3622'; g.beginPath(); g.ellipse(sx + 0.3, sy - 4.6, 5, 1.2, 0, 0, Math.PI); g.fill();
  g.fillStyle = 'rgba(40,26,14,0.35)'; g.beginPath(); g.ellipse(sx + 2.2, sy - 6, 3.4, 2.4, 0, 0, 7); g.fill();
  // tail
  g.strokeStyle = '#4e3622'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(sx - 6.2 * f, sy - 7); g.quadraticCurveTo(sx - 7.2 * f, sy - 5, sx - 6.8 * f + Math.sin(t * 2) * 0.5, sy - 3); g.stroke();
  // neck and head
  const hx = sx + 6.6 * f, hy = sy - 7.4 + graze * 3.2;
  g.fillStyle = '#6e4c30'; g.beginPath(); g.moveTo(sx + 4.2 * f, sy - 8.4); g.lineTo(hx, hy - 1); g.lineTo(hx, hy + 1.6); g.lineTo(sx + 4.4 * f, sy - 4.8); g.closePath(); g.fill();
  g.fillStyle = '#82603e'; g.beginPath(); g.ellipse(hx + 0.6 * f, hy + 0.4, 1.9, 1.5, 0.3 * f, 0, 7); g.fill();
  g.fillStyle = '#3e2a1a'; g.beginPath(); g.ellipse(hx + 2 * f, hy + 1, 0.9, 0.8, 0, 0, 7); g.fill();
  g.strokeStyle = '#d8cdb4'; g.lineWidth = 0.55; g.beginPath(); g.moveTo(hx - 0.2 * f, hy - 1); g.quadraticCurveTo(hx - 0.8 * f, hy - 2.4, hx + 0.2 * f, hy - 2.6); g.stroke();
}

// ---------- temperate 'vale' vegetation: spruce / Scots pine, oak, beech, birch, elm, hawthorn, apple ----------
const LF_VALE = ['#1a2a0e', '#243812', '#2e4818', '#3f5f22', '#4b6e28', '#5a7e2e', '#6a8c34', '#7a9a3a', '#90ac50'];
const LF_BIRCH = ['#24340f', '#2f4414', '#3c561a', '#4a6820', '#587a28', '#668a30', '#789a3a', '#8aaa48', '#a0ba5c'];
const LF_SPRUCE = ['#111c0d', '#172612', '#1f3016', '#273c1c', '#2f4a24', '#385628', '#41602d', '#4d6e30', '#5e7e3c'];
function makeConiferVale(seed, scale) {
  const R = mulberry32(seed * 17 + 9); AR = R;
  const c = makeCanvas(64, 110), g = c.getContext('2d'), bx = 32, by = 102;
  if (seed % 2 === 0) {
    // spruce / fir: tall layered cone of drooping tiers
    const H = (40 + R() * 40) * scale, W = H * (0.17 + R() * 0.06);
    lfContact(g, bx + 2, by, W * 1.2, W * 0.45, 0.45);
    lfLimb(g, bx, by, bx, by - 8, 1.8, 1.4, '#3a2a1c', '#5e4630');
    const tiers = Math.round(H / 4.5), cl = [];
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, ty = by - 5 - t * H, w = W * (1 - t) * (0.85 + R() * 0.3) + 1.5;
      const n = Math.max(2, Math.round(w / 1.6));
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1 || 1)) * 2 - 1, x = bx + u * w + (R() - 0.5) * 2;
        const y = ty + Math.abs(u) * 3 * scale + (R() - 0.5); // tier tips droop
        cl.push({ x, y, r: (2.4 + R() * 1.4) * scale, ry: (1.1 + R() * 0.7) * scale, g: -u * 0.16 - 0.1 + (1 - t) * -0.04, k });
      }
    }
    // bottom tiers first so each upper tier's drooping hem lies over the one below
    cl.sort((a, b) => a.k - b.k || a.y - b.y);
    lfClumps(g, cl, LF_SPRUCE, R, 1.35);
    // leader tip
    g.fillStyle = LF_SPRUCE[4]; g.beginPath(); g.moveTo(bx - 1, by - 5 - H + 2); g.lineTo(bx, by - 9 - H); g.lineTo(bx + 1, by - 5 - H + 2); g.closePath(); g.fill();
    return { c, ax: bx, ay: by };
  }
  // Scots pine: tall clean trunk, orange-red upper bark, flat irregular crown clumps
  const H = (48 + R() * 30) * scale, lean = (R() - 0.5) * 6, tx = bx + lean, ty = by - H * 0.68;
  lfContact(g, bx + 2, by, 12 * scale, 4 * scale, 0.42);
  const mid = [bx + lean * 0.45, by - H * 0.34];
  lfLimb(g, bx, by, mid[0], mid[1], 2.1 * scale, 1.7 * scale, '#3e3026', '#6a5a4a');
  lfLimb(g, mid[0], mid[1], tx, ty, 1.7 * scale, 1.1, '#8a4a22', '#c8803e');
  const groups = [[tx, ty - 4]];
  for (let k = 0; k < 4; k++) {
    const side = k % 2 ? 1 : -1, y0 = ty + 6 - k * 3, x0 = bx + lean * ((by - y0) / (by - ty));
    const ex = x0 + side * (6 + R() * 8) * scale, ey = y0 - (3 + R() * 5) * scale;
    lfLimb(g, x0, y0, ex, ey, 0.9, 0.4, '#8a4a22', '#b8703a');
    groups.push([ex, ey]);
  }
  const cl = [];
  for (const [gx, gy] of groups) for (let i = 0; i < 4; i++) {
    const x = gx + (R() - 0.5) * 10 * scale, y = gy + (R() - 0.5) * 4 * scale;
    cl.push({ x, y, r: (4.5 + R() * 3) * scale, ry: (3 + R() * 1.8) * scale, g: -(x - tx) / 20 * 0.15 - (y - ty) / 20 * 0.3 - 0.05 });
  }
  cl.sort((a, b) => a.y - b.y);
  lfClumps(g, cl, LF_SPRUCE, R, 1.3);
  return { c, ax: bx, ay: by };
}
const LF_VALE_KINDS = [
  { name: 'oak', RX: 21, RYf: 0.72, th: 11, tw: 3.4, bark: ['#3a3024', '#6e6050'], ramp: LF_VALE, groups: 7, cr: 5.2 },
  { name: 'beech', RX: 17, RYf: 0.95, th: 13, tw: 2.8, bark: ['#5a5a52', '#9a988c'], ramp: LF_VALE, groups: 6, cr: 5 },
  { name: 'birch', RX: 10, RYf: 1.55, th: 19, tw: 1.6, bark: ['#9a968c', '#e2ddd0'], ramp: LF_BIRCH, groups: 6, cr: 3.4, birch: true },
  { name: 'elm', RX: 14, RYf: 1.35, th: 16, tw: 2.6, bark: ['#3a2e22', '#665440'], ramp: LF_VALE, groups: 7, cr: 4.6 },
  { name: 'hawthorn', RX: 11, RYf: 0.72, th: 6, tw: 2, bark: ['#3a2e22', '#5e4a36'], ramp: LF_VALE, groups: 5, cr: 3.6 },
  { name: 'apple', RX: 13, RYf: 0.82, th: 8, tw: 2.4, bark: ['#3e3024', '#6a5440'], ramp: LF_VALE, groups: 5, cr: 4.4, fruit: true },
];
function makeBroadVale(seed, scale) {
  const R = mulberry32(seed * 19 + 1); AR = R;
  const P = LF_VALE_KINDS[seed % 6];
  const c = makeCanvas(110, 118), g = c.getContext('2d'), bx = 55, by = 110;
  const RX = P.RX * 1.45 * scale * (0.88 + R() * 0.24), RY = RX * P.RYf * 0.66;
  const th = P.th * scale, fx = bx + (R() - 0.5) * 3, fy = by - th;
  const cx = fx + (R() - 0.5) * 4, cy = fy - RY * 0.85;
  lfContact(g, bx + 3, by, Math.max(9, RX * 0.9), Math.max(3.5, RX * 0.3), 0.42);
  // trunk (slightly kinked) and limbs to each foliage group
  const kx = bx + (R() - 0.5) * 2, ky = by - th * 0.5;
  lfLimb(g, bx, by, kx, ky, P.tw * scale, P.tw * 0.85 * scale, P.bark[0], P.bark[1]);
  lfLimb(g, kx, ky, fx, fy, P.tw * 0.85 * scale, P.tw * 0.7 * scale, P.bark[0], P.bark[1]);
  g.fillStyle = P.bark[0]; g.beginPath(); g.ellipse(bx, by - 0.5, P.tw * 1.3 * scale, 1.4, 0, 0, 7); g.fill();
  const groups = [];
  for (let k = 0; k < P.groups + 2; k++) {
    const a = R() * 6.283, d = Math.pow(R(), 0.6) * 0.78;
    const gx = cx + Math.cos(a) * RX * d, gy = cy + Math.sin(a) * RY * d;
    groups.push([gx, gy]);
    const w = P.tw * 0.55 * scale;
    lfLimb(g, fx, fy, (fx + gx) / 2 + (R() - 0.5) * 4, (fy + gy) / 2, w, w * 0.6, P.bark[0], P.bark[1]);
    lfLimb(g, (fx + gx) / 2, (fy + gy) / 2, gx, gy, w * 0.6, 0.35, P.bark[0], P.bark[1]);
  }
  groups.push([cx, cy - RY * 0.35]);
  if (P.birch) { // dark lenticel marks on white bark
    for (let i = 0; i < 9; i++) { const t = R(), y = by - t * th, x = bx + (kx - bx) * Math.min(1, t * 2); g.fillStyle = 'rgba(30,26,22,0.8)'; g.fillRect(x - 1 + R() * 0.8, y, 1.2 + R() * 0.8, 0.7); }
  }
  const cl = [];
  for (const [gx, gy] of groups) {
    const n = 2 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const x = gx + (R() - 0.5) * 9 * scale, y = gy + (R() - 0.5) * 6 * scale;
      const dc = Math.hypot((x - cx) / RX, (y - cy) / RY);
      cl.push({ x, y, r: P.cr * 1.35 * scale * (0.7 + R() * 0.5), ry: P.cr * 1.1 * scale * (0.7 + R() * 0.45),
        g: -0.15 * (1 - Math.min(1, dc)) - (x - cx) / RX * 0.13 - (y - cy) / RY * 0.12 - 0.04 });
    }
  }
  cl.sort((a, b) => a.y - b.y);
  lfClumps(g, cl, P.ramp, R, 1.2);
  if (P.fruit) for (let i = 0; i < 14; i++) {
    const a = R() * 6.283, d = Math.sqrt(R()) * 0.85, x = cx + Math.cos(a) * RX * d, y = cy + Math.sin(a) * RY * d;
    g.fillStyle = R() < 0.5 ? '#9a3a24' : '#b8562e'; g.fillRect(x, y, 1.1, 1.1);
  }
  // a few green grass tufts at the foot
  for (let i = 0; i < 10; i++) {
    const x = bx + (R() - 0.5) * 14, y = by + (R() - 0.3) * 3;
    g.strokeStyle = R() < 0.5 ? '#4e6a2a' : '#6a8636'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 2, y - 2 - R() * 2.5); g.stroke();
  }
  return { c, ax: bx, ay: by };
}
