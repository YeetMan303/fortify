'use strict';
// ================= Simulation =================
const SIM = {
  bmap: new Map(), buildings: [], workers: [], soldiers: [], nextId: 1, unpaidT: 0,
  t: 0, day: 0, dayT: 0, gold: 0, speed: 1, paused: false,
  policy: { ration: 2, tax: 1, hours: 1 },
  rep: { happiness: 62, fear: 5, loyalty: 60 }, popularity: 62,
  factors: [], cov: {}, prod: 1, stress: 0, leisure: 0, fearPenalty: 0,
  migT: 0, events: [], nextEventDay: 7, festival: 0, merchantBoost: 1,
  starving: false, variety: 0, foodAcc: 0, aleAcc: 0,
  settings: { creative: false, events: true, autoRepair: true },
  history: [], ledger: { taxIn: 0, eaten: 0, produced: {} }, lastMonth: null,
  keep: null, camp: null, notices: [], hooks: {},
  regrowT: 0, assignT: 0, covT: 0, compactT: 0, initialTrees: 0,
};
function notify(text, kind, key) {
  key = key || text;
  const now = SIM.t;
  SIM._nk = SIM._nk || {};
  if (SIM._nk[key] && now - SIM._nk[key] < 40) return;
  SIM._nk[key] = now;
  SIM.notices.push({ text, kind: kind || 'info', t: performance.now() });
  if (SIM.hooks.notice) SIM.hooks.notice(text, kind);
}
function sound(name) { if (SIM.hooks.sound) SIM.hooks.sound(name); }

// ---------- storage ----------
function isStorage(b) { return !!BUILDINGS[b.type].storage && b.progress >= 1; }
function storagesOf(kind) { return SIM.buildings.filter(b => isStorage(b) && BUILDINGS[b.type].storage.kind === kind); }
function usedSpace(b) { let s = 0; for (const k in b.inv) s += b.inv[k]; return s; }
function freeSpace(b) { return BUILDINGS[b.type].storage.cap - usedSpace(b) - b.resvIn; }
function availIn(b, res) { return (b.inv[res] || 0) - (b.resvOut[res] || 0); }
function stockAvail(res) {
  if (res === 'gold') return SIM.settings.creative ? 1e9 : SIM.gold;
  if (SIM.settings.creative && !RES[res].food) return 1e9;
  let s = (SIM.held && SIM.held[res]) || 0; for (const b of storagesOf(RES[res].store)) s += availIn(b, res); return s;
}
function stockTotal(res) { let s = (SIM.held && SIM.held[res]) || 0; for (const b of storagesOf(RES[res].store)) s += b.inv[res] || 0; return s; }
function removeStock(res, amt) {
  if (res === 'gold') { SIM.gold -= amt; return amt; }
  let need = amt;
  if (SIM.held && SIM.held[res] > 0) { const t = Math.min(need, SIM.held[res]); SIM.held[res] -= t; need -= t; }
  for (const b of storagesOf(RES[res].store)) {
    const take = Math.min(need, Math.max(0, availIn(b, res)));
    if (take > 0) { b.inv[res] -= take; need -= take; }
    if (need <= 0) break;
  }
  return amt - need;
}
function addStock(res, amt) {
  if (res === 'gold') { SIM.gold += amt; return amt; }
  let left = amt;
  for (const b of storagesOf(RES[res].store)) {
    const put = Math.min(left, Math.max(0, freeSpace(b)));
    if (put > 0) { b.inv[res] = (b.inv[res] || 0) + put; left -= put; }
    if (left <= 0) break;
  }
  return amt - left;
}
function canAfford(cost) {
  if (SIM.settings.creative) return true;
  for (const r in cost) if (stockAvail(r) < cost[r]) return false;
  return true;
}
function spend(cost) { if (SIM.settings.creative) return; for (const r in cost) removeStock(r, cost[r]); }

// ---------- population ----------
function population() { let n = 0; for (const w of SIM.workers) if (!w.leaving) n++; return n; }
function housingCap() {
  let c = 0;
  for (const b of SIM.buildings) { const d = BUILDINGS[b.type]; if (d.housing && b.progress >= 1) c += b.type === 'keep' ? KEEP_TIERS[b.tier || 0].housing : d.housing; }
  return c;
}
function makeWorker(x, y) {
  const w = {
    id: SIM.nextId++, x: x + 0.5, y: y + 0.5, path: [], tasks: [], job: 0, carry: null,
    anim: 'idle', t: rand() * 10, face: 1, moving: false, resv: [], leaving: false,
    skin: pick(SKIN), hair: pick(['#3a2614', '#5a3a1e', '#8a6a3a', '#2a1e14', '#a8783a', '#c8b898']),
    female: rand() < 0.45, wanderT: 0, fail: 0,
  };
  SIM.workers.push(w);
  return w;
}

// ---------- placement ----------
function footprintTiles(type, x, y) { const d = BUILDINGS[type]; const out = []; for (let j = 0; j < d.h; j++) for (let i = 0; i < d.w; i++) out.push([x + i, y + j]); return out; }
function needsGap(type) { return false; } // buildings may sit side by side
function plazaOf(k) { return { x0: k.x, x1: k.x + 9, y0: k.y + 10, y1: k.y + 15 }; }
function inPlaza(x, y) { const p = SIM.plaza; return p && x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1; }
function stairsDir(x, y) {
  const W_ = BUILDINGS.stairs.w;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const o = buildingAt(x + (dx > 0 ? W_ : dx), y + (dy > 0 ? W_ : dy)); if (o && o.type === 'wall') return dirBit(dx, dy); }
  return 0;
}
function canPlace(type, x, y) {
  const d = BUILDINGS[type];
  if (x < 1 || y < 1 || x + d.w > MAP - 1 || y + d.h > MAP - 1) return { ok: false, reason: 'Too close to the edge of the land' };
  let rock = 0, iron = 0, meadow = 0, n = d.w * d.h;
  for (const [tx, ty] of footprintTiles(type, x, y)) {
    const i = idx(tx, ty), t = W.terr[i];
    if (t === T.WATER) return { ok: false, reason: 'Cannot build on water' };
    if (W.occ[i]) return { ok: false, reason: 'Something is already built here' };
    if (t === T.ROCK) rock++; if (t === T.IRON) iron++; if (t === T.MEADOW || t === T.GRASS) meadow++; // farms take any grassland
    if (type === 'path' && t === T.PATH) return { ok: false, reason: 'Already a road' };
    if (type !== 'path' && inPlaza(tx, ty)) return { ok: false, reason: 'Keep the castle courtyard clear' };
  }
  if (needsGap(type)) {
    for (let j = y - 1; j <= y + d.h; j++) for (let i = x - 1; i <= x + d.w; i++) {
      if (i >= x && i < x + d.w && j >= y && j < y + d.h) continue;
      const o = buildingAt(i, j);
      if (o && needsGap(o.type) && !(d.farm && BUILDINGS[o.type].farm)) return { ok: false, reason: 'Leave a one-tile gap between buildings' };
    }
  }
  if (type === 'stairs' && !stairsDir(x, y)) return { ok: false, reason: 'Stairs must be built against a stone wall' };
  if (d.terrain === 'rock' && rock < Math.ceil(n * 0.55)) return { ok: false, reason: 'A quarry must sit on grey rock' };
  if (d.terrain === 'iron' && iron < Math.ceil(n * 0.75)) return { ok: false, reason: 'An iron mine must sit on red iron deposits' };
  if (d.terrain === 'shore') {
    let wet = false;
    for (let ty = y - 2; ty < y + d.h + 2 && !wet; ty++) for (let tx = x - 2; tx < x + d.w + 2; tx++) { if (tx >= 0 && ty >= 0 && tx < MAP && ty < MAP && W.terr[idx(tx, ty)] === T.WATER) { wet = true; break; } }
    if (!wet) return { ok: false, reason: 'A fishing hut must be built right beside a lake' };
  }
  if (d.terrain === 'meadow' && meadow < Math.ceil(n * 0.66)) return { ok: false, reason: 'Farms need grassland, not dirt, sand, rock or water' };
  if (!d.terrain && d.cat !== 'castle' && type !== 'path' && (rock + iron) > 0) return { ok: false, reason: 'Ground is too rocky' };
  if (!canAfford(d.cost)) {
    const miss = Object.keys(d.cost).filter(r => stockAvail(r) < d.cost[r]).map(r => (r === 'gold' ? 'gold' : RES[r].name.toLowerCase()));
    return { ok: false, reason: 'Not enough ' + miss.join(' and ') };
  }
  return { ok: true };
}
function placeBuilding(type, x, y, opts) {
  opts = opts || {};
  const d = BUILDINGS[type];
  if (!opts.force) { const c = canPlace(type, x, y); if (!c.ok) return null; spend(d.cost); }
  if (d.terrainPaint) {
    const i = idx(x, y); W.terr[i] = T.PATH; removeTree(x, y); W.rockDecor[i] = 0; markTerrainDirty(x, y); netPaint(x, y);
    return { path: true };
  }
  const b = {
    id: SIM.nextId++, type, x, y, progress: (opts.instant || SIM.settings.creative || d.buildTime <= 1) ? 1 : 0,
    workers: [], paused: false, inv: {}, resvOut: {}, resvIn: 0, growth: 0, ale: 0, status: '', priority: 0,
    cows: null, delivered: 0, tier: 0, dir: type === 'stairs' ? (stairsDir(x, y) || 2) : 0,
  };
  b.cond = 1;
  if (b.progress < 1) initSite(b); else { b.owed = {}; b.need = 0; b.got = 0; }
  SIM.buildings.push(b); SIM.bmap.set(b.id, b);
  // the first store of its kind receives the goods waiting in the keep
  if (d.storage && SIM.held) for (const r in SIM.held) if (SIM.held[r] > 0 && RES[r].store === d.storage.kind) { b.inv[r] = (b.inv[r] || 0) + SIM.held[r]; SIM.held[r] = 0; }
  for (const [tx, ty] of footprintTiles(type, x, y)) {
    const i = idx(tx, ty); W.occ[i] = b.id; removeTree(tx, ty);
    if (d.terrain !== 'rock' && d.terrain !== 'iron') W.rockDecor[i] = 0;
  }
  if (d.terrain === 'rock' || d.terrain === 'iron') for (const [tx, ty] of footprintTiles(type, x, y)) W.rockDecor[idx(tx, ty)] = 0;
  if (d.animals) b.cows = Array.from({ length: { cow: 3, pig: 4, sheep: 5 }[d.animals] || 3 }, () => ({ k: d.animals, x: x + 1 + rand() * 3, y: y + 1 + rand() * 3, tx: 0, ty: 0, t: rand() * 5, f: 1, moving: false }));
  // workers standing inside a new solid building step out
  for (const w of SIM.workers) { if (!walkable(Math.floor(w.x), Math.floor(w.y))) { w.path = []; if (w.tasks[0]) w.tasks[0].started = false; } }
  return b;
}
function demolish(b, silent) {
  const d = BUILDINGS[b.type];
  if (b.foreign || b.type === 'keep' || b.type === 'campfire') return false;
  for (const wid of [...b.workers]) { const w = SIM.workers.find(q => q.id === wid); if (w) unassign(w); }
  // storages: move goods elsewhere if possible
  if (d.storage) {
    SIM.buildings.splice(SIM.buildings.indexOf(b), 1);
    for (const r in b.inv) if (b.inv[r] > 0) addStock(r, b.inv[r]);
    SIM.buildings.push(b);
  }
  // refund half of the materials (none for unfinished buildings: full refund)
  const frac = b.progress < 1 ? 1 : 0.5;
  if (!SIM.settings.creative) for (const r in d.cost) { const amt = Math.floor(d.cost[r] * frac); if (amt > 0) addStock(r, amt); }
  for (const [tx, ty] of footprintTiles(b.type, b.x, b.y)) if (W.occ[idx(tx, ty)] === b.id) W.occ[idx(tx, ty)] = 0;
  SIM.buildings.splice(SIM.buildings.indexOf(b), 1); SIM.bmap.delete(b.id);
  // any worker heading for it will re-plan
  for (const w of SIM.workers) if (w.tasks.some(t => t.b === b.id || t.sid === b.id)) cancelPlan(w);
  if (!silent) sound('demolish');
  return true;
}
function setPaused(b, p) {
  b.paused = p;
  if (p) for (const wid of [...b.workers]) { const w = SIM.workers.find(q => q.id === wid); if (w) unassign(w); }
}

// ---------- jobs ----------
function releaseResv(w) {
  for (const r of w.resv) {
    if (r.tree) { if (r.tree.resv === w.id) r.tree.resv = 0; continue; }
    const s = SIM.bmap.get(r.sid); if (!s) continue;
    if (r.kind === 'out') s.resvOut[r.res] = Math.max(0, (s.resvOut[r.res] || 0) - r.amt);
    else s.resvIn = Math.max(0, s.resvIn - r.amt);
  }
  w.resv = [];
}
function cancelPlan(w) { releaseResv(w); releaseHaul(w); w.tasks = []; w.path = []; w.moving = false; w.anim = 'idle'; }
const TRADES = { poleturner: 'Pole Turner', fletcher: 'Fletcher', blacksmith: 'Blacksmith', woodcutter: 'Woodcutter', quarry: 'Stonecutter', ironmine: 'Miner', orchard: 'Apple Farmer', peachorchard: 'Peach Farmer', piekitchen: 'Pie Baker', veggarden: 'Gardener', apiary: 'Beekeeper', herbgarden: 'Herbalist', pigfarm: 'Swineherd', sheepfarm: 'Shepherd', fishinghut: 'Fisherman', ciderpress: 'Cider Maker', butcher: 'Butcher', feasthall: 'Cook', potter: 'Potter', candlemaker: 'Chandler', tannery: 'Tanner', weaver: 'Weaver', tailor: 'Tailor', tradingpost: 'Merchant', healer: 'Healer', dairy: 'Dairy Farmer', wheatfarm: 'Wheat Farmer', hopfarm: 'Hop Farmer', mill: 'Miller', bakery: 'Baker', brewery: 'Brewer', inn: 'Innkeeper', chapel: 'Priest', church: 'Priest', cathedral: 'Priest', guardpost: 'Watchman', lodge: 'Mason', market: 'Trader' };
function assign(w, b) {
  cancelPlan(w); w.job = b.id; b.workers.push(w.id);
  // he walks over from the fire in his own clothes and changes into his work garb on arrival
  if (!SIM.loading) { w.dressed = false; w.anim = 'idle'; }
}
function unassign(w) {
  const b = SIM.bmap.get(w.job);
  if (b) b.workers = b.workers.filter(id => id !== w.id);
  w.job = 0; cancelPlan(w);
}
function jobType(w) { const b = SIM.bmap.get(w.job); return b ? b.type : 'idle'; }

function assignJobs() {
  const vac = [];
  for (const b of SIM.buildings) {
    const d = BUILDINGS[b.type];
    if (!d.workers || b.progress < 1 || b.paused) continue;
    if (b.workers.length < d.workers) vac.push(b);
  }
  if (!vac.length) return;
  vac.sort((a, b) => (b.priority - a.priority) || (a.id - b.id));
  const idle = SIM.workers.filter(w => !w.job && !w.leaving && !w.mason);
  for (const b of vac) {
    const d = BUILDINGS[b.type];
    while (b.workers.length < d.workers && idle.length) {
      let best = 0, bd = 1e9;
      for (let k = 0; k < idle.length; k++) { const dd = dist(idle[k].x, idle[k].y, b.x, b.y); if (dd < bd) { bd = dd; best = k; } }
      const w = idle.splice(best, 1)[0];
      assign(w, b);
    }
    if (b.workers.length < d.workers) b.status = 'Waiting for a worker';
  }
}

function findTree(b, w) {
  const d = BUILDINGS[b.type], cx = b.x + d.w / 2, cy = b.y + d.h / 2, R = d.job.radius;
  let best = null, bd = 1e9;
  for (const t of W.trees) {
    if (t.dead || t.stump || t.resv || t.grow < 1) continue;
    const dd = Math.abs(t.x - cx) + Math.abs(t.y - cy);
    if (dd > R * 1.4) continue;
    const e = dist(t.x, t.y, cx, cy);
    if (e < R && e < bd) { bd = e; best = t; }
  }
  return best;
}
function nearestStorage(res, x, y, needSpace, amt) {
  const kind = RES[res].store;
  let best = null, bd = 1e9;
  for (const s of storagesOf(kind)) {
    if (needSpace ? freeSpace(s) < 1 : availIn(s, res) < 1) continue;
    const d = BUILDINGS[s.type];
    const dd = dist(x, y, s.x + d.w / 2, s.y + d.h / 2);
    if (dd < bd) { bd = dd; best = s; }
  }
  return best;
}
function randInside(b) {
  const d = BUILDINGS[b.type];
  for (let k = 0; k < 10; k++) {
    const x = b.x + ri(0, d.w - 1), y = b.y + ri(0, d.h - 1);
    if (walkable(x, y)) return [x, y];
  }
  return null;
}
function prodMult() { return SIM.prod; }
function farmMult() { let m = 1; for (const e of SIM.events) { const ev = EVENTS.find(q => q.id === e.id); if (ev && ev.farm) m *= ev.farm; } return m; }

function planJob(w, b) {
  const d = BUILDINGS[b.type], j = d.job;
  if (w.carry) return [{ t: 'deliver' }];
  switch (j.kind) {
    case 'tree': {
      const tree = findTree(b, w);
      if (!tree) { b.status = 'No trees within reach'; return [{ t: 'goB', b: b.id }, { t: 'wait', dur: 4 }]; }
      tree.resv = w.id; w.resv.push({ tree });
      b.status = 'Felling trees';
      return [
        { t: 'goT', x: tree.x, y: tree.y, tree },
        { t: 'chop', tree, dur: j.chop },
        { t: 'goB', b: b.id },
        { t: 'work', dur: j.work, anim: 'hammer', b: b.id, done: (w) => { w.carry = { res: 'wood', amt: j.amt }; } },
        { t: 'deliver' },
      ];
    }
    case 'extract':
      b.status = 'Working';
      return [
        { t: 'goB', b: b.id },
        { t: 'work', dur: j.work, anim: j.anim || 'dig', b: b.id, done: (w) => { w.carry = { res: j.out, amt: j.amt }; } },
        { t: 'deliver' },
      ];
    case 'farm': {
      const tile = randInside(b) || [b.x + 1, b.y + 1];
      if (b.growth >= 1) {
        b.status = 'Harvesting';
        return [
          { t: 'goB', b: b.id, inside: true, tile },
          { t: 'work', dur: 3.5, anim: 'harvest', b: b.id, done: (w) => { w.carry = { res: j.out, amt: j.amt }; b.growth = 0; } },
          { t: 'deliver' },
        ];
      }
      b.status = ({ dairy: 'Tending the herd', pigfarm: 'Feeding the pigs', sheepfarm: 'Minding the flock', apiary: 'Tending the hives', orchard: 'Tending the trees', peachorchard: 'Tending the trees' })[b.type] || 'Tending the crop';
      return [
        { t: 'goB', b: b.id, inside: true, tile },
        { t: 'work', dur: 3.5, anim: 'tend', b: b.id, done: () => { b.growth = Math.min(1, b.growth + 3.5 / j.grow * farmMult()); } },
      ];
    }
    case 'process':
      return [
        { t: 'fetch', res: j.in, amt: j.inAmt, b: b.id },
        { t: 'goB', b: b.id },
        { t: 'work', dur: j.work, anim: b.type === 'mill' ? 'idle' : 'hammer', b: b.id, start: () => { w.carry = null; b.status = 'Working'; }, done: (w) => { w.carry = { res: j.out, amt: j.amt }; if (j.extra) for (const r in j.extra) addStock(r, j.extra[r]); } },
        { t: 'deliver' },
      ];
    case 'pie': {
      // bakes whichever pie the town has fewer of, from the fruit on hand
      const opts = ['apples', 'peaches'].filter(r => stockAvail(r) >= j.fruitAmt);
      if (!opts.length) { b.status = 'Waiting for apples or peaches'; return [{ t: 'goB', b: b.id }, { t: 'wait', dur: 4, anim: 'idle' }]; }
      opts.sort((a, c) => stockTotal(PIE_OF[a]) - stockTotal(PIE_OF[c]));
      const fruit = opts[0], pie = PIE_OF[fruit];
      if ((b.flour || 0) < j.flour) return [
        { t: 'fetch', res: 'flour', amt: j.flour, b: b.id },
        { t: 'goB', b: b.id },
        { t: 'fn', f: (w) => { if (w.carry && w.carry.res === 'flour') { b.flour = (b.flour || 0) + w.carry.amt; w.carry = null; } } },
      ];
      return [
        { t: 'fetch', res: fruit, amt: j.fruitAmt, b: b.id },
        { t: 'goB', b: b.id },
        { t: 'work', dur: j.work, anim: 'hammer', b: b.id, start: () => { w.carry = null; b.status = 'Baking ' + RES[pie].name.toLowerCase(); }, done: (w) => { b.flour = Math.max(0, (b.flour || 0) - j.flour); w.carry = { res: pie, amt: j.amt }; } },
        { t: 'deliver' },
      ];
    }
    case 'inn': {
      // inns, feast halls and healers keep a store (b.ale) of whatever they serve
      const fills = d.fills || ['ale'], what = d.feast ? 'feasts' : d.heals ? 'remedies' : 'drink';
      if (b.ale < 10) {
        const have = fills.filter(r => stockAvail(r) >= 1).sort((a, c) => stockAvail(c) - stockAvail(a));
        if (have.length) return [
          { t: 'fetch', res: have[0], amt: 4, b: b.id },
          { t: 'goB', b: b.id },
          { t: 'fn', f: (w) => { if (w.carry && fills.includes(w.carry.res)) { b.ale += w.carry.amt; w.carry = null; } } },
        ];
        if (b.ale <= 0.05) { b.status = 'Waiting for ' + fills.map(r => RES[r].name.toLowerCase()).join(' or '); return [{ t: 'goB', b: b.id }, { t: 'wait', dur: 4, anim: 'idle' }]; }
      }
      b.status = d.feast ? 'Laying the tables' : d.heals ? 'Tending the sick' : 'Serving drink';
      if (d.heals && rand() < 0.4) {
        const houses = SIM.buildings.filter(h => BUILDINGS[h.type].housing && h.progress >= 1 && h.type !== 'keep');
        if (houses.length) return [{ t: 'goB', b: pick(houses).id }, { t: 'wait', dur: 2.5, anim: 'idle' }, { t: 'goB', b: b.id }];
      }
      return [{ t: 'goB', b: b.id }, { t: 'work', dur: 5, anim: 'idle', b: b.id }];
    }
    case 'fish': {
      // walk to the water's edge, cast a line, bring the catch home
      const spot = shoreSpot(b);
      b.status = 'Fishing';
      return [
        spot ? { t: 'goT', x: spot[0], y: spot[1] } : { t: 'goB', b: b.id },
        { t: 'wait', dur: j.work, anim: 'idle' },
        { t: 'fn', f: (w) => { w.carry = { res: j.out, amt: j.amt }; } },
        { t: 'deliver' },
      ];
    }
    case 'sell': {
      let best = null, bs = 3;
      for (const r in TRADE_GOODS) { const spare = stockAvail(r) - TRADE_GOODS[r]; if (spare > bs) { bs = spare; best = r; } }
      if (!best || SIM.settings.creative) { b.status = 'Nothing spare to sell'; return [{ t: 'goB', b: b.id }, { t: 'wait', dur: 5, anim: 'idle' }]; }
      const amt = Math.min(8, Math.floor(bs));
      return [
        { t: 'fetch', res: best, amt, b: b.id },
        { t: 'goB', b: b.id },
        { t: 'work', dur: 3, anim: 'idle', b: b.id, start: () => { b.status = 'Selling ' + RES[best].name.toLowerCase(); }, done: (w) => {
          if (w.carry && w.carry.res === best) { const g = marketPrice(best, true) * w.carry.amt; SIM.gold += g; if (SIM.ledger) SIM.ledger.tradeIn = (SIM.ledger.tradeIn || 0) + g; w.carry = null; }
        } },
      ];
    }
    case 'priest': {
      b.status = 'Holding services';
      const houses = SIM.buildings.filter(h => BUILDINGS[h.type].housing && h.progress >= 1 && h.type !== 'keep');
      if (houses.length && rand() < 0.35) {
        const h = pick(houses);
        return [{ t: 'goB', b: h.id }, { t: 'wait', dur: 2.5, anim: 'preach' }, { t: 'goB', b: b.id }];
      }
      return [{ t: 'goB', b: b.id }, { t: 'work', dur: 6, anim: 'preach', b: b.id }];
    }
    case 'build': {
      const p = planBuild(w);
      if (p) { b.status = 'Masons at work'; return p; }
      b.status = 'No building work to do';
      return [{ t: 'goB', b: b.id }, { t: 'wait', dur: 3 }];
    }
    case 'guard': {
      b.status = 'On patrol';
      for (let k = 0; k < 8; k++) {
        const x = b.x + ri(-9, 9), y = b.y + ri(-9, 9);
        if (walkable(x, y)) return [{ t: 'goT', x, y }, { t: 'wait', dur: 2 + rand() * 2 }];
      }
      return [{ t: 'wait', dur: 2 }];
    }
  }
  return [{ t: 'wait', dur: 2 }];
}
// Villagers without work stand in a ring around the gathering fire, warming their hands,
// and are sent straight from there when a building needs hands.
function shoreSpot(b) {
  const d = BUILDINGS[b.type];
  if (b.shore && walkable(b.shore[0], b.shore[1])) return b.shore;
  let best = null, bd = 1e9;
  for (let ty = b.y - 4; ty < b.y + d.h + 4; ty++) for (let tx = b.x - 4; tx < b.x + d.w + 4; tx++) {
    if (tx < 1 || ty < 1 || tx >= MAP - 1 || ty >= MAP - 1 || !walkable(tx, ty) || W.terr[idx(tx, ty)] === T.WATER) continue;
    const wet = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => W.terr[idx(tx + dx, ty + dy)] === T.WATER);
    if (!wet) continue;
    const e = dist(tx, ty, b.x + d.w / 2, b.y + d.h / 2) + rand() * 1.5;
    if (e < bd) { bd = e; best = [tx, ty]; }
  }
  b.shore = best; return best;
}
function fireSlot(w) {
  const c = SIM.camp;
  const ring = SIM.workers.filter(q => !q.job && !q.leaving && !q.mason && !q.carry).sort((a, b) => a.id - b.id);
  const k = Math.max(0, ring.indexOf(w)), per = 10, row = Math.floor(k / per);
  const n = Math.max(1, Math.min(per, ring.length - row * per));
  const a = (k % per) / n * Math.PI * 2 + row * 0.35, r = 2.3 + row * 1.1;
  return [c.x + 1 + Math.cos(a) * r, c.y + 1 + Math.sin(a) * r];
}
function planIdle(w) {
  if (w.carry) return [{ t: 'deliver' }];
  if (w.leaving) return [{ t: 'goT', x: W.entry.x, y: W.entry.y, adj: true }, { t: 'fn', f: (w) => { w.gone = true; } }];
  const c = SIM.camp;
  if (!c) return [{ t: 'wait', dur: 2 }];
  w.arriving = false;
  const [fx, fy] = fireSlot(w), d = dist(w.x, w.y, fx, fy);
  if (d > 4) return [{ t: 'goT', x: Math.floor(fx), y: Math.floor(fy), adj: true }, { t: 'step', x: fx, y: fy }];
  if (d > 0.06) return [{ t: 'step', x: fx, y: fy }];
  return [{ t: 'wait', dur: 3 + rand() * 5, anim: rand() < 0.3 ? 'sit' : 'warm', faceTo: [c.x + 1, c.y + 1] }];
}
// where newcomers appear: on the road a short walk from the fire (the map is large)
function spawnPoint() {
  const c = SIM.camp || SIM.keep;
  if (!c) return [W.entry.x, W.entry.y];
  const a = Math.atan2(W.entry.y - c.y, W.entry.x - c.x);
  for (let r = 12; r > 3; r--) { const x = Math.round(c.x + Math.cos(a) * r), y = Math.round(c.y + Math.sin(a) * r); if (inMap(x, y) && walkable(x, y)) return [x, y]; }
  return [c.x + 2, c.y + 2];
}

function failTask(w, why) {
  const b = SIM.bmap.get(w.job);
  if (b && why) b.status = why;
  cancelPlan(w);
  w.fail++;
  w.tasks = [{ t: 'wait', dur: Math.min(6, 1.5 + w.fail) }];
}

function runTask(w, task, dt) {
  switch (task.t) {
    case 'goB': case 'goT': {
      if (!task.started) {
        task.started = true;
        const sx = Math.floor(w.x), sy = Math.floor(w.y);
        let path;
        if (task.t === 'goB') {
          const b = SIM.bmap.get(task.b); if (!b) { cancelPlan(w); return false; }
          if (task.tile) path = pathToTile(sx, sy, task.tile[0], task.tile[1], false);
          else path = pathToBuilding(sx, sy, b, task.inside);
          if (!path) { failTask(w, 'Cannot reach ' + BUILDINGS[b.type].name.toLowerCase()); return false; }
        } else {
          path = pathToTile(sx, sy, task.x, task.y, !!task.adj);
          if (!path) {
            if (task.tree) { failTask(w, 'Cannot reach the trees'); return false; }
            if (w.leaving) { w.gone = true; return true; }
            failTask(w, null); return false;
          }
        }
        w.path = path; w.fail = 0;
      }
      return w.path.length === 0;
    }
    case 'step': { // short straight walk to an exact spot (no pathfinding)
      const dx = task.x - w.x, dy = task.y - w.y, d = Math.sqrt(dx * dx + dy * dy), st = 1.1 * dt;
      w.moving = true; w.anim = 'walk'; if (Math.abs(dx - dy) > 0.01) w.face = dx - dy > 0 ? 1 : -1;
      if (d <= st) { w.x = task.x; w.y = task.y; w.moving = false; return true; }
      w.x += dx / d * st; w.y += dy / d * st; return false;
    }
    case 'wait':
      if (task.faceTo && !task.faced) { task.faced = true; const fx = task.faceTo[0] - w.x, fy = task.faceTo[1] - w.y; w.face = fx - fy >= 0 ? 1 : -1; }
      w.moving = false;
      w.anim = task.anim || 'idle';
      task.left = (task.left === undefined ? task.dur : task.left) - dt;
      return task.left <= 0;
    case 'work': {
      if (!task.begun) { task.begun = true; if (task.start) task.start(w); }
      w.anim = task.anim || 'idle';
      const b = task.b ? SIM.bmap.get(task.b) : null;
      if (task.b && !b) { cancelPlan(w); return false; }
      task.left = (task.left === undefined ? task.dur : task.left) - dt * prodMult() * condMult(b);
      if (task.left <= 0) { if (task.done) task.done(w); w.anim = 'idle'; return true; }
      return false;
    }
    case 'chop': {
      const tr = task.tree;
      if (tr.dead || tr.stump) { cancelPlan(w); return false; }
      w.anim = 'chop';
      const tp = proj(tr.x + 0.5, tr.y + 0.5, 0), wp = proj(w.x, w.y, 0); w.face = tp[0] >= wp[0] ? 1 : -1;
      task.left = (task.left === undefined ? task.dur : task.left) - dt * prodMult();
      if (SIM.hooks.chip && rand() < dt * 3) SIM.hooks.chip(tr.x + 0.5, tr.y + 0.5);
      if (task.left <= 0) {
        tr.stump = 40; tr.resv = 0; netCut(tr.x, tr.y, 1); w.resv = w.resv.filter(r => r.tree !== tr);
        w.carry = { res: 'wood', amt: 0 };
        sound('tree');
        return true;
      }
      return false;
    }
    case 'fetch': {
      const src = nearestStorage(task.res, w.x, w.y, false);
      const b = SIM.bmap.get(task.b);
      if (!src) {
        if (b) b.status = 'Waiting for ' + RES[task.res].name.toLowerCase();
        w.tasks = [{ t: 'goB', b: task.b }, { t: 'wait', dur: 3, anim: 'idle' }];
        return false;
      }
      const amt = Math.min(task.amt, Math.floor(availIn(src, task.res)));
      if (amt < 1) return false;
      src.resvOut[task.res] = (src.resvOut[task.res] || 0) + amt;
      const r = { sid: src.id, kind: 'out', res: task.res, amt }; w.resv.push(r);
      if (b) b.status = 'Fetching ' + RES[task.res].name.toLowerCase();
      w.tasks.splice(1, 0, { t: 'goB', b: src.id }, { t: 'take', sid: src.id, res: task.res, amt, r });
      return true;
    }
    case 'take': {
      const s = SIM.bmap.get(task.sid); if (!s) { cancelPlan(w); return false; }
      const got = Math.min(task.amt, s.inv[task.res] || 0);
      s.inv[task.res] = (s.inv[task.res] || 0) - got;
      s.resvOut[task.res] = Math.max(0, (s.resvOut[task.res] || 0) - task.amt);
      w.resv = w.resv.filter(r => r !== task.r);
      w.carry = got > 0 ? { res: task.res, amt: got } : null;
      if (!w.carry) { cancelPlan(w); return false; }
      return true;
    }
    case 'deliver': {
      if (!w.carry || w.carry.amt <= 0) { w.carry = null; return true; }
      const dst = nearestStorage(w.carry.res, w.x, w.y, true);
      const b = SIM.bmap.get(w.job);
      if (!dst) {
        const kind = RES[w.carry.res].store;
        if (b) b.status = storagesOf(kind).length ? (kind === 'granary' ? 'Granary full' : 'Stockpile full') : ('No ' + kind + ' to deliver to');
        const Kind = kind === 'granary' ? 'Granary' : 'Stockpile';
        if (storagesOf(kind).length) notify(Kind + ' is full! Build another.', 'warn', 'full-' + kind);
        else notify('You have no ' + kind + '! Build one so goods can be stored.', 'bad', 'none-' + kind);
        w.tasks.splice(1, 0, { t: 'wait', dur: 3 }, { t: 'deliver' });
        return true;
      }
      const amt = Math.min(w.carry.amt, Math.floor(freeSpace(dst)));
      dst.resvIn += amt;
      const r = { sid: dst.id, kind: 'in', res: w.carry.res, amt }; w.resv.push(r);
      w.tasks.splice(1, 0, { t: 'goB', b: dst.id }, { t: 'give', sid: dst.id, amt, r });
      return true;
    }
    case 'give': {
      const s = SIM.bmap.get(task.sid); if (!s || !w.carry) { cancelPlan(w); return false; }
      s.resvIn = Math.max(0, s.resvIn - task.amt);
      w.resv = w.resv.filter(r => r !== task.r);
      const put = Math.min(task.amt, w.carry.amt);
      s.inv[w.carry.res] = (s.inv[w.carry.res] || 0) + put;
      SIM.ledger.produced[w.carry.res] = (SIM.ledger.produced[w.carry.res] || 0) + put;
      const b = SIM.bmap.get(w.job); if (b) b.delivered += put;
      w.carry.amt -= put;
      if (w.carry.amt <= 0) w.carry = null; else w.tasks.splice(1, 0, { t: 'deliver' });
      // a small chance to take some leisure before returning to work
      if (w.job && rand() < SIM.leisure) {
        const fun = SIM.buildings.filter(f => BUILDINGS[f.type].leisure && f.progress >= 1);
        if (fun.length) { const f = pick(fun); w.tasks.splice(1, 0, { t: 'goB', b: f.id }, { t: 'wait', dur: 3, anim: 'idle', leisure: true }); }
      }
      return true;
    }
    case 'fn': task.f(w); return true;
    case 'build': case 'repair': return runBuildTask(w, task, dt);
  }
  return true;
}

function updateWorker(w, dt) {
  w.t += dt;
  if (w.job && w.dressed === false) {
    const b = SIM.bmap.get(w.job), d = b && BUILDINGS[b.type];
    if (!b || dist(w.x, w.y, b.x + d.w / 2, b.y + d.h / 2) < Math.max(d.w, d.h) / 2 + 1.6) { w.dressed = true; w.dressT = SIM.t; if (b) w.dressAs = TRADES[b.type] || d.name; }
  }
  if (w.path.length) {
    const [nx, ny] = w.path[0];
    if (!passCost(nx, ny) && w.path.length > 1) { w.path = []; if (w.tasks[0]) w.tasks[0].started = false; return; }
    const tx = nx + 0.5, ty = ny + 0.5;
    const dx = tx - w.x, dy = ty - w.y, d = Math.sqrt(dx * dx + dy * dy);
    const ci = idx(clamp(Math.floor(w.x), 0, MAP - 1), clamp(Math.floor(w.y), 0, MAP - 1));
    let sp = 1.75 * (W.terr[ci] === T.PATH ? 1.6 : 1) * (w.carry && w.carry.amt > 2 ? 0.9 : 1);
    const step = sp * dt;
    w.moving = true; w.anim = 'walk';
    const sdx = (dx - dy), if0 = Math.abs(sdx) > 0.01; if (if0) w.face = sdx > 0 ? 1 : -1;
    if (d <= step) { w.x = tx; w.y = ty; w.path.shift(); }
    else { w.x += dx / d * step; w.y += dy / d * step; }
    return;
  }
  w.moving = false;
  if (!w.tasks.length) {
    if (w.haul && w.haul.length) releaseHaul(w);
    w.site = 0;
    const b = w.job ? SIM.bmap.get(w.job) : null;
    if (w.job && !b) w.job = 0;
    w.tasks = b ? planJob(w, b) : (w.mason && !w.carry && !w.leaving && planBuild(w)) || planIdle(w);
  }
  const task = w.tasks[0];
  if (!task) return;
  if (runTask(w, task, dt)) {
    if (w.tasks[0] === task) w.tasks.shift();
  }
}

// ---------- governance ----------
function computeCoverage() {
  const pop = Math.max(1, population());
  let faith = 0, ale = 0, decor = 0, health = 0, safety = 0, fort = 0, fear = 0, prestige = 0, feast = 0;
  const lit = stockAvail('candles') >= 1 && !SIM.settings.creative ? 1.3 : 1;
  for (const b of SIM.buildings) {
    if (b.progress < 1) continue;
    const d = BUILDINGS[b.type];
    if (b.type === 'keep') { const kt = KEEP_TIERS[b.tier || 0]; fort += kt.fort; prestige += kt.prestige; continue; }
    const staffed = !d.workers || b.workers.length > 0, cm = condMult(b);
    if (d.faith && staffed) faith += d.faith * (b.workers.length / d.workers) * cm * lit;
    if (d.serves && staffed && b.ale > 0.05) ale += d.serves * cm;
    if (d.feast && staffed && b.ale > 0.05) feast += d.feast * cm;
    if (d.heals && staffed && b.ale > 0.05) health += d.heals * cm;
    if (d.amenity) decor += d.amenity * cm;
    if (d.health) health += d.health * cm;
    if (d.safety && staffed) safety += d.safety * cm;
    if (d.fort) fort += d.fort * cm;
    if (d.fear && (staffed || !d.workers)) fear += d.fear;
    if (d.prestige) prestige += d.prestige;
  }
  for (const s of SIM.soldiers) safety += SOLDIER_TYPES[s.kind].safety * (s.L ? 1.5 : 1);
  const C = SIM.cov;
  C.faith = Math.min(1, faith / pop); C.ale = Math.min(1, ale / pop);
  C.decor = Math.min(1, decor / (pop * 0.35)); C.health = Math.min(1, health / pop);
  C.guard = Math.min(1, safety / pop); C.fort = Math.min(1, fort / (pop * 0.25 + 4));
  C.fear = fear / (pop * 0.3 + 3); C.prestige = prestige; C.feast = Math.min(1, feast / pop); C.feastCap = feast; C.lit = lit > 1;
  C.clothed = SIM.clothed || 0;
  C.faithCap = faith; C.aleCap = ale; C.decorPts = decor; C.healthCap = health; C.fearPts = fear;
}
function computeReputation(dt) {
  const P = SIM.policy, C = SIM.cov;
  const pop = population(), cap = housingCap();
  const ration = POLICY.ration[P.ration], tax = POLICY.tax[P.tax], hours = POLICY.hours[P.hours];
  const foodScore = (SIM.starving || ration.eat === 0) ? 0 : Math.min(100, ration.score + Math.max(0, SIM.variety - 1) * 8);
  const spare = cap - pop;
  const housingScore = spare <= 0 ? 50 : 70 + Math.min(30, spare / Math.max(1, pop) * 60);
  // Expectations rise as the settlement grows: a hamlet is content without a church, a town is not.
  const expect = clamp(55 - pop * 0.6, 15, 55);
  const svc = (base, cov) => base + (100 - base) * cov;
  const amenScore = svc(expect, 0.5 * C.ale + 0.5 * C.decor);
  const faithScore = svc(expect, C.faith);
  let healthScore = svc(clamp(65 - pop * 0.5, 30, 65), C.health);
  if (SIM.events.some(e => e.id === 'fever')) healthScore -= 30 * (1 - C.health);
  const safetyScore = 30 + 35 * C.guard + 35 * C.fort;
  const F = [
    { name: 'Food', w: 0.30, s: foodScore, tip: SIM.starving ? 'The granary is empty: people are starving!' : `${ration.name} rations, ${SIM.variety} kind${SIM.variety === 1 ? '' : 's'} of food` },
    { name: 'Taxes', w: 0.15, s: tax.score, tip: `${tax.name} tax` },
    { name: 'Housing', w: 0.10, s: housingScore, tip: spare <= 0 ? 'Homes are full' : `${spare} free beds` },
    { name: 'Ale & delights', w: 0.15, s: amenScore, tip: `Inns serve ${Math.round(C.ale * 100)}%, gardens & statues ${Math.round(C.decor * 100)}%` },
    { name: 'Faith', w: 0.10, s: faithScore, tip: `Clergy reach ${Math.round(C.faith * 100)}% of people` },
    { name: 'Health', w: 0.10, s: healthScore, tip: `Clean water for ${Math.round(C.health * 100)}%` },
    { name: 'Safety', w: 0.10, s: safetyScore, tip: `Watchmen ${Math.round(C.guard * 100)}%, fortifications ${Math.round(C.fort * 100)}%` },
  ];
  let target = 0;
  for (const f of F) { f.c = f.w * f.s; target += f.c; }
  const hoursMod = (hours.score - 62) * 0.25;
  F.push({ name: 'Working hours', w: 0, s: hours.score, c: hoursMod, tip: hours.name, mod: true });
  const fearPen = Math.max(0, SIM.rep.fear - 35) * 0.32;
  F.push({ name: 'Fear', w: 0, s: 0, c: -fearPen, tip: 'Fear above 35 weighs on hearts', mod: true });
  let evB = 0;
  for (const e of SIM.events) { const ev = EVENTS.find(q => q.id === e.id); if (ev && ev.happy) evB += ev.happy; }
  if (SIM.festival > 0) evB += 12;
  if (C.feast > 0) F.push({ name: 'Feasts', w: 0, s: 0, c: 10 * C.feast, tip: `Feast halls fill ${Math.round(C.feast * 100)}% of bellies`, mod: true });
  if (C.clothed > 0) F.push({ name: 'Fine clothes', w: 0, s: 0, c: 6 * C.clothed, tip: 'The tailors keep your people well dressed', mod: true });
  if (evB) F.push({ name: 'Events', w: 0, s: 0, c: evB, tip: 'Festivals and happenings', mod: true });
  target = clamp(target + hoursMod - fearPen + evB + 10 * (C.feast || 0) + 6 * (C.clothed || 0), 0, 100);
  SIM.factors = F; SIM.happyTarget = target;
  const k = (days) => 1 - Math.exp(-dt / (DAY_SECONDS * days));
  const R = SIM.rep;
  R.happiness += (target - R.happiness) * k(1.2);
  const fearTarget = clamp(4 + Math.min(62, C.fear * 55) + hours.fear + Math.max(0, P.tax - 3) * 6, 0, 100);
  SIM.fearTarget = fearTarget;
  R.fear += (fearTarget - R.fear) * k(1.5);
  SIM.stress = clamp(hours.stress + Math.max(0, R.fear - 50) * 0.5, 0, 100);
  const loyTarget = clamp(R.happiness * 0.85 + 15 - Math.max(0, R.fear - 45) * 0.8 - SIM.stress * 0.15 + (SIM.festival > 0 ? 6 : 0) + Math.min(8, C.prestige * 0.8), 0, 100);
  SIM.loyTarget = loyTarget;
  R.loyalty += (loyTarget - R.loyalty) * k(5);
  SIM.popularity = 0.7 * R.happiness + 0.3 * R.loyalty;
  SIM.leisure = 0.3 * (0.5 * C.ale + 0.5 * C.decor);
  const base = 1 + 0.25 * R.fear / 100 + 0.15 * R.loyalty / 100 - 0.15 * SIM.leisure - 0.2 * SIM.stress / 100;
  SIM.prod = clamp(clamp(base, 0.75, 1.35) * hours.prod, 0.7, 1.5);
}
function reputationLabel() {
  const R = SIM.rep;
  if (R.fear > 75) return 'Tyrannical';
  if (R.fear > 55) return 'Feared';
  if (R.happiness > 76 && R.fear < 20 && R.loyalty > 65) return 'Beloved';
  if (R.happiness > 62 && R.fear < 35) return 'Benevolent';
  if (R.fear > 35) return 'Stern';
  return 'Balanced';
}

// ---------- economy ----------
function economy(dt) {
  const f = dt / DAY_SECONDS, pop = population();
  // food
  const ration = POLICY.ration[SIM.policy.ration];
  const kinds = FOODS.filter(r => stockAvail(r) >= 1);
  SIM.variety = kinds.length;
  SIM.foodAcc += (pop + SIM.soldiers.length) * FOOD_PER_PERSON * ration.eat * f;
  // soldiers draw pay from the treasury
  if (SIM.soldiers.length) {
    let pay = 0; for (const s of SIM.soldiers) pay += SOLDIER_TYPES[s.kind].upkeep;
    pay *= f;
    if (SIM.gold >= pay) { SIM.gold -= pay; SIM.unpaidT = 0; }
    else {
      SIM.gold = 0; SIM.unpaidT += dt;
      notify('The treasury is empty: your soldiers go unpaid!', 'bad', 'unpaid');
      if (SIM.unpaidT > DAY_SECONDS) { SIM.unpaidT = 0; const s = SIM.soldiers[SIM.soldiers.length - 1]; dismissSoldier(s, true); notify('An unpaid soldier has deserted his post.', 'bad', 'desert'); }
    }
  }
  while (SIM.foodAcc >= 1) {
    const ks = FOODS.filter(r => stockAvail(r) >= 1);
    if (!ks.length) { SIM.foodAcc = Math.min(SIM.foodAcc, 2); break; }
    ks.sort((a, b) => stockAvail(b) - stockAvail(a));
    removeStock(ks[0], 1); SIM.foodAcc -= 1; SIM.ledger.eaten += 1;
  }
  const wasStarving = SIM.starving;
  SIM.starving = ration.eat > 0 && pop > 0 && kinds.length === 0;
  if (SIM.starving && !wasStarving) { notify('The granary is empty — your people are starving!', 'bad', 'starve'); sound('starve'); }
  // taxes
  const tax = POLICY.tax[SIM.policy.tax];
  let g = pop * tax.gold * f;
  if (g < 0 && SIM.gold + g < 0) { SIM.policy.tax = 1; notify('The treasury cannot afford tax relief. Taxes set to none.', 'warn'); g = 0; }
  SIM.gold += g; SIM.ledger.taxIn += g;
  // inns pour ale
  let toServe = pop;
  let toFeast = pop, toHeal = pop;
  for (const b of SIM.buildings) {
    const d = BUILDINGS[b.type];
    if (!(d.serves || d.feast || d.heals) || b.progress < 1 || !b.workers.length || b.ale <= 0) continue;
    let n;
    if (d.serves) { n = Math.min(d.serves, toServe); toServe -= n; b.ale = Math.max(0, b.ale - n * 0.045 * f); }
    else if (d.feast) { n = Math.min(d.feast, toFeast); toFeast -= n; b.ale = Math.max(0, b.ale - n * 0.06 * f); }
    else { n = Math.min(d.heals, toHeal); toHeal -= n; b.ale = Math.max(0, b.ale - n * 0.03 * f); }
    if (b.ale <= 0) b.status = d.serves ? 'Out of drink' : d.feast ? 'The tables are bare' : 'Out of herbs';
  }
  // fine clothes wear out; candles burn down
  if (!SIM.settings.creative) {
    const wantC = pop * 0.025 * f; SIM.clothAcc = (SIM.clothAcc || 0) + wantC;
    const haveC = stockAvail('clothes');
    SIM.clothed = clamp(haveC / Math.max(1, pop * 0.15), 0, 1);
    if (SIM.clothAcc >= 1 && haveC >= 1) { removeStock('clothes', 1); SIM.clothAcc -= 1; } else if (haveC < 1) SIM.clothAcc = Math.min(SIM.clothAcc, 1);
    if (SIM.buildings.some(b => BUILDINGS[b.type].faith && b.progress >= 1)) { SIM.candleAcc = (SIM.candleAcc || 0) + pop * 0.02 * f; if (SIM.candleAcc >= 1 && stockAvail('candles') >= 1) { removeStock('candles', 1); SIM.candleAcc -= 1; } else if (stockAvail('candles') < 1) SIM.candleAcc = Math.min(SIM.candleAcc, 1); }
  } else SIM.clothed = 1;
}

function migration(dt) {
  const pop = population(), cap = housingCap(), P = SIM.popularity;
  SIM.migT += dt;
  if (P > 60 && pop < cap) {
    const interval = Math.max(2.2, 9 - (P - 60) * 0.25);
    SIM.migRate = DAY_SECONDS / interval; SIM.migProg = clamp(SIM.migT / interval, 0, 1);
    if (SIM.migT > interval) {
      SIM.migT = 0;
      const n = Math.min(cap - pop, P > 75 ? 2 : 1);
      const [sx, sy] = spawnPoint();
      for (let k = 0; k < n; k++) { const w = makeWorker(sx, sy + (k % 2)); w.arriving = true; }
      if (SIM.day > 0) notify(n > 1 ? 'A family has arrived seeking a home.' : 'A peasant has arrived seeking a home.', 'good', 'arrive');
    }
  } else if (P < 40 && pop > 8 && SIM.day >= 2) {
    SIM.migProg = 0;
    // a loyal core of 8 never leaves, so a settlement can always recover
    const interval = Math.max(4, 12 - (40 - P) * 0.25);
    SIM.migRate = -DAY_SECONDS / interval;
    if (SIM.migT > interval) {
      SIM.migT = 0;
      let w = SIM.workers.find(q => !q.job && !q.leaving && !q.mason) || SIM.workers.filter(q => !q.leaving && !q.mason).sort((a, b) => b.id - a.id)[0];
      if (w) { unassign(w); w.leaving = true; notify('Unhappy villagers are leaving your lands.', 'bad', 'leave'); }
    }
  } else { SIM.migRate = 0; SIM.migProg = 0; if (SIM.migT > 30) SIM.migT = 30; }
  if (pop > cap) { // overcrowded (e.g. homes demolished): extras leave
    const extra = SIM.workers.filter(q => !q.leaving && !q.mason).slice(Math.max(0, cap - masonCount()));
    if (extra.length && rand() < dt * 0.5) { const w = extra[0]; unassign(w); w.leaving = true; notify('Homeless villagers are leaving.', 'warn', 'homeless'); }
  }
}

function events(dt) {
  for (const e of SIM.events) e.left -= dt / DAY_SECONDS;
  SIM.events = SIM.events.filter(e => e.left > 0);
  if (SIM.festival > 0) SIM.festival -= dt / DAY_SECONDS;
  if (!SIM.settings.events || SIM.day < SIM.nextEventDay) return;
  SIM.nextEventDay = SIM.day + ri(5, 9);
  const pool = EVENTS.filter(ev => {
    if (SIM.events.some(e => e.id === ev.id)) return false;
    if (ev.needs === 'faith' && !SIM.buildings.some(b => BUILDINGS[b.type].faith && b.progress >= 1)) return false;
    if (ev.id === 'rats' && stockTotal('apples') + stockTotal('bread') + stockTotal('cheese') < 30) return false;
    if (ev.id === 'fever' && population() < 25) return false;
    return true;
  });
  if (!pool.length) return;
  const ev = pick(pool);
  if (ev.id === 'rats') {
    let lost = 0; for (const r of FOODS) { const n = Math.floor(stockTotal(r) * 0.15); lost += removeStock(r, n); }
    notify(`${ev.name}! ${lost} food spoiled.`, 'bad');
  } else if (ev.id === 'storm') {
    const n = stormDamage();
    SIM.events.push({ id: ev.id, left: ev.days });
    notify(`${ev.name}! ${n} buildings were damaged. Your masons will mend them.`, 'bad');
  } else if (ev.id === 'pilgrims') {
    const g = 40 + Math.floor(SIM.cov.faithCap * 0.8);
    SIM.gold += g; notify(`${ev.name}: they leave ${g} gold in thanks.`, 'good');
  } else {
    SIM.events.push({ id: ev.id, left: ev.days });
    notify(`${ev.name}: ${ev.desc}`, ev.good ? 'good' : 'bad');
  }
  sound(ev.storm ? 'storm' : ev.good ? 'chime' : 'alert');
}
function holdFestival() {
  const costG = 150, ale = Math.min(10, Math.floor(stockAvail('ale')));
  if (SIM.festival > 0) return 'A festival is already under way.';
  if (SIM.gold < costG) return 'A festival costs 150 gold.';
  SIM.gold -= costG; if (ale > 0) removeStock('ale', ale);
  SIM.festival = 3 + ale * 0.15;
  notify('A grand festival begins! Music and dancing for days.', 'good'); sound('chime');
  return null;
}
function marketPrice(res, selling) {
  const r = RES[res];
  if (selling) return Math.max(1, Math.round(r.sell * (SIM.events.some(e => e.id === 'merchant') ? 1.4 : 1)));
  return r.buy;
}
function trade(res, amt, selling) {
  if (selling) {
    const got = removeStock(res, Math.min(amt, Math.floor(stockAvail(res))));
    SIM.gold += got * marketPrice(res, true); if (got) sound('coin'); return got;
  }
  const price = marketPrice(res, false);
  const can = Math.min(amt, Math.floor(SIM.gold / price));
  const put = addStock(res, can); SIM.gold -= put * price; if (put) sound('coin');
  return put;
}

// ---------- world upkeep ----------
function treesUpkeep(dt) {
  for (const t of W.trees) {
    if (t.dead) continue;
    if (t.stump) { t.stump -= dt; if (t.stump <= 0) { t.dead = true; W.tree[idx(t.x, t.y)] = 0; } }
    else if (t.grow < 1) t.grow = Math.min(1, t.grow + dt / 90);
  }
  SIM.regrowT += dt;
  if (SIM.regrowT > 1.2) {
    SIM.regrowT = 0;
    const live = W.trees.length;
    if (live && live < SIM.initialTrees * 1.15) {
      const p = W.trees[Math.floor(rand() * W.trees.length)];
      if (p && !p.dead && !p.stump && p.grow >= 1) {
        const x = p.x + ri(-2, 2), y = p.y + ri(-2, 2);
        if (inMap(x, y)) {
          const i = idx(x, y), t = W.terr[i];
          if ((t === T.GRASS || t === T.DIRT) && !W.occ[i] && !W.tree[i] && dist(x, y, SIM.keep.x + 2, SIM.keep.y + 2) > 6) { const nt = addTree(x, y, p.kind); nt.grow = 0.15; }
        }
      }
    }
  }
  SIM.compactT += dt;
  if (SIM.compactT > 20) {
    SIM.compactT = 0;
    if (!SIM.workers.some(w => w.tasks.some(tk => tk.tree))) compactTrees();
  }
}
function cowsUpdate(b, dt) {
  const d = BUILDINGS[b.type];
  for (const c of b.cows) {
    c.t -= dt;
    if (c.moving) {
      const dx = c.tx - c.x, dy = c.ty - c.y, dd = Math.sqrt(dx * dx + dy * dy);
      if (dd < 0.05) c.moving = false; else { c.x += dx / dd * dt * 0.3; c.y += dy / dd * dt * 0.3; }
    } else if (c.t <= 0) {
      c.t = 3 + rand() * 6; c.tx = b.x + 1.3 + rand() * (d.w - 1.6); c.ty = b.y + 1.0 + rand() * (d.h - 1.3); c.moving = true;
      const s = proj(c.tx - c.x, c.ty - c.y, 0); c.f = s[0] >= 0 ? 1 : -1;
    }
  }
}

// ---------- main step ----------
function simStep(dt) {
  SIM.t += dt;
  SIM.dayT += dt;
  if (SIM.dayT >= DAY_SECONDS) { SIM.dayT -= DAY_SECONDS; newDay(); }
  folkTick(dt);
  // construction
  // construction is done by builders (see build.js); creative mode finishes sites at once
  for (const b of SIM.buildings) {
    if (b.progress < 1 && SIM.settings.creative) finishConstruction(b);
    if (b.cows) cowsUpdate(b, dt);
  }
  SIM.assignT += dt;
  if (SIM.assignT > 0.5) { SIM.assignT = 0; assignJobs(); }
  for (const w of SIM.workers) updateWorker(w, dt);
  for (const s of SIM.soldiers) updateSoldier(s, dt);
  if (SIM.workers.some(w => w.gone)) {
    for (const w of SIM.workers) if (w.gone) releaseResv(w);
    SIM.workers = SIM.workers.filter(w => !w.gone);
  }
  economy(dt);
  SIM.covT += dt;
  if (SIM.covT > 0.25) { computeCoverage(); computeReputation(SIM.covT); SIM.covT = 0; }
  migration(dt);
  events(dt);
  treesUpkeep(dt);
  threatsTick(dt);
}
function newDay() {
  SIM.day++;
  const pop = population();
  SIM.history.push({ day: SIM.day, pop, gold: Math.floor(SIM.gold), pop_cap: housingCap(), popularity: SIM.popularity, h: SIM.rep.happiness, f: SIM.rep.fear, l: SIM.rep.loyalty, food: FOODS.reduce((s, r) => s + stockTotal(r), 0) });
  if (SIM.history.length > 120) SIM.history.shift();
  SIM.lastMonth = { taxIn: SIM.ledger.taxIn, eaten: SIM.ledger.eaten, produced: SIM.ledger.produced };
  SIM.ledger = { taxIn: 0, eaten: 0, produced: {} };
  // forecasts
  const food = FOODS.reduce((s, r) => s + stockAvail(r), 0);
  const eat = pop * FOOD_PER_PERSON * POLICY.ration[SIM.policy.ration].eat;
  if (eat > 0 && food / eat < 2.5 && food > 0) notify(`Food will run out in about ${Math.max(1, Math.floor(food / eat))} month(s).`, 'warn', 'foodlow');
  const idle = SIM.workers.filter(w => !w.job && !w.leaving).length;
  if (SIM.popularity < 45 && pop > 0) notify('Your people grow unhappy. Check the ledger.', 'warn', 'unhappy');
  wearMonth();
  folkMonth();
  if (SIM.hooks.day) SIM.hooks.day();
  if (SIM.day % 6 === 0 && SIM.hooks.autosave) SIM.hooks.autosave();
  return idle;
}
function foodMonths() {
  const pop = population(), eat = pop * FOOD_PER_PERSON * POLICY.ration[SIM.policy.ration].eat;
  const food = FOODS.reduce((s, r) => s + stockAvail(r), 0);
  return eat > 0 ? food / eat : Infinity;
}
function dateLabel() { return MONTHS[SIM.day % 12] + ' ' + (START_YEAR + Math.floor(SIM.day / 12)); }

// ---------- new game / save / load ----------
function resetSim() {
  SIM.bmap = new Map(); SIM.buildings = []; SIM.workers = []; SIM.soldiers = []; SIM.nextId = 1; SIM.plaza = null; SIM.unpaidT = 0; SIM.held = null; SIM.enemies = []; SIM.dens = []; SIM.over = false; SIM.cutLog = []; SIM.paintLog = []; FOREIGN.clear();
  SIM.t = 0; SIM.day = 0; SIM.dayT = 0; SIM.gold = 0; SIM.foodAcc = 0;
  SIM.policy = { ration: 2, tax: 1, hours: 1 };
  SIM.rep = { happiness: 64, fear: 4, loyalty: 62 }; SIM.popularity = 63.4;
  SIM.events = []; SIM.nextEventDay = 7; SIM.festival = 0; SIM.history = []; SIM.notices = [];
  SIM.ledger = { taxIn: 0, eaten: 0, produced: {} }; SIM.lastMonth = null; SIM._nk = {}; SIM.cov = {};
}
function newGame(seed, opts) {
  opts = opts || {};
  resetSim();
  SIM.settings.creative = !!opts.creative;
  SIM.settings.events = opts.events !== false;
  genWorld(seed, opts.climate || 'vale', opts.sites);
  // in a shared realm each lord's castle stands at their own site
  const slot = opts.slot || 0, site = W.sites[slot] || W.sites[0];
  W.entry = (W.entries && W.entries[slot]) || W.entry;
  const c = Math.floor(site[0]), cy0 = Math.floor(site[1]);
  const clearArea = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const k = idx(i, j); removeTree(i, j); if (W.terr[k] === T.WATER || W.terr[k] === T.ROCK || W.terr[k] === T.IRON) W.terr[k] = T.DIRT; W.rockDecor[k] = 0; } };
  clearArea(c - 20, cy0 - 20, 41, 41);
  SIM.keep = placeBuilding('keep', c - 5, cy0 - 9, { force: true, instant: true });
  SIM.plaza = plazaOf(SIM.keep);
  // the gathering fire burns in the courtyard, right before the keep's door
  SIM.camp = placeBuilding('campfire', c - 1, cy0 + 3, { force: true, instant: true });
  // no stockpile or granary yet: the lord places them. Until then the starting goods wait in the keep's cellars.
  SIM.held = { wood: 90, stone: 60, apples: 45, bread: 25 };
  // cobbled courtyard and a lane down to the entry road
  const pave = (x, y) => { const k = idx(x, y); if (inMap(x, y) && !W.occ[k] && W.terr[k] !== T.WATER) { W.terr[k] = T.PATH; removeTree(x, y); } };
  for (let y = SIM.plaza.y0; y <= SIM.plaza.y1; y++) for (let x = SIM.plaza.x0; x <= SIM.plaza.x1; x++) pave(x, y);
  for (let y = SIM.plaza.y1 + 1; y <= W.entry.y + 1; y++) { pave(c - 1, y); pave(c, y); }
  initChunks();
  SIM.gold = 600;
  for (let k = 0; k < 10; k++) makeWorker(c - 3 + ri(0, 5), cy0 + 7 + ri(0, 3));
  SIM.king = null; initKing(); ensureMasons();
  initThreats();
  SIM.initialTrees = W.trees.length;
  computeCoverage(); computeReputation(0.001);
  SIM.rep.happiness = SIM.happyTarget;
  SIM.slot = slot;
}
function b64(arr) { let s = ''; for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]); return btoa(s); }
function unb64(str, n) { const s = atob(str); const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = s.charCodeAt(i); return a; }
function serialize() {
  compactTrees();
  return JSON.stringify({
    v: 4, map: MAP, threats: saveThreats(), net: netSave(), sites: W.sites, entries: W.entries, slot: SIM.slot || 0, cutLog: SIM.cutLog || [], paintLog: SIM.paintLog || [], climate: W.climate, seed: W.seed, terr: b64(W.terr), rock: b64(W.rockDecor), entry: W.entry,
    trees: W.trees.map(t => [t.x, t.y, t.kind === 'conifer' ? 0 : 1, t.v, Math.round(t.stump), +t.grow.toFixed(2)]),
    buildings: SIM.buildings.map(b => ({ id: b.id, type: b.type, x: b.x, y: b.y, progress: b.progress, paused: b.paused, inv: b.inv, growth: b.growth, ale: b.ale, flour: b.flour || undefined, priority: b.priority, tier: b.tier, dir: b.dir, cond: +(b.cond === undefined ? 1 : b.cond).toFixed(3), need: b.need, got: b.got, owed: savedOwed(b), repairNow: b.repairNow || undefined })),
    soldiers: SIM.soldiers.map(s => ({ id: s.id, kind: s.kind, x: s.x, y: s.y, L: s.L, skin: s.skin, hair: s.hair, order: s.order && s.order.t === 'patrol' ? s.order : null })),
    workers: SIM.workers.filter(w => !w.leaving).map(w => ({ id: w.id, x: w.x, y: w.y, job: w.job, carry: w.carry && !w.carry.sym && !w.carry.repair ? w.carry : null, skin: w.skin, hair: w.hair, female: w.female, mason: w.mason || undefined, bio: w.first ? { first: w.first, sur: w.sur, age: w.age, traits: w.traits, likes: w.likes, origin: w.origin, hobby: w.hobby, friends: w.friends, rival: w.rival, spouse: w.spouse, kids: w.kids, home: w.home, widowed: w.widowed, parents: w.parents } : undefined })),
    sim: { nextId: SIM.nextId, t: SIM.t, day: SIM.day, dayT: SIM.dayT, gold: SIM.gold, policy: SIM.policy, rep: SIM.rep, events: SIM.events, nextEventDay: SIM.nextEventDay, festival: SIM.festival, settings: SIM.settings, history: SIM.history, initialTrees: SIM.initialTrees, foodAcc: SIM.foodAcc, king: SIM.king, held: SIM.held || null },
  });
}
function deserialize(json) {
  const s = JSON.parse(json);
  if ((s.v || 1) < 4 || s.map !== MAP) throw new Error('old-save');
  resetSim();
  setClimate(s.climate || 'vale'); W.seed = s.seed; W.entry = s.entry; W.sites = s.sites || [[MAP / 2, MAP / 2]]; W.entries = s.entries || [s.entry];
  W.terr.set(unb64(s.terr, MAP * MAP)); W.rockDecor.set(unb64(s.rock, MAP * MAP));
  W.occ.fill(0); W.tree.fill(0); W.trees = [];
  for (const [x, y, k, v, stump, grow] of s.trees) { const t = addTree(x, y, k === 0 ? 'conifer' : 'oak'); t.v = v; t.stump = stump; t.grow = grow; }
  computeWaterDepth(); initChunks();
  Object.assign(SIM, s.sim);
  SIM.rep = Object.assign({}, s.sim.rep); SIM.policy = Object.assign({}, s.sim.policy);
  for (const o of s.buildings) {
    const b = placeBuilding(o.type, o.x, o.y, { force: true, instant: true });
    // keep saved ids stable
    SIM.bmap.delete(b.id); b.id = o.id; SIM.bmap.set(b.id, b);
    for (const [tx, ty] of footprintTiles(b.type, b.x, b.y)) W.occ[idx(tx, ty)] = b.id;
    b.progress = o.progress; b.paused = o.paused; b.inv = o.inv || {}; b.growth = o.growth || 0; b.ale = o.ale || 0; if (o.flour) b.flour = o.flour; b.priority = o.priority || 0;
    b.tier = o.tier || 0; if (o.dir) b.dir = o.dir;
    b.cond = o.cond === undefined ? 1 : o.cond; b.need = o.need || 0; b.got = o.got || 0; b.owed = o.owed || {}; b.repairNow = !!o.repairNow;
    if (b.progress < 1 && !o.need && !o.owed) { b.need = 0; b.got = 0; }
    if (b.type === 'keep') { SIM.keep = b; SIM.plaza = plazaOf(b); } if (b.type === 'campfire') SIM.camp = b;
  }
  for (const o of s.soldiers || []) {
    const sd = makeSoldier(o.kind, o.x, o.y); sd.id = o.id; sd.L = o.L || 0; sd.z = nodeZ(Math.floor(o.x), Math.floor(o.y), sd.L); sd.skin = o.skin; sd.hair = o.hair;
    if (o.order) { sd.order = o.order; sd.order.leg = 0; }
  }
  for (const o of s.workers) {
    const w = makeWorker(0, 0); w.id = o.id; w.x = o.x; w.y = o.y; w.carry = o.carry; w.skin = o.skin; w.hair = o.hair; w.female = o.female; w.mason = !!o.mason; if (o.bio) Object.assign(w, o.bio);
    const b = SIM.bmap.get(o.job); if (b) { w.job = b.id; b.workers.push(w.id); }
  }
  SIM.king = s.sim.king || null; initKing();
  loadThreats(s.threats);
  SIM.slot = s.slot || 0; SIM.cutLog = s.cutLog || []; SIM.paintLog = s.paintLog || [];
  netLoad(s.net);
  SIM.nextId = Math.max(s.sim.nextId, ...SIM.buildings.map(b => b.id + 1), ...SIM.workers.map(w => w.id + 1), ...SIM.soldiers.map(w => w.id + 1));
  ensureMasons();
  computeCoverage(); computeReputation(0.001);
}

// ================= Keep upgrades =================
function upgradeKeep() {
  const k = SIM.keep, next = KEEP_TIERS[(k.tier || 0) + 1];
  if (!next) return 'Your keep is already a royal castle.';
  if (!canAfford(next.cost)) return 'Not enough ' + Object.keys(next.cost).filter(r => stockAvail(r) < next.cost[r]).map(r => r === 'gold' ? 'gold' : RES[r].name.toLowerCase()).join(' and ') + '.';
  spend(next.cost); k.tier = (k.tier || 0) + 1;
  sound('fanfare'); if (SIM.hooks.built) SIM.hooks.built(k);
  notify(`Your keep has grown into a ${next.name}!`, 'good');
  computeCoverage();
  return null;
}

// ================= Soldiers =================
// barracks house the army; guardhouses house the town guard
function soldierCap(at) { const key = at === 'guardhouse' ? 'guards' : 'barracks'; let c = 0; for (const b of SIM.buildings) if (b.progress >= 1 && BUILDINGS[b.type][key]) c += BUILDINGS[b.type][key]; return c; }
function soldierCount(at) { return SIM.soldiers.filter(s => (SOLDIER_TYPES[s.kind].at === 'guardhouse') === (at === 'guardhouse')).length; }
function makeSoldier(kind, x, y) {
  const s = { id: SIM.nextId++, kind, x, y, z: 0, L: 0, path: [], order: null, face: 1, t: rand() * 10, moving: false, waitT: 0,
    skin: pick(SKIN), hair: pick(['#3a2614', '#5a3a1e', '#8a6a3a', '#2a1e14']) };
  SIM.soldiers.push(s);
  return s;
}
function barracksRally(b) { return [b.x + 2, b.y + 4]; }
function recruitSoldier(kind, bk) {
  const T0 = SOLDIER_TYPES[kind], at = T0.at || 'barracks', creative = SIM.settings.creative;
  if (!bk || bk.type !== at) bk = SIM.buildings.find(b => b.type === at && b.progress >= 1);
  if (!bk) return at === 'guardhouse' ? 'Build a guardhouse first.' : 'Build a barracks first.';
  if (T0.needs && !SIM.buildings.some(b => b.type === T0.needs && b.progress >= 1)) return `Build ${BUILDINGS[T0.needs].name.toLowerCase()} first.`;
  if (!creative && soldierCount(at) >= soldierCap(at)) return at === 'guardhouse' ? 'The guardhouse is full. Build another.' : 'Your barracks are full. Build another.';
  const idle = SIM.workers.filter(w => !w.job && !w.leaving && !w.carry && !w.mason);
  if (!idle.length && !creative) return 'No idle villager is free to take up arms.';
  const lack = Object.keys(T0.cost).filter(r => stockAvail(r) < T0.cost[r]);
  if (lack.length) return 'Not enough ' + lack.map(r => r === 'gold' ? 'gold' : RES[r].name.toLowerCase()).join(' and ') + (lack.some(r => RES[r] && RES[r].weapon) ? ' in the armoury.' : '.');
  spend(T0.cost);
  let s;
  const [rx, ry] = barracksRally(bk);
  if (idle.length) {
    idle.sort((a, b) => dist(a.x, a.y, bk.x, bk.y) - dist(b.x, b.y, bk.x, bk.y));
    const w = idle[0];
    cancelPlan(w); SIM.workers.splice(SIM.workers.indexOf(w), 1);
    s = makeSoldier(kind, w.x, w.y); s.skin = w.skin; s.hair = w.hair;
  } else {
    // creative mode: a fresh recruit marches out of the door
    const t = nearestGround(rx, ry) || [rx, ry];
    s = makeSoldier(kind, t[0] + 0.5, t[1] + 0.5);
  }
  if (kind === 'guard') { s.order = { t: 'beat', home: bk.id }; s.waitT = 99; sound('chime'); return null; }
  orderMove([s], rx, ry, 0, true);
  sound('chime');
  return null;
}
function dismissSoldier(s, silent) {
  const i = SIM.soldiers.indexOf(s); if (i < 0) return;
  SIM.soldiers.splice(i, 1);
  let x = Math.floor(s.x), y = Math.floor(s.y);
  if (s.L || !walkable(x, y)) { const t = nearestGround(x, y); if (t) { x = t[0]; y = t[1]; } }
  const w = makeWorker(x, y); w.skin = s.skin; w.hair = s.hair; w.female = false;
  if (!silent) sound('click');
}
function nearestGround(x, y) {
  for (let r = 0; r < 12; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    if (walkable(x + i, y + j)) return [x + i, y + j];
  }
  return null;
}
// tiles reachable on the battlements from a starting rampart tile, nearest first
function rampartTilesFrom(x, y, limit) {
  const out = [], seen = new Set([idx(x, y)]), q = [[x, y]];
  while (q.length && out.length < limit) {
    const [cx, cy] = q.shift(); out.push([cx, cy]);
    for (const [dx, dy] of DIR4) { const nx = cx + dx, ny = cy + dy, k = idx(nx, ny); if (!inMap(nx, ny) || seen.has(k) || !rampartB(nx, ny)) continue; seen.add(k); q.push([nx, ny]); }
  }
  return out;
}
function groundSlots(x, y, n) {
  const out = [];
  for (let r = 0; r < 10 && out.length < n; r++) for (let j = -r; j <= r && out.length < n; j++) for (let i = -r; i <= r && out.length < n; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    if (walkable(x + i, y + j) && !inPlazaFire(x + i, y + j)) out.push([x + i, y + j]);
  }
  return out;
}
function inPlazaFire(x, y) { return SIM.camp && x === SIM.camp.x && y === SIM.camp.y; }
function pathSoldier(s, tx, ty, tl) {
  const sx = clamp(Math.floor(s.x), 0, MAP - 1), sy = clamp(Math.floor(s.y), 0, MAP - 1);
  const p = findMilPath(sx, sy, s.L, (x, y, L) => x === tx && y === ty && L === tl, tx, ty);
  s.fine = null;
  if (p) { s.path = p; return true; }
  return false;
}
// Move a group: onto the battlements if the target is a wall-walk, else spread around the spot.
function orderMove(group, tx, ty, wantL, keepOrder, fine) {
  const onWall = wantL === undefined ? !!rampartB(tx, ty) && buildingAt(tx, ty).type !== 'stairs' : wantL === 1;
  const slots = onWall ? rampartTilesFrom(tx, ty, group.length) : groundSlots(tx, ty, group.length);
  let failed = 0;
  // nearest soldier takes the nearest slot
  const rest = [...group];
  for (const [x, y] of slots) {
    if (!rest.length) break;
    rest.sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y));
    const s = rest.shift();
    if (!keepOrder) s.order = { t: 'hold' };
    s.goal = [x, y, onWall ? 1 : 0];
    if (!pathSoldier(s, x, y, onWall ? 1 : 0)) failed++;
    else if (fine && group.length === 1) s.fine = [fine[0], fine[1]]; // a lone unit goes to the exact spot clicked
  }
  failed += rest.length;
  return { failed, onWall };
}
function orderPatrol(group, tx, ty) {
  const onWall = !!rampartB(tx, ty) && buildingAt(tx, ty).type !== 'stairs';
  const slots = onWall ? rampartTilesFrom(tx, ty, group.length) : groundSlots(tx, ty, group.length);
  let failed = 0;
  group.forEach((s, i) => {
    const b = slots[i % Math.max(1, slots.length)] || [tx, ty];
    const a = [Math.floor(s.x), Math.floor(s.y), s.L];
    s.order = { t: 'patrol', a, b: [b[0], b[1], onWall ? 1 : 0], leg: 1 };
    s.goal = s.order.b;
    if (!pathSoldier(s, s.order.b[0], s.order.b[1], s.order.b[2])) failed++;
  });
  return { failed };
}
// Spread the group evenly along every reachable stretch of wall
function orderManWalls(group) {
  const starts = SIM.buildings.filter(b => b.progress >= 1 && (b.type === 'stairs' || b.type === 'gatehouse'));
  if (!starts.length) return 'Build wall stairs or a gatehouse so soldiers can climb the walls.';
  const seen = new Set(), tiles = [];
  for (const st of starts) {
    if (seen.has(idx(st.x, st.y))) continue;
    for (const t of rampartTilesFrom(st.x, st.y, 4000)) { const k = idx(t[0], t[1]); if (seen.has(k)) continue; seen.add(k); const b = buildingAt(t[0], t[1]); if (b.type !== 'stairs') tiles.push(t); }
  }
  if (!tiles.length) return 'There is no wall-walk to man yet.';
  // archers prefer towers
  const towers = tiles.filter(t => { const b = buildingAt(t[0], t[1]); return b.type === 'tower' || b.type === 'roundtower'; });
  const used = new Set();
  const take = (list, i, n) => { const step = list.length / n; let k = Math.floor(i * step); while (used.has(k) && k < list.length - 1) k++; used.add(k); return list[k]; };
  const archers = group.filter(s => s.kind === 'archer'), others = group.filter(s => s.kind !== 'archer');
  let failed = 0; const towerUsed = new Set();
  archers.forEach((s, i) => {
    let t = null;
    if (towers.length) {
      // one archer per tower first, then share
      let tt = towers.find(q => !towerUsed.has(buildingAt(q[0], q[1]).id) && !used.has('t' + idx(q[0], q[1])));
      if (!tt) tt = towers.find(q => !used.has('t' + idx(q[0], q[1])));
      if (tt) { t = tt; towerUsed.add(buildingAt(t[0], t[1]).id); used.add('t' + idx(t[0], t[1])); }
    }
    if (!t) { t = take(tiles, i, archers.length + others.length); }
    s.order = { t: 'hold' }; s.goal = [t[0], t[1], 1];
    if (!pathSoldier(s, t[0], t[1], 1)) failed++;
  });
  others.forEach((s, i) => {
    const t = take(tiles, i + archers.length, archers.length + others.length);
    s.order = { t: 'hold' }; s.goal = [t[0], t[1], 1];
    if (!pathSoldier(s, t[0], t[1], 1)) failed++;
  });
  return failed ? `${failed} soldier${failed > 1 ? 's' : ''} could not find a way up.` : null;
}
function updateSoldier(s, dt) {
  s.t += dt;
  if (s.path.length) {
    const [nx, ny, nl] = s.path[0];
    const tx = nx + 0.5, ty = ny + 0.5, tz = nodeZ(nx, ny, nl) || (nl ? 17 : 0);
    // a wall knocked down under their feet
    if (nl && !rampartB(nx, ny)) { s.path = []; s.L = 0; s.z = 0; return; }
    const dx = tx - s.x, dy = ty - s.y, d = Math.sqrt(dx * dx + dy * dy);
    const sp = (s.kind === 'knight' ? 3.0 : 1.9) * (!nl && W.terr[idx(clamp(Math.floor(s.x), 0, MAP - 1), clamp(Math.floor(s.y), 0, MAP - 1))] === T.PATH ? 1.4 : 1);
    const step = sp * dt;
    s.moving = true;
    const sdx = dx - dy; if (Math.abs(sdx) > 0.01) s.face = sdx > 0 ? 1 : -1;
    if (d < 0.001) { // climbing within a gatehouse
      const dz = tz - s.z, zs = 40 * dt;
      if (Math.abs(dz) <= zs) { s.z = tz; s.L = nl; s.path.shift(); } else s.z += Math.sign(dz) * zs;
      return;
    }
    if (nl !== s.L && nl) s.L = nl;
    if (d <= step) { s.x = tx; s.y = ty; s.z = tz; s.L = nl; s.path.shift(); }
    else { s.x += dx / d * step; s.y += dy / d * step; s.z += (tz - s.z) * Math.min(1, step / d); }
    return;
  }
  if (s.fine) { // last little step to the exact spot, staying on the same floor
    const dx = s.fine[0] - s.x, dy = s.fine[1] - s.y, d = Math.hypot(dx, dy), st = 1.2 * dt;
    const nx = s.x + (d <= st ? dx : dx / d * st), ny = s.y + (d <= st ? dy : dy / d * st);
    const ok = s.L ? !!rampartB(Math.floor(nx), Math.floor(ny)) : walkable(Math.floor(nx), Math.floor(ny));
    if (!ok || d <= st) { if (ok) { s.x = nx; s.y = ny; } s.fine = null; s.moving = false; return; }
    s.x = nx; s.y = ny; s.moving = true; if (Math.abs(dx - dy) > 0.01) s.face = dx - dy > 0 ? 1 : -1;
    if (s.L) s.z = nodeZ(Math.floor(nx), Math.floor(ny), 1) || s.z;
    return;
  }
  s.moving = false;
  const o = s.order;
  if (o && o.t === 'beat') { guardBeat(s, o, dt); return; }
  if (o && o.t === 'patrol') {
    s.waitT += dt;
    if (s.waitT > 1.6) {
      s.waitT = 0;
      o.leg = o.leg ? 0 : 1;
      const p = o.leg ? o.b : o.a;
      if (!pathSoldier(s, p[0], p[1], p[2])) { s.order = { t: 'hold' }; }
    }
  } else {
    // on watch: look around now and then
    s.waitT += dt;
    if (s.waitT > 3 + (s.id % 5)) { s.waitT = 0; s.face = -s.face; }
  }
}

// the town guard walks the streets: from house to market to well, never far from home
function guardBeat(s, o, dt) {
  s.waitT += dt;
  if (s.waitT < 2.5 + (s.id % 4)) { if (s.waitT > 1.2 && s.waitT < 1.3) s.face = -s.face; return; }
  s.waitT = 0;
  const home = SIM.bmap.get(o.home) || SIM.keep;
  const spots = SIM.buildings.filter(b => b.progress >= 1 && !BUILDINGS[b.type].rampart && !BUILDINGS[b.type].line && b.type !== 'path' && dist(b.x, b.y, home.x, home.y) < 55);
  for (let k = 0; k < 6 && spots.length; k++) {
    const b = pick(spots), d = BUILDINGS[b.type];
    const t = nearestGround(b.x + Math.floor(d.w / 2), b.y + d.h) || null;
    if (t && dist(t[0], t[1], s.x, s.y) > 4 && pathSoldier(s, t[0], t[1], 0)) return;
  }
}
// materials a builder was carrying go back on the site's list when saving
function savedOwed(b) {
  const o = Object.assign({}, b.owed || {});
  for (const w of SIM.workers) for (const h of w.haul || []) if (h.sid === b.id) o[h.res] = (o[h.res] || 0) + h.k;
  return o;
}
