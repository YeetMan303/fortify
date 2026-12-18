'use strict';
// ================= Construction crews, wear and repair =================
// Materials are paid when a building is placed. Builders then carry them from the stockpile
// to the site: a site can only rise as far as the materials delivered to it.
const CARRY_LOAD = 6;
const REPAIR_AT = 0.75;

function isSite(b) { return b.progress < 1; }
function crewMax(b) { const d = BUILDINGS[b.type]; return clamp(Math.ceil(d.w * d.h / 3), 1, 4); }
function siteCap(b) { return b.need > 0 ? Math.min(1, 0.08 + 0.92 * b.got / b.need) : 1; }
function initSite(b) {
  const cost = BUILDINGS[b.type].cost;
  b.owed = {}; b.need = 0; b.got = 0;
  for (const r in cost) if (r !== 'gold' && cost[r] > 0) { b.owed[r] = cost[r]; b.need += cost[r]; }
}
function wearRate(type) {
  const d = BUILDINGS[type], c = d.cost;
  if (type === 'keep' || type === 'campfire' || d.terrainPaint) return 0;
  if (type === 'wall' || type === 'tower' || type === 'roundtower' || type === 'gatehouse' || type === 'stairs') return 0.005;
  if (d.farm) return 0.009;
  if (c.stone && !c.wood) return 0.006;
  if (c.stone && c.wood) return 0.009;
  if (c.wood) return 0.015;
  return 0.008;
}
// How well a worn building still does its job
function condMult(b) { return !b || b.cond === undefined || b.cond >= 0.5 ? 1 : 0.4 + 1.2 * b.cond; }
function repairRes(b) {
  const c = BUILDINGS[b.type].cost; let best = null;
  for (const r in c) if (r !== 'gold' && (!best || c[r] > c[best])) best = r;
  return best;
}
function repairAmount(b) {
  const c = BUILDINGS[b.type].cost, r = repairRes(b);
  if (!r) return Math.max(5, Math.round((c.gold || 20) * 0.2 * (1 - b.cond)));
  return Math.max(1, Math.round(c[r] * 0.25 * (1 - b.cond)));
}
function masonCount() { let n = 0; for (const w of SIM.workers) if (w.mason && !w.leaving) n++; return n; }
// The keep keeps a few royal masons on hand; a missing one is replaced by an idle villager.
function ensureMasons() {
  if (!SIM.keep) return;
  const want = KEEP_TIERS[SIM.keep.tier || 0].masons;
  let have = masonCount();
  while (have < want) {
    const w = SIM.workers.find(q => !q.job && !q.leaving && !q.mason && !q.arriving);
    if (!w) break;
    cancelPlan(w); w.mason = true; have++;
  }
}
function crewCounts() { const m = new Map(); for (const q of SIM.workers) if (q.site) m.set(q.site, (m.get(q.site) || 0) + 1); return m; }
function sourceFor(res, x, y) {
  // any stockpile serves as the builders' yard; without one they draw from the keep
  let best = null, bd = 1e9;
  for (const s of storagesOf(RES[res].store)) { const d = BUILDINGS[s.type], dd = dist(x, y, s.x + d.w / 2, s.y + d.h / 2); if (dd < bd) { bd = dd; best = s; } }
  return best || SIM.keep;
}

// Pick the most useful job for a builder. Helpers (idle villagers) only build, never repair.
function planBuild(w, helper) {
  const crew = crewCounts();
  let best = null, bs = 1e9, kind = null;
  for (const b of SIM.buildings) {
    const d = BUILDINGS[b.type];
    if (d.terrainPaint) continue;
    if (isSite(b)) {
      if ((crew.get(b.id) || 0) >= crewMax(b)) continue;
      const waiting = b.need > 0 && b.got + (b.inbound || 0) >= b.need && b.progress >= siteCap(b) - 0.001 && b.got < b.need;
      if (waiting) continue;
      const sc = dist(w.x, w.y, b.x + d.w / 2, b.y + d.h / 2) - (b.priority ? 400 : 0) + (b.id % 7) * 0.01;
      if (sc < bs) { bs = sc; best = b; kind = 'build'; }
    } else if (!helper && b.cond !== undefined && b.cond < (b.repairNow ? 0.995 : SIM.settings.autoRepair ? REPAIR_AT : -1)) {
      if ((crew.get(b.id) || 0) >= 1 || (b.repairWaitT && SIM.t < b.repairWaitT)) continue;
      const sc = dist(w.x, w.y, b.x + d.w / 2, b.y + d.h / 2) + 25 - (b.repairNow ? 500 : 0) - (1 - b.cond) * 20;
      if (sc < bs) { bs = sc; best = b; kind = 'repair'; }
    }
  }
  if (!best) return null;
  return kind === 'build' ? planConstruction(w, best) : planRepair(w, best);
}
function planConstruction(w, b) {
  w.site = b.id;
  const owedRes = Object.keys(b.owed || {}).find(r => b.owed[r] > 0);
  if (!owedRes) return [{ t: 'goB', b: b.id }, { t: 'build', b: b.id }];
  // gather a load, topping it up with nearby small sites that need the same material (wall runs)
  const drops = [[b, Math.min(CARRY_LOAD, b.owed[owedRes])]];
  let load = drops[0][1];
  if (load < CARRY_LOAD) {
    const crew = crewCounts();
    const near = SIM.buildings.filter(o => o !== b && isSite(o) && o.owed && o.owed[owedRes] > 0 && !crew.get(o.id) && dist(o.x, o.y, b.x, b.y) < 6)
      .sort((p, q) => dist(p.x, p.y, b.x, b.y) - dist(q.x, q.y, b.x, b.y));
    for (const o of near) { if (load >= CARRY_LOAD) break; const k = Math.min(CARRY_LOAD - load, o.owed[owedRes]); drops.push([o, k]); load += k; }
  }
  // reserve the units so two builders never haul the same stones
  w.haul = drops.map(([o, k]) => { o.owed[owedRes] -= k; o.inbound = (o.inbound || 0) + k; return { sid: o.id, res: owedRes, k }; });
  const src = sourceFor(owedRes, w.x, w.y);
  const tasks = [{ t: 'goB', b: src.id }, { t: 'fn', f: (q) => { q.carry = { res: owedRes, amt: load, sym: true }; } }];
  // walk the drops in a sensible order: nearest-next from the source
  let cx = src.x, cy = src.y; const left = [...drops], order = [];
  while (left.length) { left.sort((p, q) => dist(p[0].x, p[0].y, cx, cy) - dist(q[0].x, q[0].y, cx, cy)); const n = left.shift(); order.push(n); cx = n[0].x; cy = n[0].y; }
  for (const [o, k] of order) {
    tasks.push({ t: 'goB', b: o.id });
    tasks.push({ t: 'fn', f: (q) => dropHaul(q, o.id) });
    tasks.push({ t: 'build', b: o.id, site: true });
  }
  return tasks;
}
function dropHaul(w, sid) {
  const i = (w.haul || []).findIndex(h => h.sid === sid); if (i < 0) return;
  const h = w.haul.splice(i, 1)[0], o = SIM.bmap.get(sid);
  if (o) { o.got += h.k; o.inbound = Math.max(0, (o.inbound || 0) - h.k); }
  if (w.carry) { w.carry.amt -= h.k; if (w.carry.amt <= 0) w.carry = null; }
  w.site = sid;
}
// Return reserved-but-undelivered materials to their sites (task cancelled, builder reassigned...)
function releaseHaul(w) {
  for (const h of w.haul || []) { const o = SIM.bmap.get(h.sid); if (o) { o.owed[h.res] = (o.owed[h.res] || 0) + h.k; o.inbound = Math.max(0, (o.inbound || 0) - h.k); } }
  w.haul = null;
  if (w.carry && w.carry.sym) w.carry = null;
  if (w.carry && w.carry.repair) { addStock(w.carry.res, w.carry.amt); w.carry = null; }
  w.site = 0;
}
function planRepair(w, b) {
  const res = repairRes(b), amt = repairAmount(b);
  if (!res) {
    if (SIM.gold < amt) { b.status = `Needs ${amt} gold for repairs`; b.repairWaitT = SIM.t + DAY_SECONDS; return null; }
    SIM.gold -= amt; w.site = b.id;
    return [{ t: 'goB', b: b.id }, { t: 'repair', b: b.id }];
  }
  if (stockAvail(res) < amt) { b.status = `Needs ${amt} ${RES[res].name.toLowerCase()} for repairs`; b.repairWaitT = SIM.t + DAY_SECONDS; notify(`Repairs are waiting for ${RES[res].name.toLowerCase()}.`, 'warn', 'repair-' + res); return null; }
  const src = nearestStorage(res, w.x, w.y, false) || sourceFor(res, w.x, w.y);
  w.site = b.id;
  return [
    { t: 'goB', b: src.id },
    { t: 'fn', f: (q) => { const got = removeStock(res, amt); if (got < 1) { cancelPlan(q); return; } q.carry = { res, amt: got, repair: true }; } },
    { t: 'goB', b: b.id },
    { t: 'fn', f: (q) => { q.carry = null; } },
    { t: 'repair', b: b.id },
  ];
}
function finishConstruction(b) {
  b.progress = 1; b.cond = 1; b.status = '';
  sound('built'); if (SIM.hooks.built) SIM.hooks.built(b);
}
function faceToward(w, b) {
  const d = BUILDINGS[b.type], tp = proj(b.x + d.w / 2, b.y + d.h / 2, 0), wp = proj(w.x, w.y, 0);
  w.face = tp[0] >= wp[0] ? 1 : -1;
}
// Construction and repair work, run from runTask
function runBuildTask(w, task, dt) {
  const b = SIM.bmap.get(task.b);
  if (!b) { cancelPlan(w); return false; }
  task.left = (task.left === undefined ? 7 : task.left) - dt;
  faceToward(w, b); w.anim = 'hammer';
  if (SIM.hooks.chip && rand() < dt * 2) { const d = BUILDINGS[b.type]; SIM.hooks.chip(b.x + rand() * d.w, b.y + rand() * d.h); }
  if (task.t === 'build') {
    if (b.progress >= 1) { w.anim = 'idle'; return true; }
    const d = BUILDINGS[b.type];
    const rate = 1.6 / (Math.max(1, d.buildTime) * crewMax(b));
    const cap = siteCap(b);
    if (b.progress < cap) b.progress = Math.min(cap, b.progress + dt * rate * prodMult());
    if (b.progress >= 0.9999) { finishConstruction(b); w.anim = 'idle'; return true; }
    if (b.progress >= cap - 0.0001) { b.status = 'Waiting for materials'; w.anim = 'idle'; return true; }
    b.status = 'Builders at work';
    return task.left <= 0;
  }
  // repair
  if (b.progress < 1) { w.anim = 'idle'; return true; }
  b.cond = Math.min(1, b.cond + dt * 0.1 * prodMult());
  b.status = 'Under repair';
  if (b.cond >= 1) { b.repairNow = false; b.status = ''; w.anim = 'idle'; return true; }
  return task.left <= 0;
}
function siteStatus(b) {
  const crew = crewCounts().get(b.id) || 0;
  if (crew) return b.progress >= siteCap(b) - 0.001 && b.got < b.need ? 'Builders are bringing materials' : 'Builders at work';
  if (b.need && b.got < b.need && !(b.inbound > 0)) return 'Waiting for builders to bring materials';
  return 'Waiting for builders';
}

// Monthly wear and the occasional storm
function wearMonth() {
  for (const b of SIM.buildings) {
    if (b.progress < 1 || b.cond === undefined) continue;
    const r = wearRate(b.type); if (!r) continue;
    const before = b.cond;
    b.cond = Math.max(0.05, b.cond - r * (0.7 + rand() * 0.6));
    if (before >= 0.4 && b.cond < 0.4) notify(`${BUILDINGS[b.type].name} is falling into disrepair.`, 'warn', 'disrepair');
  }
  ensureMasons();
}
function stormDamage() {
  const cands = SIM.buildings.filter(b => b.progress >= 1 && b.cond !== undefined && wearRate(b.type) > 0);
  const n = Math.min(cands.length, ri(4, 9));
  for (let k = 0; k < n; k++) { const b = cands.splice(ri(0, cands.length - 1), 1)[0]; b.cond = Math.max(0.1, b.cond - rr(0.18, 0.42)); }
  return n;
}
