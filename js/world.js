'use strict';
// Terrain, trees, occupancy and pathfinding
const T = { GRASS: 0, MEADOW: 1, DIRT: 2, SAND: 3, WATER: 4, ROCK: 5, IRON: 6, PATH: 7 };
const T_NAMES = ['Grass', 'Fertile meadow', 'Dirt', 'Sand', 'Water', 'Rock', 'Iron deposit', 'Road'];
const MAP = 400; // cells (half the size of an art tile), so the land is 200 art tiles across
const CLEAR_R = 78; // open, treeless building land around the keep (cells)
const CHUNK = 28;

const W = {
  n: MAP, seed: 1, climate: 'vale',
  terr: new Uint8Array(MAP * MAP),
  occ: new Int32Array(MAP * MAP),       // building id occupying tile
  tree: new Int32Array(MAP * MAP),      // tree index+1 at tile, 0 = none
  trees: [],                            // {i, x, y, v, kind, wood, resv, stump}
  rockDecor: new Uint8Array(MAP * MAP), // boulder sprite variant+1
  waterDepth: new Float32Array(MAP * MAP),
  chunks: [], chunkDirty: [],
};
function idx(x, y) { return y * MAP + x; }
function inMap(x, y) { return x >= 0 && y >= 0 && x < MAP && y < MAP; }
function terrAt(x, y) { return inMap(x, y) ? W.terr[idx(x, y)] : T.WATER; }

function genWorld(seed, climate, sites) {
  setClimate(climate || W.climate || 'vale');
  W.seed = seed; RNG = mulberry32(seed);
  const n = MAP, s = seed % 10000;
  W.terr.fill(T.GRASS); W.occ.fill(0); W.tree.fill(0); W.trees = []; W.rockDecor.fill(0);
  const cx = n / 2, cy = n / 2, S = 2; // S: cells per art tile; noise and features are sized in art tiles
  // castle sites: one in the middle, or (shared realm) one each side of the map
  const SITES = W.sites = (sites && sites.length) ? sites.map(q => [q[0], q[1]]) : [[cx, cy]];
  const dSite = (x, y) => { let m = 1e9; for (const q of SITES) m = Math.min(m, dist(x, y, q[0], q[1])); return m; };
  const nearSite = (x, y) => SITES.reduce((a, q) => dist(x, y, q[0], q[1]) < dist(x, y, a[0], a[1]) ? q : a, SITES[0]);
  // river: meander from top edge to right edge, far from center
  let rx = rr(8, 18) * S, ry = 0, ang = Math.PI / 2 * 0.55;
  const river = [];
  for (let k = 0; k < 1400; k++) {
    river.push([rx, ry]);
    ang += (vnoise(k * 0.04, 3, s) - 0.5) * 0.3;
    const ns = nearSite(rx, ry), dc = dist(rx, ry, ns[0], ns[1]);
    if (dc < CLEAR_R + 30) ang += (Math.atan2(ry - ns[1], rx - ns[0]) - ang) * 0.1;
    rx += Math.cos(ang) * 0.6; ry += Math.sin(ang) * 0.6;
    if (rx < -6 || ry < -6 || rx > n + 6 || ry > n + 6) break;
  }
  for (const [px, py] of river) {
    const w = (1.4 + vnoise(px * 0.05, py * 0.05, s + 5) * 1.3) * S;
    for (let y = Math.floor(py - 8); y <= py + 8; y++) for (let x = Math.floor(px - 8); x <= px + 8; x++) {
      if (!inMap(x, y)) continue;
      if (dist(x + 0.5, y + 0.5, px, py) < w) W.terr[idx(x, y)] = T.WATER;
    }
  }
  // lakes: one in sight of the start (just past the building land), more further out
  const l0 = rr(0, 1), la = (l0 < 0.5 ? -Math.PI / 2 : Math.PI) + ((l0 % 0.5) - 0.25) * 1.4;
  const lakes = SITES.map(q => [q[0] + Math.cos(la) * (CLEAR_R + 16), q[1] + Math.sin(la) * (CLEAR_R + 16), 12]);
  for (let k = 0; k < 5; k++) { const a = rr(0, 6.28), d = rr(CLEAR_R + 50, n * 0.46), lx = cx + Math.cos(a) * d, ly = cy + Math.sin(a) * d; if (dSite(lx, ly) > CLEAR_R + 20) lakes.push([lx, ly, rr(10, 18)]); }
  for (const [lx, ly, lr] of lakes) for (let y = Math.max(0, Math.floor(ly - lr - 12)); y < Math.min(n, ly + lr + 12); y++) for (let x = Math.max(0, Math.floor(lx - lr - 12)); x < Math.min(n, lx + lr + 12); x++) {
    const d = dist(x, y, lx, ly) + (fbm(x * 0.075, y * 0.075, s + 9, 3) - 0.5) * 12;
    if (d < lr) W.terr[idx(x, y)] = T.WATER;
  }
  // distance to water (cells, city-block), by two sweeps
  const near = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) near[i] = W.terr[i] === T.WATER ? 0 : 999;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = idx(x, y); if (x) near[i] = Math.min(near[i], near[i - 1] + 1); if (y) near[i] = Math.min(near[i], near[i - n] + 1); }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) { const i = idx(x, y); if (x < n - 1) near[i] = Math.min(near[i], near[i + 1] + 1); if (y < n - 1) near[i] = Math.min(near[i], near[i + n] + 1); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = idx(x, y); if (W.terr[i] === T.WATER) continue;
    const nr = near[i] / S, wet = clamp(1 - nr / 8, 0, 1), X = x / S, Y = y / S;
    const m = fbm(X * 0.07, Y * 0.07, s + 21, 4), g = fbm(X * 0.09, Y * 0.09, s + 61, 3), dirt = fbm(X * 0.12, Y * 0.12, s + 33, 3);
    if (W.climate !== 'desert') {
      if (m > 0.66 || (nr <= 3 && fbm(X * 0.2, Y * 0.2, s + 44, 2) > 0.45)) W.terr[i] = T.MEADOW;
      else if (dirt > 0.72) W.terr[i] = T.DIRT;
      else W.terr[i] = T.GRASS;
      continue;
    }
    if (m > 0.72) W.terr[i] = T.MEADOW;
    else if (nr <= 3 && fbm(X * 0.2, Y * 0.2, s + 44, 2) > 0.5) W.terr[i] = T.MEADOW;
    else if ((nr <= 2 && g > 0.42) || g + wet * 0.2 > 0.75) W.terr[i] = T.GRASS;
    else if (dirt > 0.5) W.terr[i] = T.DIRT;
    else W.terr[i] = T.SAND;
  }
  // guaranteed fertile meadows inside the building land
  for (const q of SITES) for (let k = 0; k < 4; k++) { const a = k * 1.57 + rr(-0.5, 0.5), d = rr(34, 60); blob(q[0] + Math.cos(a) * d, q[1] + Math.sin(a) * d, rr(7, 9), T.MEADOW, s + k); }
  // rock and iron: a couple near the town, the rest out in the wilds
  const rockSpots = [];
  for (const q of SITES) { rockSpots.push([q, rr(0, 6.28), rr(44, 60)], [q, rr(0, 6.28), rr(56, 72)]); }
  for (let k = 0; k < 8; k++) rockSpots.push([[cx, cy], rr(0, 6.28), rr(CLEAR_R + 10, n * 0.47)]);
  for (const [q, a, d] of rockSpots) { const bx = q[0] + Math.cos(a) * d, by = q[1] + Math.sin(a) * d; if (q[0] === cx && q[1] === cy && dSite(bx, by) < CLEAR_R) continue; blob(bx, by, rr(6, 9), T.ROCK, s + 77, true); }
  for (const q of SITES) for (let k = 0; k < 2; k++) { const a = rr(0, 6.28), d = rr(50, 72); blob(q[0] + Math.cos(a) * d, q[1] + Math.sin(a) * d, rr(5, 7), T.IRON, s + 99 + k, true); }
  for (let k = 0; k < 4; k++) { const a = rr(0, 6.28), d = rr(CLEAR_R + 10, n * 0.47), bx = cx + Math.cos(a) * d, by = cy + Math.sin(a) * d, r = rr(5, 7); if (dSite(bx, by) > CLEAR_R) blob(bx, by, r, T.IRON, s + 199 + k, true); }
  // sand on shores
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = idx(x, y); if (W.terr[i] === T.WATER || W.terr[i] === T.ROCK || W.terr[i] === T.IRON) continue;
    if (near[i] <= 2 && (W.terr[i] !== T.MEADOW || vnoise(x * 0.15, y * 0.15, s + 47) > 0.55)) W.terr[i] = T.SAND;
  }
  // the keep's own ground is clear of rock
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = idx(x, y);
    if (dSite(x, y) < 30 && (W.terr[i] === T.ROCK || W.terr[i] === T.IRON)) W.terr[i] = T.DIRT;
  }
  // trees: wild woods beyond the building land, a few lone trees inside it
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = idx(x, y); let t = W.terr[i];
    if (t !== T.GRASS && t !== T.DIRT && t !== T.MEADOW && t !== T.SAND) continue;
    const d = dSite(x, y); if (d < 26) continue;
    const f = fbm(x / S * 0.09, y / S * 0.09, s + 55, 4);
    if (f > 0.62 && t === T.SAND) { W.terr[i] = t = T.DIRT; }
    let p = (f > 0.56 ? 0.72 : f > 0.5 ? 0.25 : 0.025) / 4;
    if (d < CLEAR_R) p = d > CLEAR_R - 10 ? p * 0.35 : 0.005;
    if (t === T.MEADOW) p *= 0.25;
    if (t === T.SAND) p *= 0.6;
    if (rand() < p) addTree(x, y, f > 0.6 ? 'conifer' : (rand() < 0.5 ? 'conifer' : 'oak'));
  }
  // woods within reach of the town's edge
  for (const q of SITES) for (let fk = 0; fk < 3; fk++) { const a = rr(0, 6.28), d = CLEAR_R + 4 + fk * 8, px = q[0] + Math.cos(a) * d, py = q[1] + Math.sin(a) * d;
    for (let y = Math.floor(py - 10); y <= py + 10; y++) for (let x = Math.floor(px - 10); x <= px + 10; x++) {
      if (!inMap(x, y) || dist(x, y, px, py) > 10) continue;
      const t = W.terr[idx(x, y)];
      if (t === T.SAND) W.terr[idx(x, y)] = T.DIRT;
      if ((t === T.GRASS || t === T.DIRT || t === T.SAND) && !W.tree[idx(x, y)] && rand() < 0.18) addTree(x, y, rand() < 0.6 ? 'conifer' : 'oak');
    } }
  // groves close to each castle, so the first woodcutters have trees on their doorstep
  for (const q of SITES) for (let fk = 0; fk < 6; fk++) {
    const a = fk * 1.047 + rr(-0.35, 0.35), d = rr(25, 46), px = q[0] + Math.cos(a) * d, py = q[1] + Math.sin(a) * d, R = rr(5, 8);
    if (Math.abs(py - (q[1] + 14)) < R + 2 && px < q[0]) continue; // keep clear of the road in
    for (let y = Math.floor(py - R); y <= py + R; y++) for (let x = Math.floor(px - R); x <= px + R; x++) {
      if (!inMap(x, y)) continue;
      const dd = dist(x, y, px, py); if (dd > R || dSite(x, y) < 22) continue;
      const i = idx(x, y), t = W.terr[i];
      if ((t === T.GRASS || t === T.DIRT || t === T.MEADOW) && !W.tree[i] && rand() < 0.26 * (1 - dd / R * 0.5)) addTree(x, y, rand() < 0.45 ? 'conifer' : 'oak');
    }
  }
  // boulders on rock
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = W.terr[idx(x, y)];
    if ((t === T.ROCK || t === T.IRON) && rand() < 0.16) W.rockDecor[idx(x, y)] = 1 + ri(0, t === T.ROCK ? 5 : 3);
  }
  computeWaterDepth();
  // entry road from the south-west edge to the centre
  // the road: from the west edge to the castle (in a shared realm it runs right across, past both castles)
  const ry0 = Math.floor(SITES[0][1] + 14);
  W.entries = SITES.length > 1 ? [{ x: 1, y: ry0 }, { x: n - 2, y: ry0 }] : [{ x: 1, y: ry0 }];
  W.entry = W.entries[0];
  let px = 0, py = ry0;
  const roadEnd = SITES.length > 1 ? n : SITES[0][0] - 8;
  while (px < roadEnd) {
    for (let k = 0; k < 2; k++) {
      const i = idx(px, py + k);
      if (inMap(px, py + k) && W.terr[i] !== T.WATER) { W.terr[i] = T.PATH; removeTree(px, py + k); W.rockDecor[i] = 0; }
      else if (inMap(px, py + k)) { W.terr[i] = T.PATH; }
    }
    px++;
  }
  initChunks();
}
function blob(px, py, r, type, sd, overwriteOnlyLand) {
  for (let y = Math.floor(py - r - 3); y <= py + r + 3; y++) for (let x = Math.floor(px - r - 3); x <= px + r + 3; x++) {
    if (!inMap(x, y)) continue;
    const d = dist(x, y, px, py) + (vnoise(x * 0.4, y * 0.4, sd) - 0.5) * 3;
    if (d < r && W.terr[idx(x, y)] !== T.WATER) W.terr[idx(x, y)] = type;
  }
}
function computeWaterDepth() {
  const n = MAP;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = idx(x, y);
    if (W.terr[i] !== T.WATER) { W.waterDepth[i] = 0; continue; }
    let d = 4;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const t = terrAt(x + dx, y + dy); if (inMap(x + dx, y + dy) && t !== T.WATER) d = Math.min(d, Math.sqrt(dx * dx + dy * dy)); }
    W.waterDepth[i] = d;
  }
}
function addTree(x, y, kind) {
  const t = { x, y, kind, v: ri(0, 5), wood: 1, resv: 0, stump: 0, grow: 1, ox: rr(-0.18, 0.18), oy: rr(-0.18, 0.18) };
  W.trees.push(t); W.tree[idx(x, y)] = W.trees.length;
  return t;
}
function removeTree(x, y) {
  const i = idx(x, y); const ti = W.tree[i];
  if (!ti) return;
  const t = W.trees[ti - 1]; t.dead = true; W.tree[i] = 0;
  if (SIM.keep && typeof netCut === 'function') netCut(x, y, 0);
}
function compactTrees() {
  const live = W.trees.filter(t => !t.dead);
  W.trees = live; W.tree.fill(0);
  live.forEach((t, k) => { W.tree[idx(t.x, t.y)] = k + 1; });
}

// ---------- terrain rendering (per-pixel, cached in chunks) ----------
// Muted, sun-baked palette. TCOL is the average colour of each terrain type (also used by the minimap etc).
const TCOL = {};
TCOL[T.GRASS] = hexToRgb('#6e7a34');
TCOL[T.MEADOW] = hexToRgb('#5f6b30');
TCOL[T.DIRT] = hexToRgb('#bda172');
TCOL[T.SAND] = hexToRgb('#c9ae7e');
TCOL[T.WATER] = hexToRgb('#3e8c8c');
TCOL[T.ROCK] = hexToRgb('#76583c');
TCOL[T.IRON] = hexToRgb('#8a5a3c');
TCOL[T.PATH] = hexToRgb('#9c8260');
const DEEP = hexToRgb('#2a6466').slice(), SHALLOW = hexToRgb('#3e8c8c').slice();
// extra ground palette
const TP = {
  sandL: hexToRgb('#dcc28e'), sandD: hexToRgb('#c9ab76'), sandLit: hexToRgb('#d8be8a'), sandShd: hexToRgb('#8e7550'),
  dirtL: hexToRgb('#bfa373'), dirtD: hexToRgb('#ad9264'), trod: hexToRgb('#b89a68'),
  grassL: hexToRgb('#6e7a34'), grassM: hexToRgb('#5f6b30'), grassD: hexToRgb('#4a5428'), grassDry: hexToRgb('#9a9060'),
  rockL: hexToRgb('#8a6a48'), rockD: hexToRgb('#5a4230'), rockGap: hexToRgb('#3e2c20'),
  rust: hexToRgb('#8a5c3e'), rustD: hexToRgb('#5a3e2c'),
  pathL: hexToRgb('#a68a64'), pathD: hexToRgb('#7e6648'),
  wet: hexToRgb('#b49a6a'), shal: hexToRgb('#5aa49a'), oasis: hexToRgb('#5c7a2e'), foam: hexToRgb('#cdd2bd'), crack: hexToRgb('#8a7350'),
  peb: hexToRgb('#8c7450'), pebHi: hexToRgb('#d6c49a'), pebSh: hexToRgb('#7a6648'),
};
TP.dryK = 1; TP.desat = 0.15;
// Climate palettes: the desert set above is copied once, the green vale set overrides it.
const CLIM = { desert: {}, vale: {
  sandL: '#9c875e', sandD: '#86724e', sandLit: '#ab9670', sandShd: '#5c4c36',
  dirtL: '#8f7853', dirtD: '#7a6445', trod: '#8a7352',
  grassL: '#7f9c3f', grassM: '#63832f', grassD: '#46632a', grassDry: '#9a9a52',
  rockL: '#9c978c', rockD: '#5f5b54', rockGap: '#3a3834', rust: '#8a5c3e', rustD: '#5a3e2c',
  pathL: '#9b8463', pathD: '#77644a', wet: '#6c5d45', shal: '#5f9498', oasis: '#4f7a2c', foam: '#d6ddd4', crack: '#6e5a3e',
  peb: '#7c776c', pebHi: '#c8c2b4', pebSh: '#5a564e', dryK: 0.35, desat: 0.04,
  _tcol: { 0: '#6c8c36', 1: '#5c7e2e', 2: '#8a7452', 3: '#9c875e', 4: '#3f7a8c', 5: '#7c786e', 6: '#7e5a3c', 7: '#8c765a' },
  _water: ['#3f7f8e', '#284f60'],
} };
for (const k in TP) if (Array.isArray(TP[k]) || typeof TP[k] === 'number') CLIM.desert[k] = Array.isArray(TP[k]) ? TP[k].slice() : TP[k];
CLIM.desert._tcol = {}; for (const k in TCOL) CLIM.desert._tcol[k] = TCOL[k].slice();
CLIM.desert._water = [SHALLOW.slice(), DEEP.slice()];
function setClimate(c) {
  c = CLIM[c] ? c : 'vale'; W.climate = c; const P = CLIM[c];
  const rgb = v => Array.isArray(v) ? v.slice() : hexToRgb(v).slice();
  for (const k in P) if (k[0] !== '_') TP[k] = typeof P[k] === 'number' ? P[k] : rgb(P[k]);
  for (const k in P._tcol) TCOL[k] = rgb(P._tcol[k]);
  const [sh, dp] = P._water.map(rgb); for (let i = 0; i < 3; i++) { SHALLOW[i] = sh[i]; DEEP[i] = dp[i]; }
  if (typeof setArtClimate === 'function') setArtClimate(c);
}
// fast value noise from a 256x256 lattice table
const NZT = new Float32Array(65536);
for (let i = 0; i < 65536; i++) NZT[i] = hash2(i & 255, i >> 8, 9173);
function fnz(x, y) {
  const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi; // callers keep x, y positive
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = NZT[y0 + x0], b = NZT[y0 + x1], c = NZT[y1 + x0], d = NZT[y1 + x1];
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function sstep(a, b, x) { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); }

function initChunks() {
  const nc = Math.ceil(MAP / CHUNK);
  W.chunks = []; W.chunkDirty = [];
  for (let k = 0; k < nc * nc; k++) { W.chunks.push(null); W.chunkDirty.push(true); }
  W.nc = nc; W.chunkSets = {};
  rebuildView();
}
// the terrain turned to the camera's side (the chunks are painted in view space)
const VIEW = { terr: null, depth: null };
function rebuildView() {
  if (!ROT) { VIEW.terr = W.terr; VIEW.depth = W.waterDepth; return; }
  const n = MAP; VIEW.terr = new Uint8Array(n * n); VIEW.depth = new Float32Array(n * n);
  for (let vy = 0; vy < n; vy++) for (let vx = 0; vx < n; vx++) {
    const [x, y] = unrotXY(vx + 0.5, vy + 0.5), k = idx(Math.floor(x), Math.floor(y));
    VIEW.terr[vy * n + vx] = W.terr[k]; VIEW.depth[vy * n + vx] = W.waterDepth[k];
  }
}
function markTerrainDirty(x, y) {
  W.chunkSets = {}; // other camera sides repaint when next seen
  if (ROT && VIEW.terr !== W.terr) { const v = rotXY(x + 0.5, y + 0.5), k = idx(Math.floor(v[0]), Math.floor(v[1])); VIEW.terr[k] = W.terr[idx(x, y)]; VIEW.depth[k] = W.waterDepth[idx(x, y)]; const vx = Math.floor(v[0]), vy = Math.floor(v[1]); x = vx; y = vy; }
  const nc = W.nc;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = Math.floor((x + dx) / CHUNK), cy = Math.floor((y + dy) / CHUNK);
    if (cx >= 0 && cy >= 0 && cx < nc && cy < nc) W.chunkDirty[cy * nc + cx] = true;
  }
}
function chunkBounds(cx, cy) {
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const left = (x0 - (y0 + CHUNK)) * WHW, right = ((x0 + CHUNK) - y0) * WHW;
  const top = (x0 + y0) * WHH, bottom = (x0 + y0 + 2 * CHUNK) * WHH;
  return { x0, y0, left, top, w: right - left, h: bottom - top };
}
function renderChunk(cx, cy) {
  const VT = VIEW.terr || W.terr, VD = VIEW.depth || W.waterDepth; // terrain as seen from the current camera side
  const b = chunkBounds(cx, cy);
  let c = W.chunks[cy * W.nc + cx];
  if (!c) { c = makeCanvas(b.w, b.h + 2); W.chunks[cy * W.nc + cx] = c; }
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height); const D = img.data;
  const s = W.seed % 10000, ox = 64 + (s * 7.31) % 256, oy = 64 + (s * 3.17) % 256;
  // per-tile fields (with a 1-tile border) for smooth bilinear blending between terrain types
  const G = CHUNK + 3, gx0 = b.x0 - 1, gy0 = b.y0 - 1;
  const F = new Float32Array(G * G * 9), RD = new Uint8Array(G * G);
  const isPath = (x, y) => inMap(x, y) && VT[idx(x, y)] === T.PATH;
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    const x = clamp(gx0 + gx, 0, MAP - 1), y = clamp(gy0 + gy, 0, MAP - 1), i = idx(x, y), t = VT[i], o = (gy * G + gx) * 9;
    F[o] = t === T.WATER ? 1 : 0;
    F[o + 1] = t === T.GRASS || t === T.MEADOW ? 1 : 0;
    F[o + 2] = t === T.MEADOW ? 1 : 0;
    F[o + 3] = t === T.DIRT ? 1 : t === T.PATH ? 0.6 : 0;
    F[o + 4] = t === T.ROCK || t === T.IRON ? 1 : 0;
    F[o + 5] = t === T.IRON ? 1 : 0;
    F[o + 6] = t === T.PATH ? 1 : 0;
    F[o + 7] = VD[i];
    // closeness to water (1 at the bank, 0 from 4 tiles away): oasis growth is lusher there
    let wd = 9;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if (inMap(xx, yy) && VT[idx(xx, yy)] === T.WATER) { const d = Math.abs(dx) + Math.abs(dy); if (d < wd) wd = d; } }
    F[o + 8] = clamp(1 - (wd - 1) / 3, 0, 1);
    if (t === T.PATH) RD[gy * G + gx] = (isPath(x - 1, y) || isPath(x + 1, y) ? 1 : 0) | (isPath(x, y - 1) || isPath(x, y + 1) ? 2 : 0);
  }
  let o00 = 0, o10 = 0, o01 = 0, o11 = 0, w00 = 0, w10 = 0, w01 = 0, w11 = 0;
  const bil = k => F[o00 + k] * w00 + F[o10 + k] * w10 + F[o01 + k] * w01 + F[o11 + k] * w11;
  // smooth noise octaves sampled on a coarse 4-px screen grid and interpolated per pixel (keeps rebuilds fast)
  const S = 4, NGW = Math.ceil(c.width / S) + 2, NGH = Math.ceil(c.height / S) + 2;
  const N1 = new Float32Array(NGW * NGH), N2 = new Float32Array(NGW * NGH);
  for (let j = 0; j < NGH; j++) for (let i = 0; i < NGW; i++) {
    const sx = b.left + i * S, sy = b.top + j * S;
    const X = (sx / WHW + sy / WHH) / 4 + ox, Y = (sy / WHH - sx / WHW) / 4 + oy, k = j * NGW + i; // noise in art tiles
    N1[k] = fnz(X * 0.35, Y * 0.35);
    N2[k] = fnz(X * 1.3 + 17.3, Y * 1.3 + 5.1);
  }
  const P = TP;
  const xEnd = Math.min(MAP, b.x0 + CHUNK), yEnd = Math.min(MAP, b.y0 + CHUNK), PAD = 0.07;
  // finer octaves (and the crack ridge field) on a 2-px grid, only inside the diamond
  const NFW = Math.ceil(c.width / 2) + 2, NFH = Math.ceil(c.height / 2) + 2;
  const N3 = new Float32Array(NFW * NFH), N4 = new Float32Array(NFW * NFH), NC = new Float32Array(NFW * NFH), NR = new Float32Array(NFW * NFH);
  for (let j = 0; j < NFH; j++) {
    const q = (b.top + j * 2) / WHH;
    const ia = Math.max(0, Math.floor((Math.max(2 * b.x0 - q, q - 2 * yEnd) * WHW - b.left) / 2) - 4);
    const ib = Math.min(NFW, Math.ceil((Math.min(2 * xEnd - q, q - 2 * b.y0) * WHW - b.left) / 2) + 4);
    for (let i = ia; i < ib; i++) {
      const sx = b.left + i * 2, X = (sx / WHW + q) / 4 + ox, Y = (q - sx / WHW) / 4 + oy, k = j * NFW + i;
      N3[k] = fnz(X * 4.1 + 3.7, Y * 4.1 + 41.9);
      N4[k] = fnz(X * 11 + 91.3, Y * 11 + 7.7);
      NC[k] = fnz(X * 2.6 + 60, Y * 2.6 + 13);
      // fine relief: small bumps lit from the upper-left
      NR[k] = N3[k] * 0.3 + N4[k] * 0.7 - fnz((X - 0.04) * 4.1 + 3.7, (Y - 0.015) * 4.1 + 41.9) * 0.3 - fnz((X - 0.04) * 11 + 91.3, (Y - 0.015) * 11 + 7.7) * 0.7;
    }
  }
  for (let py = 0; py < c.height; py++) {
    const sy = b.top + py, q = sy / WHH;
    // horizontal span of this row that lies inside the chunk's diamond
    const pa = Math.max(0, Math.floor(Math.max(2 * b.x0 - q, q - 2 * yEnd) * WHW - b.left) - 4);
    const pb = Math.min(c.width, Math.ceil(Math.min(2 * xEnd - q, q - 2 * b.y0) * WHW - b.left) + 4);
    for (let px = pa; px < pb; px++) {
      const sx = b.left + px;
      const wx = (sx / WHW + q) / 2, wy = (q - sx / WHW) / 2;
      // a ~2 px apron past the chunk's diamond overlaps the neighbours (identical colours) so no seams show
      if (wx < b.x0 - PAD || wy < b.y0 - PAD || wx >= xEnd + PAD || wy >= yEnd + PAD) continue;
      const tx = clamp(Math.floor(wx), b.x0, xEnd - 1), ty = clamp(Math.floor(wy), b.y0, yEnd - 1);
      const fx = wx - 0.5 - gx0, fy = wy - 0.5 - gy0, ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
      w00 = (1 - ax) * (1 - ay); w10 = ax * (1 - ay); w01 = (1 - ax) * ay; w11 = ax * ay;
      o00 = (iy * G + ix) * 9; o10 = o00 + 9; o01 = o00 + G * 9; o11 = o01 + 9;
      const X = wx + ox, Y = wy + oy;
      const gxf = px / S, gyf = py / S, gi = gxf | 0, gj = gyf | 0, bx = gxf - gi, by = gyf - gj;
      const k00 = gj * NGW + gi, k10 = k00 + 1, k01 = k00 + NGW, k11 = k01 + 1;
      const v00 = (1 - bx) * (1 - by), v10 = bx * (1 - by), v01 = (1 - bx) * by, v11 = bx * by;
      const n1 = N1[k00] * v00 + N1[k10] * v10 + N1[k01] * v01 + N1[k11] * v11;
      const n2 = N2[k00] * v00 + N2[k10] * v10 + N2[k01] * v01 + N2[k11] * v11;
      const hx = px >> 1, hy = py >> 1, cxf = (px & 1) * 0.5, cyf = (py & 1) * 0.5;
      const f00 = hy * NFW + hx, f10 = f00 + 1, f01 = f00 + NFW, f11 = f01 + 1;
      const u00 = (1 - cxf) * (1 - cyf), u10 = cxf * (1 - cyf), u01 = (1 - cxf) * cyf, u11 = cxf * cyf;
      const n3 = N3[f00] * u00 + N3[f10] * u10 + N3[f01] * u01 + N3[f11] * u11;
      const n4 = N4[f00] * u00 + N4[f10] * u10 + N4[f01] * u01 + N4[f11] * u11;
      const gr = NZT[((sx * 13) & 255) | (((sy * 7 + 59) & 255) << 8)];
      const wf = bil(0) + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.14;
      let r, gg, bb;
      if (wf > 0.5) {
        // ---- water ----
        const nd = clamp((bil(7) - 0.2) / 2.2, 0, 1);
        r = SHALLOW[0] + (DEEP[0] - SHALLOW[0]) * nd; gg = SHALLOW[1] + (DEEP[1] - SHALLOW[1]) * nd; bb = SHALLOW[2] + (DEEP[2] - SHALLOW[2]) * nd;
        let k = 0.97 + (n1 - 0.5) * 0.12 + (n3 - 0.5) * 0.05 + (gr - 0.5) * 0.025;
        const shb = Math.max((1 - sstep(0.5, 0.8, wf)) * 0.85, (1 - sstep(0.15, 0.9, bil(7))) * 0.5);                // lighter teal shallows just inside the shore
        const rp = fnz(sx * 0.045 + n2 * 4 + ox + 4096, sy * 0.32 + oy + 512);   // horizontal ripple streaks
        if (rp > 0.68) k += (rp - 0.68) * 0.5; else if (rp < 0.28) k -= (0.28 - rp) * 0.25;
        r *= k; gg *= k; bb *= k;
        r += (P.shal[0] - r) * shb; gg += (P.shal[1] - gg) * shb; bb += (P.shal[2] - bb) * shb;
        const fo = clamp((1 - sstep(0.5, 0.525, wf)) * (0.3 + n4 * 0.6), 0, 1) * 0.4; // faint foam line
        r += (P.foam[0] - r) * fo; gg += (P.foam[1] - gg) * fo; bb += (P.foam[2] - bb) * fo;
      } else {
        // ---- bare ground: sand blending into dusty dirt ----
        const t1 = clamp(0.5 + (n1 - 0.5) * 1.1 + (n2 - 0.5) * 0.6 + (n3 - 0.5) * 0.2 + (n4 - 0.5) * 0.12, 0, 1);
        const dw = sstep(0.3, 0.8, bil(3) + (n3 - 0.5) * 0.4) * 0.5;
        r = P.sandD[0] + (P.sandL[0] - P.sandD[0]) * t1; gg = P.sandD[1] + (P.sandL[1] - P.sandD[1]) * t1; bb = P.sandD[2] + (P.sandL[2] - P.sandD[2]) * t1;
        if (dw > 0) {
          const dr = P.dirtD[0] + (P.dirtL[0] - P.dirtD[0]) * t1, dg = P.dirtD[1] + (P.dirtL[1] - P.dirtD[1]) * t1, db = P.dirtD[2] + (P.dirtL[2] - P.dirtD[2]) * t1;
          r += (dr - r) * dw; gg += (dg - gg) * dw; bb += (db - bb) * dw;
        }
        // hairline cracks in patches of baked earth
        if (n1 > 0.62) {
          const cr = Math.abs(NC[f00] * u00 + NC[f10] * u10 + NC[f01] * u01 + NC[f11] * u11 - 0.5);
          if (cr < 0.013) { const a = (1 - cr / 0.013) * sstep(0.62, 0.7, n1) * 0.5; r += (P.crack[0] - r) * a; gg += (P.crack[1] - gg) * a; bb += (P.crack[2] - bb) * a; }
        }
        // fine relief: tiny bumps lit from the upper-left, plus 1-3 px speckle (no large blotches)
        {
          const rel = NR[f00] * u00 + NR[f10] * u10 + NR[f01] * u01 + NR[f11] * u11;
          const L = rel > 0 ? P.sandLit : P.sandShd, a = Math.min(0.16, Math.abs(rel) * 1.3);
          r += (L[0] - r) * a; gg += (L[1] - gg) * a; bb += (L[2] - bb) * a;
          const sp = NZT[(((sx >> 1) * 29) & 255) | ((((sy >> 1) * 17 + 3) & 255) << 8)];
          if (sp < 0.012) { r += (P.sandShd[0] - r) * 0.22; gg += (P.sandShd[1] - gg) * 0.22; bb += (P.sandShd[2] - bb) * 0.22; }
        }
        // ---- grass: ragged, dry-edged strips ----
        const vg = bil(1) + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.3 + (n4 - 0.5) * 0.5 + (gr - 0.5) * 0.1;
        const gc = sstep(0.5, 0.62, vg);
        const wet = bil(8);
        if (gc > 0) {
          const med = bil(2), cl = n3 * 0.4 + n4 * 0.6;
          const a1 = sstep(0.25, 0.56, cl), a2 = sstep(0.58, 0.85, cl);
          let qr = P.grassD[0] + (P.grassM[0] - P.grassD[0]) * a1, qg = P.grassD[1] + (P.grassM[1] - P.grassD[1]) * a1, qb = P.grassD[2] + (P.grassM[2] - P.grassD[2]) * a1;
          qr += (P.grassL[0] - qr) * a2; qg += (P.grassL[1] - qg) * a2; qb += (P.grassL[2] - qb) * a2;
          const dry = clamp(((1 - med * 0.6) * sstep(0.45, 0.75, n1) * 0.4 + (1 - gc) * 0.6 + (n3 - 0.5) * 0.25) * (1 - wet * 0.6), 0, 0.9) * P.dryK;
          qr += (P.grassDry[0] - qr) * dry; qg += (P.grassDry[1] - qg) * dry; qb += (P.grassDry[2] - qb) * dry;
          const lum = qr * 0.3 + qg * 0.59 + qb * 0.11, ds = P.desat * (1 - wet); qr += (lum - qr) * ds; qg += (lum - qg) * ds; qb += (lum - qb) * ds;
          const ow = wet * 0.5 * (0.6 + a1 * 0.4); qr += (P.oasis[0] - qr) * ow; qg += (P.oasis[1] - qg) * ow; qb += (P.oasis[2] - qb) * ow;
          if (gr < 0.16) { qr *= 0.84; qg *= 0.84; qb *= 0.84; } else if (gr > 0.93) { qr *= 1.12; qg *= 1.1; qb *= 1.05; }
          r += (qr - r) * gc; gg += (qg - gg) * gc; bb += (qb - bb) * gc;
        }
        // ---- broken stony ground (rock / iron) ----
        const rkf = bil(4);
        if (rkf > 0) {
          const rc = sstep(0.4, 0.56, rkf + (n2 - 0.5) * 0.45 + (n3 - 0.5) * 0.25);
          if (rc > 0) {
            // stones: a low-frequency height field, lit from the upper-left, with dark gaps between them
            const h = fnz(X * 2.4 + 11, Y * 2.4 + 29) * 0.6 + n3 * 0.4;
            const hL = fnz((X - 0.08) * 2.4 + 11, (Y - 0.03) * 2.4 + 29) * 0.6 + fnz((X - 0.08) * 4.1 + 3.7, (Y - 0.03) * 4.1 + 41.9) * 0.4;
            const a = sstep(0.3, 0.72, h);
            let qr = P.rockD[0] + (P.rockL[0] - P.rockD[0]) * a, qg = P.rockD[1] + (P.rockL[1] - P.rockD[1]) * a, qb = P.rockD[2] + (P.rockL[2] - P.rockD[2]) * a;
            const gap = (1 - sstep(0.28, 0.38, h)) * 0.7;
            qr += (P.rockGap[0] - qr) * gap; qg += (P.rockGap[1] - qg) * gap; qb += (P.rockGap[2] - qb) * gap;
            const ir = bil(5);
            if (ir > 0) {
              const ru = ir * (0.25 + sstep(0.35, 0.7, n2) * 0.4);
              qr += (P.rust[0] - qr) * ru; qg += (P.rust[1] - qg) * ru; qb += (P.rust[2] - qb) * ru;
              const rg = gap * ir; qr += (P.rustD[0] - qr) * rg; qg += (P.rustD[1] - qg) * rg; qb += (P.rustD[2] - qb) * rg;
            }
            const lit = clamp(1 + (h - hL) * 3, 0.82, 1.18) * (0.94 + n4 * 0.12);
            qr *= lit; qg *= lit; qb *= lit;
            r += (qr - r) * rc; gg += (qg - gg) * rc; bb += (qb - bb) * rc;
          }
        }
        // ---- packed-earth roads with wheel ruts ----
        const pf = bil(6);
        if (pf > 0) {
          // trodden earth spreading a little way off the road
          const tr = sstep(0.06, 0.45, pf + (n3 - 0.5) * 0.3 + (n4 - 0.5) * 0.15) * 0.75;
          if (tr > 0) { const f = 0.92 + t1 * 0.16; r += (P.trod[0] * f - r) * tr; gg += (P.trod[1] * f - gg) * tr; bb += (P.trod[2] * f - bb) * tr; }
          const pc = sstep(0.4, 0.54, pf + (n3 - 0.5) * 0.2 + (n4 - 0.5) * 0.12);
          if (pc > 0) {
            const t2 = n3 * 0.5 + n4 * 0.5;
            let qr = P.pathD[0] + (P.pathL[0] - P.pathD[0]) * t2, qg = P.pathD[1] + (P.pathL[1] - P.pathD[1]) * t2, qb = P.pathD[2] + (P.pathL[2] - P.pathD[2]) * t2;
            const dir = RD[(Math.min(G - 1, Math.max(0, ty - gy0))) * G + Math.max(0, Math.min(G - 1, tx - gx0))];
            const along = dir === 2 ? wy : wx, across = dir === 2 ? wx : wy;
            if (dir === 1 || dir === 2) {
              const rut = fnz(along * 0.8 + ox + 33, across * 9 + oy);
              if (rut < 0.33) { const a = (0.33 - rut) * 1.6; qr += (P.pathD[0] * 0.85 - qr) * a; qg += (P.pathD[1] * 0.85 - qg) * a; qb += (P.pathD[2] * 0.85 - qb) * a; }
              else if (rut > 0.72) { const a = 1 + (rut - 0.72) * 0.35; qr *= a; qg *= a; qb *= a; }
            }
            r += (qr - r) * pc; gg += (qg - gg) * pc; bb += (qb - bb) * pc;
          }
        }
        // ---- wet sand at the water's edge ----
        if (wf > 0.2) {
          const we = sstep(0.24, 0.48, wf) * 0.8;  // sandy wet shore
          r += (P.wet[0] - r) * we; gg += (P.wet[1] - gg) * we; bb += (P.wet[2] - bb) * we;
          if (wf > 0.44) { const pa = sstep(0.44, 0.5, wf) * (0.2 + n4 * 0.35); r += (P.foam[0] - r) * pa; gg += (P.foam[1] - gg) * pa; bb += (P.foam[2] - bb) * pa; }
        }
        // ---- pebbles (more rubble near rock), scrub specks ----
        {
          const PF = 7, u = wx * PF, v = wy * PF, ci = Math.floor(u), cj = Math.floor(v);
          const h = NZT[((ci * 3 + 17) & 255) | (((cj * 5 + 101) & 255) << 8)];
          const prob = (0.035 + rkf * 0.05) * (1 - gc * 0.8) * (wf > 0.35 ? 0 : 1);
          if (h < prob) {
            const h2 = NZT[((ci * 7 + 5) & 255) | (((cj * 11 + 3) & 255) << 8)];
            const du = u - ci - 0.3 - h2 * 0.4, dv = v - cj - 0.3 - h * 3 % 0.4;
            const dx = (du - dv) * WHW / PF, dy = (du + dv) * WHH / PF, rad = 0.9 + h2 * 1.3;
            const e = (dx * dx) / (rad * rad) + (dy * dy) / (rad * rad * 0.55);
            if (e < 1) {
              const pc = dx + dy * 1.4 < -rad * 0.85 ? P.pebHi : P.peb, a = 0.8;
              const tint = rkf > 0.3 ? 0.8 : 1;
              r += (pc[0] * tint - r) * a; gg += (pc[1] * tint - gg) * a; bb += (pc[2] * tint - bb) * a;
            } else if (e < 2.1 && dx + dy > 0) { r *= 0.88; gg *= 0.88; bb *= 0.88; }
          }
        }
        // per-pixel grain
        const k = 1 + (gr - 0.5) * 0.03;
        r *= k; gg *= k; bb *= k;
      }
      const o = (py * c.width + px) * 4;
      D[o] = r; D[o + 1] = gg; D[o + 2] = bb; D[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // painted details: grass tufts, dry tufts and scrub on bare ground, reeds along the water
  g.save(); g.translate(-b.left, -b.top);
  for (let ty = b.y0; ty < yEnd; ty++) for (let tx = b.x0; tx < xEnd; tx++) {
    const t = VT[idx(tx, ty)];
    if (t === T.WATER) {
      continue;
    }
    const green = t === T.GRASS || t === T.MEADOW;
    const n = green ? (t === T.MEADOW ? 6 : 4) : (t === T.SAND || t === T.DIRT) ? 1 : t === T.ROCK || t === T.IRON ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const u = hash2(tx * 7 + k, ty * 13, 21), v = hash2(tx * 11, ty * 5 + k, 22), q = hash2(tx * 3 + k, ty * 17, 24);
      const p = proj(tx + u, ty + v, 0);
      if (green) {
        // clump of blades: dark base, lighter tips
        const hgt = 2.5 + q * 2.5;
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(52,60,26,0.55)';
        g.beginPath(); for (let j = -2; j <= 2; j++) { g.moveTo(p[0] + j * 0.9, p[1]); g.lineTo(p[0] + j * 1.6, p[1] - hgt + Math.abs(j) * 0.6); } g.stroke();
        g.strokeStyle = 'rgba(150,146,88,0.35)';
        g.beginPath(); g.moveTo(p[0] - 0.5, p[1] - 1); g.lineTo(p[0] - 1.6, p[1] - hgt); g.stroke();
      } else if (q > 0.45) {
        if (q > 0.88) {
          // low scrub bush with a soft contact shadow
          g.fillStyle = 'rgba(70,58,38,0.28)'; g.beginPath(); g.ellipse(p[0] + 1.2, p[1] + 0.6, 3.4, 1.5, 0, 0, 6.283); g.fill();
          g.fillStyle = 'rgba(88,86,48,0.85)'; g.beginPath(); g.ellipse(p[0], p[1] - 1, 2.8, 1.8, 0, 0, 6.283); g.fill();
          g.fillStyle = 'rgba(130,124,78,0.7)'; g.beginPath(); g.ellipse(p[0] - 0.8, p[1] - 1.8, 1.4, 0.9, 0, 0, 6.283); g.fill();
        } else {
          // dry straw tuft
          g.strokeStyle = 'rgba(128,112,68,0.6)'; g.lineWidth = 1;
          g.beginPath(); for (let j = -1; j <= 1; j++) { g.moveTo(p[0] + j, p[1]); g.lineTo(p[0] + j * 2, p[1] - 3 - q * 1.5); } g.stroke();
        }
      }
    }
    // ragged fringe: grass tufts straying past the edge of a green patch onto the sand
    if (green) {
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const nt = terrAt(tx + dx, ty + dy);
        if (nt === T.GRASS || nt === T.MEADOW || nt === T.WATER || !inMap(tx + dx, ty + dy)) continue;
        for (let k = 0; k < 4; k++) {
          const h1 = hash2(tx * 5 + k, ty * 9 + dx * 3 + dy, 61), h2 = hash2(tx * 13 + dy, ty * 3 + k, 62);
          const along = 0.1 + h1 * 0.8, out = 0.45 + h2 * 0.45;
          const p = proj(tx + 0.5 + (dx ? dx * out : along - 0.5), ty + 0.5 + (dy ? dy * out : along - 0.5), 0);
          const hgt = 2 + h2 * 2.5;
          g.lineWidth = 1; g.strokeStyle = h1 > 0.5 ? 'rgba(84,92,42,0.75)' : 'rgba(120,116,66,0.7)';
          g.beginPath(); for (let j = -1; j <= 1; j++) { g.moveTo(p[0] + j, p[1]); g.lineTo(p[0] + j * 1.7, p[1] - hgt + Math.abs(j) * 0.5); } g.stroke();
        }
      }
    }
    // reeds along the water
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      if (inMap(tx + dx, ty + dy) && VT[idx(tx + dx, ty + dy)] === T.WATER && hash2(tx + dx, ty + dy, 41) > 0.62) {
        const p = proj(tx + 0.5 + dx * 0.42, ty + 0.5 + dy * 0.42, 0);
        g.lineWidth = 1;
        for (let r = 0; r < 5; r++) {
          g.strokeStyle = r % 2 ? 'rgba(112,112,62,0.8)' : 'rgba(70,80,38,0.8)';
          g.beginPath(); g.moveTo(p[0] + r * 1.6 - 3.5, p[1]); g.lineTo(p[0] + r * 1.8 - 4.5, p[1] - 5 - (r * 7 % 4)); g.stroke();
        }
      }
    }
  }
  g.restore();
  W.chunkDirty[cy * W.nc + cx] = false;
}

// ---------- occupancy / walkability ----------
// the other lord's buildings (shared realm) are kept apart from ours, with negative ids in W.occ
const FOREIGN = new Map();
function getB(id) { return id > 0 ? SIM.bmap.get(id) : id < 0 ? FOREIGN.get(-id) : null; }
function buildingAt(x, y) { if (!inMap(x, y)) return null; const id = W.occ[idx(x, y)]; return id ? getB(id) : null; }
function walkable(x, y) {
  if (!inMap(x, y)) return false;
  const i = idx(x, y);
  if (W.terr[i] === T.WATER) return false;
  const id = W.occ[i];
  if (id) {
    const b = getB(id);
    if (!b) return true;
    const d = BUILDINGS[b.type];
    if (d.walkable) return true;
    if (d.farm && !(x === b.x && y === b.y)) return true; // fields are walkable; farm hut tile is not
    return false;
  }
  return true;
}
function moveCost(x, y) {
  const t = W.terr[idx(x, y)];
  if (t === T.PATH) return 0.55;
  if (W.tree[idx(x, y)]) return 1.35;
  return 1;
}
// Villagers can squeeze between ordinary buildings at a steep cost, so a crowded town
// never traps anyone. Walls, palisades and towers are truly impassable: use gates.
const SOLID_FORT = { wall: 1, palisade: 1, tower: 1, roundtower: 1, keep: 1 };
function passCost(x, y) {
  if (!inMap(x, y)) return 0;
  if (walkable(x, y)) return moveCost(x, y);
  const i = idx(x, y);
  if (W.terr[i] === T.WATER) return 0;
  const b = getB(W.occ[i]);
  if (!b || SOLID_FORT[b.type]) return 0;
  return 25;
}

// A* with goal predicate. Returns array of [x,y] tiles (excluding start) or null.
const _g = new Float32Array(MAP * MAP), _from = new Int32Array(MAP * MAP), _seen = new Uint32Array(MAP * MAP), _closed = new Uint32Array(MAP * MAP);
let _stamp = 1;
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
function findPath(sx, sy, isGoal, hx, hy, maxNodes) {
  _stamp++; const st = _stamp;
  sx = clamp(sx, 0, MAP - 1); sy = clamp(sy, 0, MAP - 1);
  const start = idx(sx, sy);
  if (isGoal(sx, sy)) return [];
  const heap = new Heap();
  _g[start] = 0; _seen[start] = st; _from[start] = -1;
  heap.push(start, 0);
  let n = 0; maxNodes = maxNodes || 90000;
  while (heap.size) {
    const cur = heap.pop();
    if (_closed[cur] === st) continue;
    _closed[cur] = st;
    const cx = cur % MAP, cy = (cur / MAP) | 0;
    if (isGoal(cx, cy)) {
      const path = []; let k = cur;
      while (k !== start && k >= 0) { path.push([k % MAP, (k / MAP) | 0]); k = _from[k]; }
      return path.reverse();
    }
    if (++n > maxNodes) return null;
    for (const [dx, dy, c] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inMap(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (_closed[ni] === st) continue;
      const goalTile = isGoal(nx, ny);
      const pc = goalTile ? 1 : passCost(nx, ny);
      if (!pc) continue;
      if (dx && dy && (!walkable(cx + dx, cy) || !walkable(cx, cy + dy))) continue;
      const gg = _g[cur] + c * pc;
      if (_seen[ni] !== st || gg < _g[ni]) {
        _seen[ni] = st; _g[ni] = gg; _from[ni] = cur;
        const h = Math.max(Math.abs(nx - hx), Math.abs(ny - hy)) * 0.55;
        heap.push(ni, gg + h);
      }
    }
  }
  return null;
}
// goal: any walkable tile touching building b (or inside it for walkable footprints)
function pathToBuilding(sx, sy, b, inside) {
  const d = BUILDINGS[b.type];
  const cxm = b.x + d.w / 2, cym = b.y + d.h / 2;
  const isGoal = inside
    ? (x, y) => x >= b.x && y >= b.y && x < b.x + d.w && y < b.y + d.h && walkable(x, y)
    : (x, y) => {
      if (!walkable(x, y)) return false;
      const inX = x >= b.x - 1 && x <= b.x + d.w, inY = y >= b.y - 1 && y <= b.y + d.h;
      if (!inX || !inY) return false;
      const inside2 = x >= b.x && x < b.x + d.w && y >= b.y && y < b.y + d.h;
      return !inside2 || d.walkable;
    };
  return findPath(sx, sy, isGoal, Math.floor(cxm), Math.floor(cym));
}
function pathToTile(sx, sy, tx, ty, adjacentOk) {
  const isGoal = adjacentOk
    ? (x, y) => Math.abs(x - tx) <= 1 && Math.abs(y - ty) <= 1 && walkable(x, y)
    : (x, y) => x === tx && y === ty;
  return findPath(sx, sy, isGoal, tx, ty);
}

// ---------- battlements: a second walkable layer on top of walls ----------
// Layer 0 is the ground, layer 1 the wall-walk. Soldiers change layer on stairs or inside a gatehouse.
function rampartB(x, y) {
  const b = buildingAt(x, y);
  return b && b.progress >= 1 && BUILDINGS[b.type].rampart ? b : null;
}
function nodeZ(x, y, L) {
  if (!L) return 0;
  const b = rampartB(x, y);
  return b ? RAMPART_Z[b.type] : 0;
}
const _mg = new Float32Array(MAP * MAP * 2), _mfrom = new Int32Array(MAP * MAP * 2), _mseen = new Uint32Array(MAP * MAP * 2), _mclosed = new Uint32Array(MAP * MAP * 2);
let _mstamp = 1;
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Returns [[x,y,L], ...] excluding the start, or null.
function findMilPath(sx, sy, sl, isGoal, hx, hy, maxNodes) {
  _mstamp++; const st = _mstamp;
  const start = idx(sx, sy) * 2 + sl;
  if (isGoal(sx, sy, sl)) return [];
  const heap = new Heap();
  _mg[start] = 0; _mseen[start] = st; _mfrom[start] = -1; heap.push(start, 0);
  let n = 0; maxNodes = maxNodes || 60000;
  const relax = (cur, nk, cost, nx, ny) => {
    if (_mclosed[nk] === st) return;
    const gg = _mg[cur] + cost;
    if (_mseen[nk] !== st || gg < _mg[nk]) { _mseen[nk] = st; _mg[nk] = gg; _mfrom[nk] = cur; heap.push(nk, gg + Math.max(Math.abs(nx - hx), Math.abs(ny - hy)) * 0.55); }
  };
  while (heap.size) {
    const cur = heap.pop();
    if (_mclosed[cur] === st) continue;
    _mclosed[cur] = st;
    const L = cur & 1, ci = cur >> 1, cx = ci % MAP, cy = (ci / MAP) | 0;
    if (isGoal(cx, cy, L)) {
      const path = []; let k = cur;
      while (k !== start && k >= 0) { const i = k >> 1; path.push([i % MAP, (i / MAP) | 0, k & 1]); k = _mfrom[k]; }
      return path.reverse();
    }
    if (++n > maxNodes) return null;
    const here = buildingAt(cx, cy);
    const hereType = here && here.progress >= 1 ? here.type : null;
    if (L === 0) {
      for (const [dx, dy, c] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        if (!inMap(nx, ny)) continue;
        const nb = rampartB(nx, ny);
        // step onto stairs from the ground (orthogonally)
        if (nb && nb.type === 'stairs' && !(dx && dy)) { relax(cur, idx(nx, ny) * 2 + 1, 1.6, nx, ny); continue; }
        const pc = passCost(nx, ny); if (!pc) continue;
        if (dx && dy && (!walkable(cx + dx, cy) || !walkable(cx, cy + dy))) continue;
        relax(cur, idx(nx, ny) * 2, c * pc, nx, ny);
      }
      if (hereType === 'gatehouse') relax(cur, ci * 2 + 1, 2.5, cx, cy);
    } else {
      for (const [dx, dy] of DIR4) {
        const nx = cx + dx, ny = cy + dy;
        if (!inMap(nx, ny)) continue;
        const nb = rampartB(nx, ny);
        if (nb) {
          // stairs only join the wall they lean on, and only from their high end
          if (nb.type === 'stairs' && hereType !== 'stairs' && nb.dir !== dirBit(-dx, -dy)) continue;
          if (hereType === 'stairs' && here.dir !== dirBit(dx, dy) && nb.type !== 'stairs') continue;
          relax(cur, idx(nx, ny) * 2 + 1, 1, nx, ny);
        } else if (hereType === 'stairs') {
          const pc = passCost(nx, ny); if (pc) relax(cur, idx(nx, ny) * 2, 1.6 * pc, nx, ny);
        }
      }
      if (hereType === 'gatehouse') relax(cur, ci * 2, 2.5, cx, cy);
    }
  }
  return null;
}
// direction bit of a unit step, matching wall masks: 1=-y, 2=+x, 4=+y, 8=-x
function dirBit(dx, dy) { return dy < 0 ? 1 : dx > 0 ? 2 : dy > 0 ? 4 : 8; }
