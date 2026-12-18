'use strict';
// ---------- Playing together: two lords, two castles, one land ----------
// No server of our own. The host's browser opens a peer-to-peer link (WebRTC through PeerJS) under a short join code.
// Each player runs their own castle; the two games swap what the other needs to see: buildings, people, felled trees,
// roads and trade carts. Either can leave at any time and the other simply keeps playing in the same land.

const NET = {
  on: false, role: null, code: null, name: 'Lord', other: null, slot: 0, peer: null, conn: null,
  connected: false, applying: false, cuts: [], paints: [], units: [], carts: [], lastSig: '', sendT: 0, unitT: 0, retryT: 0,
};
const NET_SITES = [[120, 200], [280, 200]];
const NET_PREFIX = 'fortify-realm-v1-';
const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

function netCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)]; return s; }
function loadPeerJS() {
  if (window.Peer) return Promise.resolve();
  return new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = PEERJS_URL; sc.onload = ok; sc.onerror = () => bad(new Error('Could not reach the internet to set up the link.')); document.head.appendChild(sc); });
}

// ---------- starting ----------
async function netHost(name, existing) {
  await loadPeerJS();
  NET.name = name || NET.name; NET.role = 'host'; NET.slot = 0; NET.on = true;
  if (!existing) {
    NET.code = netCode();
    newGame((Math.random() * 1e9) | 0, { climate: LAND, sites: NET_SITES, slot: 0 });
    afterWorldChange(); closeTitle(); advisorStart(true);
  }
  openPeer();
  netStatus();
}
function openPeer() {
  if (NET.peer) try { NET.peer.destroy(); } catch (e) { }
  const peer = NET.peer = new Peer(NET_PREFIX + NET.code);
  peer.on('connection', (c) => { if (NET.conn && NET.connected) { c.on('open', () => { c.send({ t: 'full' }); c.close(); }); return; } bindConn(c); });
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id' && NET.role === 'host' && !NET.connected) { toast('That realm code is in use. Retrying…', 'warn'); setTimeout(openPeer, 4000); }
    else if (e.type === 'peer-unavailable') { NET.status = 'Waiting for ' + (NET.other || 'the host') + ' to open their game…'; netStatus(); }
    else { NET.status = 'Link trouble: ' + (e.type || e.message); netStatus(); }
  });
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
}
async function netJoin(name, code) {
  await loadPeerJS();
  NET.name = name || NET.name; NET.role = 'guest'; NET.code = code.toUpperCase().replace(/[^A-Z]/g, ''); NET.on = true; NET.fresh = !SIM.keep || !NET.slot;
  NET.peer = new Peer();
  NET.peer.on('open', () => netDial());
  NET.peer.on('error', (e) => { NET.status = e.type === 'peer-unavailable' ? 'No realm with that code is open right now.' : 'Link trouble: ' + (e.type || e.message); netStatus(); });
  NET.status = 'Riding to the realm…'; netStatus();
}
function netDial() {
  if (!NET.peer || NET.connected) return;
  const c = NET.peer.connect(NET_PREFIX + NET.code, { reliable: true });
  bindConn(c);
}
function bindConn(c) {
  NET.conn = c;
  c.on('open', () => { NET.connected = true; NET.status = null; sendHello(); netStatus(); });
  c.on('data', (m) => { try { onMsg(m); } catch (e) { console.warn('net message', e); } });
  c.on('close', () => onDrop());
  c.on('error', () => onDrop());
}
function onDrop() {
  if (!NET.connected) return;
  NET.connected = false; NET.conn = null; NET.units = [];
  notify(`${NET.other || 'The other lord'} has left the realm. Your castle carries on; their walls still stand.`, 'warn', 'net-drop');
  netStatus();
}
function netLeave() {
  if (NET.conn) try { NET.conn.send({ t: 'bye' }); NET.conn.close(); } catch (e) { }
  if (NET.peer) try { NET.peer.destroy(); } catch (e) { }
  NET.on = false; NET.connected = false; NET.conn = null; NET.peer = null; NET.units = [];
  netStatus();
}
// pause and game speed are shared: whoever changes them changes them for both
function netSpeed() { send({ t: 'speed', paused: !!SIM.paused, speed: SIM.speed }); }
function onSpeed(m, quiet) {
  if (SIM.over) return;
  const was = [SIM.paused, SIM.speed];
  SIM.paused = !!m.paused; if (m.speed > 0) SIM.speed = m.speed;
  if (typeof updateTopbar === 'function') updateTopbar();
  if (quiet || (was[0] === SIM.paused && was[1] === SIM.speed)) return;
  const who = NET.other || 'The other lord';
  toast(SIM.paused ? `${who} paused the game.` : was[0] ? `${who} resumed the game.` : `${who} set the speed to ${SIM.speed === 4 ? 'fastest' : SIM.speed === 2 ? 'fast' : 'normal'}.`);
}
function send(m) { if (NET.conn && NET.connected) try { NET.conn.send(m); } catch (e) { } }

// ---------- what we tell the other side ----------
function myBuildings() {
  return SIM.buildings.filter(b => b.progress >= 1 || b.type === 'keep').map(b => {
    const o = [b.id, b.type, b.x, b.y, b.tier || 0, b.dir || 0, +(b.growth || 0).toFixed(2)];
    if (BUILDINGS[b.type].storage) o.push(b.inv); return o;
  });
}
function sendHello() {
  send({ t: 'hello', v: 1, name: NET.name, seed: W.seed, climate: W.climate, slot: NET.slot, newcomer: NET.role === 'guest' && NET.fresh,
    blds: myBuildings(), cuts: SIM.cutLog || [], paints: SIM.paintLog || [], king: SIM.king && SIM.king.name, paused: !!SIM.paused, speed: SIM.speed });
}
function workerTunic(w) {
  const jt = jobType(w);
  let tunic = JOB_COLORS[jt] || JOB_COLORS.idle;
  if (jt === 'idle' || w.dressed === false) tunic = w.mason ? JOB_COLORS.mason : ['#8a7a5c', '#7a6a8a', '#6a7a5a', '#8a6a5a', '#5a6a7a'][w.id % 5];
  return tunic;
}
function snapshotUnits() {
  const r = (v) => Math.round(v * 20) / 20, out = [];
  for (const w of SIM.workers) if (!w.leaving) out.push([w.id, r(w.x), r(w.y), 0, 0, workerTunic(w), w.skin, w.hair, w.female ? 1 : 0, w.moving ? 1 : 0, w.anim === 'warm' ? 2 : w.anim === 'sit' ? 3 : w.anim === 'hammer' ? 4 : 0, w.carry && w.carry.res ? w.carry.res : 0]);
  for (const s of SIM.soldiers) out.push([s.id, r(s.x), r(s.y), Math.round(s.z || 0), ({ spear: 1, archer: 2, sword: 4, guard: 5, knight: 6 })[s.kind] || 1, 0, s.skin, s.hair, 0, s.moving ? 1 : 0, 0, 0]);
  if (SIM.king && SIM.keep) { const p = kingPos(); out.push([-1, r(p[0]), r(p[1]), Math.round(p[2]), 3, 0, 0, 0, 0, SIM.king.moving ? 1 : 0, 0, 0]); }
  return out;
}
function netTick(dt) {
  if (!NET.on) return;
  for (const c of NET.carts) updateCart(c, dt);
  NET.carts = NET.carts.filter(c => !c.done);
  for (const u of NET.units) { u.dx += (u.x - u.dx) * Math.min(1, dt * 6); u.dy += (u.y - u.dy) * Math.min(1, dt * 6); u.dz += (u.z - u.dz) * Math.min(1, dt * 6); u.t += dt; }
  if (!NET.connected) {
    if (NET.role === 'guest' && NET.peer && !NET.peer.destroyed) { NET.retryT -= dt; if (NET.retryT <= 0) { NET.retryT = 8; netDial(); } }
    return;
  }
  NET.unitT -= dt; if (NET.unitT <= 0) { NET.unitT = 0.3; send({ t: 'u', u: snapshotUnits() }); }
  NET.sendT -= dt;
  if (NET.sendT <= 0) {
    NET.sendT = 1.5;
    const bl = myBuildings(), sig = JSON.stringify(bl);
    if (sig !== NET.lastSig) { NET.lastSig = sig; send({ t: 'blds', blds: bl }); }
    if (NET.cuts.length) { send({ t: 'cuts', cuts: NET.cuts }); NET.cuts = []; }
    if (NET.paints.length) { send({ t: 'paints', paints: NET.paints }); NET.paints = []; }
  }
}
// called from the game when we fell a tree or lay a road
function netCut(x, y, stump) { if (NET.applying) return; (SIM.cutLog = SIM.cutLog || []).push([x, y, stump ? 1 : 0]); if (SIM.cutLog.length > 20000) SIM.cutLog.splice(0, 5000); if (NET.on) NET.cuts.push([x, y, stump ? 1 : 0]); }
function netPaint(x, y) { if (NET.applying) return; (SIM.paintLog = SIM.paintLog || []).push([x, y]); if (NET.on) NET.paints.push([x, y]); }

// ---------- what we hear ----------
function onMsg(m) {
  switch (m.t) {
    case 'hello': return onHello(m);
    case 'blds': return applyForeign(m.blds);
    case 'u': return applyUnits(m.u);
    case 'cuts': return applyCuts(m.cuts);
    case 'paints': return applyPaints(m.paints);
    case 'trade': return incomingTrade(m);
    case 'speed': return onSpeed(m);
    case 'chat': notify(`${NET.other}: ${String(m.text).slice(0, 160)}`, 'info'); return;
    case 'full': toast('That realm already has two lords.', 'warn'); netLeave(); return;
    case 'bye': onDrop(); return;
  }
}
function onHello(m) {
  NET.other = String(m.name || 'The other lord').slice(0, 24); NET.otherKing = m.king;
  if (NET.role === 'guest' && NET.fresh) {
    // a brand-new guest builds the same land from the host's seed and founds a castle at the other site
    NET.fresh = false; NET.slot = 1;
    newGame(m.seed, { climate: m.climate, sites: NET_SITES, slot: 1 });
    afterWorldChange(); closeTitle(); advisorStart(true);
    sendHello();
  }
  // the guest takes the host's pace when they meet
  if (NET.role === 'guest') onSpeed(m, true);
  prepSite(NET_SITES[1 - NET.slot]);
  applyCuts(m.cuts || []); applyPaints(m.paints || []);
  applyForeign(m.blds || []);
  notify(`${NET.other} rides with you! Their castle lies ${NET.slot === 0 ? 'to the east' : 'to the west'}, along the road.`, 'good', 'net-hello');
  sound('fanfare');
  netStatus(); if (typeof MINI !== 'undefined') MINI.t = 0;
}
// the other lord's courtyard, cleared and paved the same way as at the start of a game
function prepSite(site) {
  NET.applying = true;
  const c = Math.floor(site[0]), cy0 = Math.floor(site[1]);
  for (let j = cy0 - 20; j < cy0 + 21; j++) for (let i = c - 20; i < c + 21; i++) { if (!inMap(i, j)) continue; const k = idx(i, j); if (W.occ[k] > 0) continue; removeTree(i, j); if (W.terr[k] === T.WATER || W.terr[k] === T.ROCK || W.terr[k] === T.IRON) W.terr[k] = T.DIRT; W.rockDecor[k] = 0; }
  const kx = c - 5, ky = cy0 - 9, ry = Math.floor(site[1] + 14);
  const pave = (x, y) => { const k = idx(x, y); if (inMap(x, y) && W.occ[k] <= 0 && W.terr[k] !== T.WATER) { W.terr[k] = T.PATH; removeTree(x, y); } };
  for (let y = ky + 10; y <= ky + 15; y++) for (let x = kx; x <= kx + 9; x++) pave(x, y);
  for (let y = ky + 16; y <= ry + 1; y++) { pave(c - 1, y); pave(c, y); }
  NET.applying = false;
  initChunks();
}
function applyCuts(list) {
  NET.applying = true;
  for (const [x, y, st] of list) {
    if (!inMap(x, y)) continue;
    const ti = W.tree[idx(x, y)]; if (!ti) continue;
    const tr = W.trees[ti - 1]; if (!tr || tr.dead) continue;
    if (st) { tr.stump = 40; tr.resv = 0; } else removeTree(x, y);
  }
  NET.applying = false;
}
function applyPaints(list) {
  NET.applying = true;
  for (const [x, y] of list) { if (!inMap(x, y)) continue; const i = idx(x, y); if (W.occ[i] > 0 || W.terr[i] === T.WATER) continue; W.terr[i] = T.PATH; removeTree(x, y); W.rockDecor[i] = 0; markTerrainDirty(x, y); }
  NET.applying = false;
}
// their buildings: added, moved on or knocked down to match what they sent
function applyForeign(list) {
  const seen = new Set();
  for (const o of list) {
    const [id, type, x, y, tier, dir, growth, inv] = o; if (!BUILDINGS[type]) continue;
    seen.add(id);
    let b = FOREIGN.get(id);
    if (b && (b.x !== x || b.y !== y || b.type !== type)) { clearForeign(b); b = null; }
    if (!b) {
      b = { id, type, x, y, foreign: true, owner: NET.other, progress: 1, cond: 1, workers: [], inv: {}, resvOut: {}, resvIn: 0, growth: 0, tier: 0, dir: 0, paused: false, priority: 0, status: '' };
      FOREIGN.set(id, b);
      for (const [tx, ty] of footprintTiles(type, x, y)) { if (!inMap(tx, ty)) continue; const k = idx(tx, ty); if (W.occ[k] > 0) continue; W.occ[k] = -id; removeTree(tx, ty); if (BUILDINGS[type].terrain !== 'rock' && BUILDINGS[type].terrain !== 'iron') W.rockDecor[k] = 0; }
    }
    b.tier = tier; b.dir = dir; b.growth = growth; if (inv) b.inv = inv;
  }
  for (const b of [...FOREIGN.values()]) if (!seen.has(b.id)) clearForeign(b);
  if (typeof MINI !== 'undefined') MINI.t = 0;
}
function clearForeign(b) {
  for (const [tx, ty] of footprintTiles(b.type, b.x, b.y)) if (inMap(tx, ty) && W.occ[idx(tx, ty)] === -b.id) W.occ[idx(tx, ty)] = 0;
  FOREIGN.delete(b.id);
}
function applyUnits(list) {
  const old = new Map(NET.units.map(u => [u.id, u]));
  NET.units = list.map(a => {
    const [id, x, y, z, k, tu, skin, hair, fem, mv, an, carry] = a, p = old.get(id);
    return { id, x, y, z, k, tu, skin, hair, female: !!fem, moving: !!mv, an, carry, dx: p ? p.dx : x, dy: p ? p.dy : y, dz: p ? p.dz : z, t: p ? p.t : Math.random() * 9, face: p ? (x - y > p.x - p.y + 0.01 ? 1 : x - y < p.x - p.y - 0.01 ? -1 : p.face) : 1 };
  });
}

// ---------- trade: an ox cart carries goods along the road ----------
function plazaPoint(slot) { const s = NET_SITES[slot]; return [Math.floor(s[0]), Math.floor(s[1]) + 9]; }
function makeCart(fromSlot, toSlot, res, amt, incoming) {
  const a = plazaPoint(fromSlot), b = plazaPoint(toSlot);
  let path = findPath(a[0], a[1], (x, y) => Math.abs(x - b[0]) <= 1 && Math.abs(y - b[1]) <= 1, b[0], b[1], 120000);
  if (!path) path = [[b[0], b[1]]];
  const c = { x: a[0] + 0.5, y: a[1] + 0.5, path, res, amt, incoming, t: 0, face: 1 };
  NET.carts.push(c); return c;
}
function updateCart(c, dt) {
  c.t += dt;
  if (!c.path.length) { c.done = true; if (c.incoming) deliverTrade(c); return; }
  const [nx, ny] = c.path[0], dx = nx + 0.5 - c.x, dy = ny + 0.5 - c.y, d = Math.hypot(dx, dy), st = (c.fast ? 2.6 : 1.6) * dt;
  if (Math.abs(dx - dy) > 0.01) c.face = dx - dy > 0 ? 1 : -1;
  if (d <= st) { c.x = nx + 0.5; c.y = ny + 0.5; c.path.shift(); } else { c.x += dx / d * st; c.y += dy / d * st; }
}
function netSendTrade(res, amt) {
  amt = Math.floor(amt);
  if (!NET.connected) return 'You are not linked to another lord.';
  if (!(amt > 0)) return 'Choose how much to send.';
  if (stockAvail(res) < amt) return `You do not have ${amt} ${res === 'gold' ? 'gold' : RES[res].name.toLowerCase()}.`;
  removeStock(res, amt);
  const fast = SIM.buildings.some(b => b.type === 'stables' && b.progress >= 1);
  makeCart(NET.slot, 1 - NET.slot, res, amt, false).fast = fast;
  send({ t: 'trade', res, amt, fast });
  notify(`A cart sets off with ${amt} ${res === 'gold' ? 'gold' : RES[res].name.toLowerCase()} for ${NET.other}.`, 'info');
  return null;
}
function incomingTrade(m) {
  if (m.res !== 'gold' && !RES[m.res]) return;
  makeCart(1 - NET.slot, NET.slot, m.res, Math.max(0, Math.floor(m.amt)), true).fast = !!m.fast;
  notify(`${NET.other} has sent you ${m.amt} ${m.res === 'gold' ? 'gold' : RES[m.res].name.toLowerCase()}! A cart is on the road.`, 'good', 'trade-in');
}
function deliverTrade(c) {
  let put = c.res === 'gold' ? (SIM.gold += c.amt, c.amt) : addStock(c.res, c.amt);
  if (put < c.amt) { SIM.held = SIM.held || {}; SIM.held[c.res] = (SIM.held[c.res] || 0) + (c.amt - put); }
  notify(`The cart from ${NET.other} has arrived with ${c.amt} ${c.res === 'gold' ? 'gold' : RES[c.res].name.toLowerCase()}.`, 'good');
  sound('chime');
}

// ---------- drawing the other realm's people and the carts ----------
function netDrawables(L, R, Tp, B) {
  const out = [];
  if (!NET.on) return out;
  for (const u of NET.units) { const p = proj(u.dx, u.dy, u.dz); if (p[0] < L - 20 || p[0] > R + 20 || p[1] < Tp - 10 || p[1] > B + 30) continue; out.push({ k: vdepth(u.dx, u.dy) + (u.dz ? 1.2 : 0), nu: u }); }
  for (const c of NET.carts) { const p = proj(c.x, c.y, 0); if (p[0] < L - 30 || p[0] > R + 30 || p[1] < Tp - 20 || p[1] > B + 30) continue; out.push({ k: vdepth(c.x, c.y), cart: c }); }
  if (NET.other) { const s = NET_SITES[1 - NET.slot]; out.push({ k: 1e9, banner: [s[0], s[1] - 4] }); }
  return out;
}
function drawNetItem(g, it) {
  if (it.nu) {
    const u = it.nu, p = proj(u.dx, u.dy, u.dz), f = viewFace(u, p[0]);
    if (u.k === 3) { drawKing(g, p[0], p[1], { face: f, t: u.t, moving: u.moving }); return; }
    if (u.k) { drawSoldier(g, p[0], p[1], { kind: ({ 2: 'archer', 4: 'sword', 5: 'guard', 6: 'knight' })[u.k] || 'spear', face: f, t: u.t, moving: u.moving, skin: u.skin, hair: u.hair, L: u.dz ? 1 : 0 }); return; }
    drawPerson(g, p[0], p[1], { id: u.id + 77777, tunic: u.tu, skin: u.skin, hair: u.hair, female: u.female, t: u.t, face: f, moving: u.moving, anim: u.moving ? 'walk' : u.an === 4 ? 'hammer' : 'idle', warm: u.an === 2, sit: u.an === 3, carry: u.carry || null });
    return;
  }
  if (it.cart) return drawCart(g, it.cart);
  if (it.banner) {
    const p = proj(it.banner[0], it.banner[1], 150), txt = `${NET.other}'s castle${NET.connected ? '' : ' (away)'}`;
    g.save(); g.font = '600 13px Palatino, Georgia, serif'; g.textAlign = 'center';
    const w = g.measureText(txt).width + 16;
    g.fillStyle = 'rgba(40,22,12,0.78)'; g.fillRect(p[0] - w / 2, p[1] - 15, w, 20);
    g.strokeStyle = '#c9a548'; g.lineWidth = 1; g.strokeRect(p[0] - w / 2 + 0.5, p[1] - 14.5, w - 1, 19);
    g.fillStyle = '#f2dc9a'; g.fillText(txt, p[0], p[1]); g.restore();
  }
}
function drawCart(g, c) {
  const p = proj(c.x, c.y, 0), f = viewFace(c, p[0]);
  g.save(); g.translate(p[0], p[1]);
  g.fillStyle = 'rgba(20,14,8,0.3)'; g.beginPath(); g.ellipse(0, 1, 24, 7, 0, 0, 7); g.fill();
  g.scale(f * 1.7, 1.7);
  // ox
  g.fillStyle = '#7a5a3a'; g.beginPath(); g.ellipse(10, -6, 6, 3.6, 0, 0, 7); g.fill();
  g.fillStyle = '#5a4028'; g.beginPath(); g.ellipse(15.5, -7, 2.4, 2, 0, 0, 7); g.fill();
  g.strokeStyle = '#4a3020'; g.lineWidth = 1.4; const ph = c.t * 8;
  for (const [lx, o] of [[7, 0], [9, 3], [12, 1.5], [13.5, 4.5]]) { g.beginPath(); g.moveTo(lx, -4); g.lineTo(lx + Math.sin(ph + o) * 1.5, 0); g.stroke(); }
  g.strokeStyle = '#e8dcc0'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(16, -8.5); g.lineTo(18, -10.5); g.stroke();
  // cart and load
  g.fillStyle = '#6a4a2a'; g.fillRect(-11, -10, 16, 5);
  const col = c.res === 'gold' ? '#d8b040' : c.res === 'stone' ? '#a8a090' : c.res === 'wood' ? '#8a6038' : c.res === 'iron' ? '#5a5650' : '#c8b080';
  g.fillStyle = col; g.beginPath(); g.ellipse(-3, -11, 7, 3.5, 0, Math.PI, 0); g.fill();
  g.strokeStyle = '#3a2614'; g.lineWidth = 1; g.beginPath(); g.moveTo(5, -8); g.lineTo(8, -6.5); g.stroke();
  g.fillStyle = '#3a2614'; g.beginPath(); g.arc(-7, -3.5, 3.4, 0, 7); g.fill(); g.fillStyle = '#8a6a40'; g.beginPath(); g.arc(-7, -3.5, 1.4, 0, 7); g.fill();
  g.restore();
}

// ---------- save ----------
function netSave() {
  if (!NET.slot && !NET.code) return null;
  return { code: NET.code, role: NET.role, slot: NET.slot, name: NET.name, other: NET.other, blds: [...FOREIGN.values()].map(b => [b.id, b.type, b.x, b.y, b.tier || 0, b.dir || 0, b.growth || 0, BUILDINGS[b.type].storage ? b.inv : undefined]) };
}
function netLoad(o) {
  FOREIGN.clear(); NET.units = []; NET.carts = [];
  if (!o) { NET.code = null; NET.slot = 0; NET.on = false; return; }
  NET.code = o.code; NET.role = o.role; NET.slot = o.slot || 0; NET.name = o.name || 'Lord'; NET.other = o.other || null;
  applyForeign(o.blds || []);
  // reopen the link: the host listens again under the same code, the guest knocks on it
  setTimeout(() => {
    if (!o.code) return;
    if (o.role === 'host') netHost(NET.name, true).catch(e => toast(e.message, 'warn'));
    else netJoin(NET.name, o.code).catch(e => toast(e.message, 'warn'));
  }, 600);
}

// ---------- UI ----------
function netStatus() {
  let el = $('#net-chip');
  if (!el) {
    el = document.createElement('div'); el.id = 'net-chip';
    // it sits in the top bar, just before the date and speed controls (which are shared too)
    const clock = $('#clock'); if (clock) clock.parentNode.insertBefore(el, clock); else document.body.appendChild(el);
    el.addEventListener('click', (e) => { const a = e.target.dataset.n; if (a === 'trade') openTrade(); else if (a === 'code') { navigator.clipboard && navigator.clipboard.writeText(NET.code); toast('Realm code copied: ' + NET.code); } });
  }
  if (!NET.on) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const who = NET.connected ? `<span class="dot on"></span>Riding with <b>${esc(NET.other || '…')}</b>` : `<span class="dot"></span>${esc(NET.status || (NET.role === 'host' ? 'Waiting for your companion to join' : 'Looking for the realm…'))}`;
  el.innerHTML = `<span>${who}</span><div><button data-n="code" title="Click to copy">Code: <b>${NET.code}</b></button>${NET.connected ? '<button data-n="trade">Send goods</button>' : ''}</div>`;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function openNetMenu() {
  let el = $('#net-modal'); if (el) el.remove();
  el = document.createElement('div'); el.id = 'net-modal';
  const saved = localStorage.getItem('fortify_lord') || '';
  el.innerHTML = `<div class="nm-box panel">
    <h2>Play Together</h2>
    <p>Two lords, two castles, one land. One of you hosts and gets a short realm code; the other types it in. You can send each other goods along the road. If one of you leaves, the other keeps playing.</p>
    <label>Your name <input id="nm-name" maxlength="20" value="${esc(saved)}" placeholder="Lord Corwin"></label>
    <div class="nm-row"><button id="nm-host">Host a new shared realm</button></div>
    <div class="nm-or">or join one</div>
    <div class="nm-row"><input id="nm-code" maxlength="5" placeholder="CODE" style="text-transform:uppercase;width:110px"><button id="nm-join">Join</button></div>
    <div id="nm-msg"></div>
    <button id="nm-close" class="ghost">Close</button></div>`;
  document.body.appendChild(el);
  const nm = () => { const n = $('#nm-name').value.trim() || 'Lord'; localStorage.setItem('fortify_lord', n); return n; };
  $('#nm-close').onclick = () => el.remove();
  $('#nm-host').onclick = async () => { $('#nm-msg').textContent = 'Opening the gates…'; try { await netHost(nm()); el.remove(); showCode(); } catch (e) { $('#nm-msg').textContent = e.message; } };
  $('#nm-join').onclick = async () => {
    const code = $('#nm-code').value.trim().toUpperCase(); if (code.length < 5) { $('#nm-msg').textContent = 'The code has five letters.'; return; }
    $('#nm-msg').textContent = 'Riding to the realm…';
    try { NET.slot = 0; await netJoin(nm(), code); const t0 = Date.now(); const iv = setInterval(() => { if (NET.connected && NET.slot === 1) { clearInterval(iv); el.remove(); } else if (Date.now() - t0 > 25000) { clearInterval(iv); $('#nm-msg').textContent = NET.status || 'Could not reach that realm. Check the code, and that the host has the game open.'; } else if (NET.status) $('#nm-msg').textContent = NET.status; }, 500); }
    catch (e) { $('#nm-msg').textContent = e.message; }
  };
}
function showCode() {
  let el = document.createElement('div'); el.id = 'net-modal';
  el.innerHTML = `<div class="nm-box panel"><h2>Your realm is open</h2><p>Give your companion this code. They choose <b>Play Together</b>, then <b>Join</b>:</p><div class="nm-code">${NET.code}</div><p class="nm-small">Your castle stands in the west; theirs will rise in the east. Keep the game open while they join.</p><button id="nm-ok">Begin</button></div>`;
  document.body.appendChild(el); $('#nm-ok').onclick = () => el.remove();
}
function openTrade() {
  let el = $('#net-modal'); if (el) el.remove();
  el = document.createElement('div'); el.id = 'net-modal';
  const opts = ['gold', ...Object.keys(RES)].map(r => `<option value="${r}">${r === 'gold' ? 'Gold' : RES[r].name} (you have ${Math.floor(r === 'gold' ? SIM.gold : stockAvail(r))})</option>`).join('');
  el.innerHTML = `<div class="nm-box panel"><h2>Send goods to ${esc(NET.other)}</h2><p>An ox cart carries them along the road to their castle.</p>
    <div class="nm-row"><select id="tr-res">${opts}</select><input id="tr-amt" type="number" min="1" value="20" style="width:80px"></div>
    <div id="nm-msg"></div><div class="nm-row"><button id="tr-send">Send the cart</button><button id="nm-close" class="ghost">Close</button></div></div>`;
  document.body.appendChild(el);
  $('#nm-close').onclick = () => el.remove();
  $('#tr-send').onclick = () => { const err = netSendTrade($('#tr-res').value, +$('#tr-amt').value); if (err) { $('#nm-msg').textContent = err; playSound('error'); } else { playSound('click'); el.remove(); } };
}
