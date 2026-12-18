'use strict';
// ================= Boot, input and main loop =================
const view = $('#view'), ctx = view.getContext('2d');
const mini = $('#minimap');
let VW = innerWidth, VH = innerHeight, DPR = Math.min(2, devicePixelRatio || 1);
const INPUT = { keys: {}, mx: 0, my: 0, down: false, button: -1, dragStart: null, panning: false, lastPaint: null, moved: 0 };

function resize() {
  VW = innerWidth; VH = innerHeight; DPR = Math.min(2, devicePixelRatio || 1);
  view.width = VW * DPR; view.height = VH * DPR;
}
addEventListener('resize', resize);

// ---------- actions ----------
const ACTIONS = {
  setSpeed(s) {
    if (s === 0) SIM.paused = !SIM.paused;
    else { SIM.paused = false; SIM.speed = s; }
    playSound('click'); updateTopbar();
    netSpeed(); // in a shared realm, both lords keep the same pace
  },
  save() {
    try { localStorage.setItem('fortify_save', serialize()); toast('Your castle has been saved.', 'good'); }
    catch (e) { toast('Could not save: ' + e.message, 'bad'); }
  },
  load() {
    const s = localStorage.getItem('fortify_save');
    if (!s) return;
    try { deserialize(s); afterWorldChange(); toast('Castle loaded. Welcome back, my lord.', 'good'); advisorStart(false); }
    catch (e) { if (e.message === 'old-save') { toast('That save is from an older version of Fortify. Start a new castle.', 'warn'); return; } console.error(e); toast('That save could not be read.', 'bad'); }
  },
  showTitle() { openTitle(); },
};
SIM.hooks.autosave = () => { try { localStorage.setItem('fortify_save', serialize()); } catch (e) { } };
SIM.hooks.day = () => { if (UI.modal === 'ledger') renderModal(); };

function afterWorldChange() {
  closeInfo(); setTool(null); MINI.t = 0; FX.particles = [];
  centerOn(SIM.keep.x + 3, SIM.keep.y + 5); CAM.z = 1;
  buildCards(); updateTopbar();
}
let LAND = localStorage.getItem('fortify_land') || 'vale';
function setLand(l) { LAND = l; localStorage.setItem('fortify_land', l); document.querySelectorAll('#land-pick [data-land]').forEach(b => b.classList.toggle('on', b.dataset.land === l)); }
document.querySelectorAll('#land-pick [data-land]').forEach(b => b.addEventListener('click', () => setLand(b.dataset.land)));
setLand(LAND);
function startNew(creative) {
  if (NET.on) netLeave();
  newGame((Math.random() * 1e9) | 0, { creative, climate: LAND });
  afterWorldChange();
  closeTitle();
  advisorStart(true); // the advisor's book walks a new lord through the first steps
}
function openTitle() {
  UI.titleOpen = true; $('#title').classList.remove('hidden');
  let ok = false; try { ok = (JSON.parse(localStorage.getItem('fortify_save') || '{}').v || 0) >= 4; } catch (e) { }
  $('#b-continue').classList.toggle('hidden', !ok);
}
function closeTitle() { UI.titleOpen = false; $('#title').classList.add('hidden'); audioInit(); }

$('#b-new').addEventListener('click', () => { audioInit(); playSound('welcome'); startNew(false); });
$('#b-creative').addEventListener('click', () => { audioInit(); playSound('chime'); startNew(true); });
$('#b-continue').addEventListener('click', () => { audioInit(); closeTitle(); ACTIONS.load(); });
$('#b-help').addEventListener('click', () => { audioInit(); openModal('help'); });
$('#b-together').addEventListener('click', () => { audioInit(); openNetMenu(); });

// ---------- picking ----------
function pickWorker(mx, my) {
  let best = null, bd = 1e9;
  for (const w of SIM.workers) {
    const s = tileToScreen(w.x, w.y, 0, VW, VH);
    const dx = mx - s[0], dy = my - (s[1] - 9 * CAM.z);
    const d = dx * dx + dy * dy;
    if (Math.abs(dx) < 7 * CAM.z && Math.abs(dy) < 12 * CAM.z && d < bd) { bd = d; best = w; }
  }
  return best;
}
function pickBuilding(mx, my) {
  // test sprites front-to-back using their pixels
  const sx = (mx - VW / 2) / CAM.z + CAM.x, sy = (my - VH / 2) / CAM.z + CAM.y;
  const cands = SIM.buildings.concat([...FOREIGN.values()]).map(b => { const d = BUILDINGS[b.type]; return { b, k: footDepth(b.x, b.y, d.w, d.h, FLAT[b.type]) }; }).sort((a, b) => b.k - a.k);
  for (const { b } of cands) {
    const s = spriteForBuilding(b), d = BUILDINGS[b.type], o = footOrigin(b.x, b.y, d.w, d.h, 0), R = s.res || 1;
    const px = Math.floor((sx - (o[0] - s.ox)) * R), py = Math.floor((sy - (o[1] - s.oy)) * R);
    if (px < 0 || py < 0 || px >= s.c.width || py >= s.c.height) continue;
    if (!s.data) s.data = s.c.getContext('2d').getImageData(0, 0, s.c.width, s.c.height).data;
    if (s.data[(py * s.c.width + px) * 4 + 3] > 40) return b;
  }
  const [wx, wy] = screenToWorld(sx, sy);
  return buildingAt(Math.floor(wx), Math.floor(wy));
}
function hoverTile() {
  const [wx, wy] = screenToTile(INPUT.mx, INPUT.my, VW, VH);
  return [Math.floor(wx), Math.floor(wy), wx, wy];
}
// The point under the cursor, looking first at the tops of towers and walls (highest first), then the ground.
function orderPoint(mx, my) {
  const zs = [...new Set(Object.values(RAMPART_Z))].sort((a, b) => b - a);
  for (const z of zs) {
    const [wx, wy] = screenToTile(mx, my + z * CAM.z, VW, VH), x = Math.floor(wx), y = Math.floor(wy);
    const b = inMap(x, y) && rampartB(x, y);
    if (b && b.type !== 'stairs' && Math.abs(nodeZ(x, y, 1) - z) < 3) return { x, y, fx: wx, fy: wy, L: 1, z };
  }
  const [wx, wy] = screenToTile(mx, my, VW, VH);
  return { x: Math.floor(wx), y: Math.floor(wy), fx: wx, fy: wy, L: 0, z: 0 };
}
// castle pieces sit on a 2-cell grid so walls, towers and gates always line up
function castleSnap(type) { const d = BUILDINGS[type]; return d.cat === 'castle' && d.w % 2 === 0 ? 2 : 1; }
function toolOrigin(type, tx, ty) {
  const d = BUILDINGS[type], g = castleSnap(type);
  let x = tx - Math.floor((d.w - 1) / 2), y = ty - Math.floor((d.h - 1) / 2);
  if (g > 1) { x = Math.round(x / g) * g; y = Math.round(y / g) * g; }
  return [x, y];
}

function updateHover() {
  const [tx, ty] = hoverTile();
  UI.hover = [tx, ty];
  const tip = $('#cursor-tip');
  if (UI.tool && UI.tool.demolish) {
    UI.hoverB = pickBuilding(INPUT.mx, INPUT.my);
    if (UI.hoverB && (UI.hoverB.type === 'keep' || UI.hoverB.type === 'campfire')) UI.hoverB = null;
    tip.classList.add('hidden');
  } else if (UI.tool) {
    const [x, y] = toolOrigin(UI.tool.type, tx, ty);
    const c = canPlace(UI.tool.type, x, y);
    UI.ghostTiles = [[x, y, c.ok]];
    UI.hover = [x, y];
    if (!c.ok && inMap(tx, ty)) { tip.textContent = c.reason; tip.classList.remove('hidden'); tip.style.left = (INPUT.mx + 16) + 'px'; tip.style.top = (INPUT.my + 18) + 'px'; }
    else tip.classList.add('hidden');
  } else tip.classList.add('hidden');
}
function tryPlace(x, y, quiet) {
  const type = UI.tool.type;
  const c = canPlace(type, x, y);
  if (!c.ok) { if (!quiet) { playSound('error'); toast(c.reason, 'warn'); } return false; }
  const b = placeBuilding(type, x, y, { instant: true }); // buildings go up at once, as in the classic castle games
  if (b) {
    playSound(BUILDINGS[type].drag ? 'click' : 'place');
    const p = proj(x + BUILDINGS[type].w / 2, y + BUILDINGS[type].h / 2, 0);
    for (let k = 0; k < (BUILDINGS[type].drag ? 2 : 8); k++) emit('puff', p[0] + rr(-20, 20), p[1] + rr(-8, 8));
    MINI.t = 0; refreshCardAfford();
    return true;
  }
  return false;
}
function paintLine(x0, y0, x1, y1) {
  // Bresenham between drag samples so fast mouse moves don't leave gaps
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy, x = x0, y = y0;
  for (let n = 0; n < 200; n++) {
    if (UI.tool.demolish) { const b = buildingAt(x, y); if (b && BUILDINGS[b.type].drag) demolish(b, true); }
    else tryPlace(x, y, true);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

// ---------- wall lines ----------
function lineTiles(x0, y0, x1, y1, rect, step) {
  step = step || 1;
  if (step > 1) { // walk the line on the coarse grid of the piece's size
    const sx = Math.floor(x0 / step), sy = Math.floor(y0 / step);
    return lineTiles(sx, sy, Math.floor(x1 / step), Math.floor(y1 / step), rect).map(([x, y]) => [x * step, y * step]);
  }
  const out = [];
  if (rect) {
    const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
    for (let x = xa; x <= xb; x++) { out.push([x, ya]); if (yb !== ya) out.push([x, yb]); }
    for (let y = ya + 1; y < yb; y++) { out.push([xa, y]); if (xb !== xa) out.push([xb, y]); }
    return out.slice(0, 400);
  }
  // 4-connected so every segment joins up into a walkable wall
  let x = x0, y = y0, ix = 0, iy = 0;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  out.push([x, y]);
  while ((ix < dx || iy < dy) && out.length < 300) {
    if (dy === 0 || (ix < dx && (0.5 + ix) / dx < (0.5 + iy) / dy)) { x += sx; ix++; } else { y += sy; iy++; }
    out.push([x, y]);
  }
  return out;
}
function updateLinePreview(shift) {
  if (!INPUT.lineStart) return;
  const [tx, ty] = hoverTile(), type = UI.tool.type, cost = BUILDINGS[type].cost;
  let afford = Infinity;
  if (!SIM.settings.creative) for (const r in cost) afford = Math.min(afford, Math.floor(stockAvail(r) / cost[r]));
  let n = 0;
  UI.linePreview = lineTiles(INPUT.lineStart[0], INPUT.lineStart[1], tx, ty, shift, BUILDINGS[type].w).filter(([x, y]) => { const o = buildingAt(x, y); return !(o && o.type === type); }).map(([x, y]) => {
    const c = canPlace(type, x, y); const ok = c.ok && n < afford; if (c.ok) n++;
    return [x, y, ok];
  });
  const good = UI.linePreview.filter(t => t[2]).length, bad = UI.linePreview.length - good;
  const tip = $('#cursor-tip');
  tip.innerHTML = `${good} ${BUILDINGS[type].name.toLowerCase()}${good === 1 ? '' : 's'} · ${costHtml(Object.fromEntries(Object.entries(cost).map(([r, v]) => [r, v * good])))}${bad ? ` <span style="color:#ff9a80">(${bad} blocked)</span>` : ''}`;
  tip.classList.remove('hidden'); tip.style.left = (INPUT.mx + 16) + 'px'; tip.style.top = (INPUT.my + 18) + 'px';
}
function commitLine() {
  let placed = 0;
  for (const [x, y, ok] of UI.linePreview || []) if (ok && tryPlace(x, y, true)) placed++;
  if (placed) playSound('place'); else if ((UI.linePreview || []).length) { playSound('error'); toast('Nothing could be built there.', 'warn'); }
  UI.linePreview = null; INPUT.lineStart = null; $('#cursor-tip').classList.add('hidden');
}

// ---------- soldiers ----------
function pickKing(mx, my) {
  if (!SIM.king || !SIM.keep) return false;
  const [x, y, z] = kingPos(), p = tileToScreen(x, y, z, VW, VH);
  return Math.abs(mx - p[0]) < 9 * CAM.z && Math.abs(my - (p[1] - 11 * CAM.z)) < 14 * CAM.z;
}
function pickSoldier(mx, my) {
  let best = null, bd = 1e9;
  for (const s of SIM.soldiers) {
    const p = tileToScreen(s.x, s.y, s.z, VW, VH);
    const dx = mx - p[0], dy = my - (p[1] - 10 * CAM.z), d = dx * dx + dy * dy;
    if (Math.abs(dx) < 8 * CAM.z && Math.abs(dy) < 13 * CAM.z && d < bd) { bd = d; best = s; }
  }
  return best;
}
function selectedSoldiers() { return SIM.soldiers.filter(s => UI.selSoldiers.has(s.id)); }
function issueOrder() {
  const group = selectedSoldiers(); if (!group.length) return;
  const foe = pickEnemy(INPUT.mx, INPUT.my);
  if (foe) { for (const s of group) { s.engage = foe.id; s.path = []; } FX.marks.push({ x: foe.x - 0.5, y: foe.y - 0.5, z: 0, t: 0, patrol: true }); playSound('click'); toast(`Attack the ${ENEMY[foe.kind].name.toLowerCase()}!`); return; }
  const op = orderPoint(INPUT.mx, INPUT.my), tx = op.x, ty = op.y;
  if (!inMap(tx, ty)) return;
  const patrol = UI.patrolPending; UI.patrolPending = false;
  const r = patrol ? orderPatrol(group, tx, ty) : orderMove(group, tx, ty, op.L, false, [op.fx, op.fy]);
  const onWall = op.L === 1;
  FX.marks.push({ x: op.fx - 0.5, y: op.fy - 0.5, z: op.z, t: 0, patrol });
  if (r.failed) { playSound('error'); toast(onWall ? `${r.failed} soldier${r.failed > 1 ? 's' : ''} cannot reach that wall. Build stairs or a gatehouse.` : `${r.failed} soldier${r.failed > 1 ? 's' : ''} cannot get there.`, 'warn'); }
  else playSound('click');
  renderInfo();
}

// ---------- mouse ----------
view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('mousedown', (e) => {
  audioInit();
  INPUT.mx = e.clientX; INPUT.my = e.clientY; updateHover();
  INPUT.down = true; INPUT.button = e.button; INPUT.dragStart = [e.clientX, e.clientY, CAM.x, CAM.y]; INPUT.moved = 0;
  if (e.button === 2) return; // acts on release unless dragged (pan)
  if (e.button === 1) { INPUT.panning = true; return; }
  if (e.button === 0 && UI.tool && !UI.titleOpen) {
    if (UI.tool.demolish) {
      const b = pickBuilding(e.clientX, e.clientY);
      if (b && BUILDINGS[b.type].drag) { INPUT.lastPaint = [b.x, b.y]; demolish(b); MINI.t = 0; }
      else if (b && demolish(b)) { MINI.t = 0; if (UI.selected === b) closeInfo(); }
      return;
    }
    const d = BUILDINGS[UI.tool.type];
    const [tx, ty] = hoverTile();
    const [x, y] = toolOrigin(UI.tool.type, tx, ty);
    if (d.line) { INPUT.lineStart = [tx, ty]; updateLinePreview(e.shiftKey); }
    else if (d.drag) { INPUT.lastPaint = [tx, ty]; tryPlace(tx, ty, false); }
    else tryPlace(x, y, false);
  }
});
addEventListener('mousemove', (e) => {
  INPUT.mx = e.clientX; INPUT.my = e.clientY;
  if (INPUT.down && INPUT.dragStart) {
    const dx = e.clientX - INPUT.dragStart[0], dy = e.clientY - INPUT.dragStart[1];
    INPUT.moved = Math.max(INPUT.moved, Math.abs(dx) + Math.abs(dy));
    const painting = UI.tool && INPUT.button === 0 && (UI.tool.demolish || BUILDINGS[UI.tool.type].drag);
    if (INPUT.panning || INPUT.button === 1 || (INPUT.button === 2 && INPUT.moved > 6)) {
      CAM.x = INPUT.dragStart[2] - dx / CAM.z; CAM.y = INPUT.dragStart[3] - dy / CAM.z; INPUT.panning = true; clampCam();
    } else if (INPUT.button === 0 && !UI.tool && INPUT.moved > 6 && !UI.titleOpen) {
      UI.box = [INPUT.dragStart[0], INPUT.dragStart[1], e.clientX, e.clientY];
    } else if (INPUT.lineStart) {
      updateLinePreview(e.shiftKey);
    } else if (painting && INPUT.lastPaint) {
      const [tx, ty] = hoverTile();
      if (tx !== INPUT.lastPaint[0] || ty !== INPUT.lastPaint[1]) { paintLine(INPUT.lastPaint[0], INPUT.lastPaint[1], tx, ty); INPUT.lastPaint = [tx, ty]; MINI.t = 0; }
    }
  }
  if (e.target === view) { if (!UI.tool) hideTip(); if (!INPUT.lineStart) updateHover(); }
});
addEventListener('mouseup', (e) => {
  if (INPUT.lineStart && e.button === 0) commitLine();
  else if (INPUT.down && e.button === 0 && UI.box) {
    const [x0, y0, x1, y1] = UI.box; UI.box = null;
    const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
    if (!e.shiftKey) UI.selSoldiers.clear();
    for (const s of SIM.soldiers) { const p = tileToScreen(s.x, s.y, s.z, VW, VH); if (p[0] >= xa && p[0] <= xb && p[1] - 8 >= ya && p[1] - 8 <= yb) UI.selSoldiers.add(s.id); }
    if (UI.selSoldiers.size) { openSoldierInfo(); playSound('click'); } else closeInfo();
  } else if (INPUT.down && e.button === 0 && !INPUT.panning && !UI.tool && e.target === view && !UI.titleOpen) {
    const s = pickSoldier(e.clientX, e.clientY);
    if (!s && pickKing(e.clientX, e.clientY)) { openKingInfo(); playSound('click'); }
    else if (s) {
      if (e.shiftKey) { UI.selSoldiers.has(s.id) ? UI.selSoldiers.delete(s.id) : UI.selSoldiers.add(s.id); }
      else { UI.selSoldiers.clear(); UI.selSoldiers.add(s.id); }
      openSoldierInfo(); playSound('click');
    } else {
      const w = pickWorker(e.clientX, e.clientY);
      if (w) { openWorkerInfo(w); playSound('click'); }
      else { const b = pickBuilding(e.clientX, e.clientY); if (b && b.foreign) { toast(`${b.owner || 'Your companion'}'s ${BUILDINGS[b.type].name}`); closeInfo(); } else if (b) { openInfo(b); playSound('click'); } else closeInfo(); }
    }
  } else if (INPUT.down && e.button === 2 && !INPUT.panning && !UI.titleOpen) {
    if (UI.tool) setTool(null);
    else if (UI.selKing) kingOrder();
    else if (UI.selSoldiers.size) issueOrder();
    else closeInfo();
  }
  INPUT.down = false; INPUT.panning = false; INPUT.lastPaint = null; INPUT.dragStart = null; UI.box = null;
});
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  const before = screenToTile(e.clientX, e.clientY, VW, VH);
  const nz = clamp(CAM.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12), 0.45, 2.4);
  CAM.z = nz;
  const after = screenToTile(e.clientX, e.clientY, VW, VH);
  const pb = proj(before[0], before[1], 0), pa = proj(after[0], after[1], 0);
  CAM.x += pb[0] - pa[0]; CAM.y += pb[1] - pa[1]; clampCam();
}, { passive: false });
function clampCam() {
  const minX = -MAP * WHW, maxX = MAP * WHW, minY = 0, maxY = MAP * WTH;
  CAM.x = clamp(CAM.x, minX, maxX); CAM.y = clamp(CAM.y, minY - 100, maxY);
}
// minimap navigation
function miniNav(e) { const r = mini.getBoundingClientRect(); const [sx, sy] = minimapToWorldScreen((e.clientX - r.left) * mini.width / r.width, (e.clientY - r.top) * mini.height / r.height); CAM.x = sx; CAM.y = sy; clampCam(); }
let miniDown = false;
mini.addEventListener('mousedown', (e) => { miniDown = true; miniNav(e); });
addEventListener('mousemove', (e) => { if (miniDown) miniNav(e); });
addEventListener('mouseup', () => { miniDown = false; });

// ---------- keyboard ----------
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  INPUT.keys[e.key.toLowerCase()] = true;
  if (UI.titleOpen && !UI.modal) return;
  const k = e.key.toLowerCase();
  if ((k === 'q' || k === 'e') && !UI.titleOpen && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) { setRotation(ROT + (k === 'e' ? 1 : -1)); e.preventDefault(); return; }
  if (k === 'escape') {
    if (UI.modal) closeModal(); else if (INPUT.lineStart) { UI.linePreview = null; INPUT.lineStart = null; } else if (UI.tool) setTool(null); else if (UI.patrolPending) UI.patrolPending = false; else if (UI.selected || UI.selWorker || UI.selSoldiers.size) closeInfo(); else openModal('menu');
  }
  if (UI.titleOpen) return;
  if (k === ' ') { e.preventDefault(); ACTIONS.setSpeed(0); }
  if (e.key === 'Tab') { e.preventDefault(); if (UI.dropBar) UI.dropBar(!$('#bottom').classList.contains('dropped')); }
  if (k === '1') ACTIONS.setSpeed(1); if (k === '2') ACTIONS.setSpeed(2); if (k === '3') ACTIONS.setSpeed(4);
  if (k === 'h') centerOn(SIM.keep.x + 3, SIM.keep.y + 5);
  if (k === 'l') UI.modal === 'ledger' ? closeModal() : openModal('ledger');
  if (k === 'i') UI.modal === 'stores' ? closeModal() : openModal('stores');
  if (k === 'm') UI.modal === 'market' ? closeModal() : openModal('market');
  if (k === 'f' && SIM.soldiers.length) { UI.selSoldiers = new Set(SIM.soldiers.map(q => q.id)); openSoldierInfo(); playSound('click'); }
  if (k === 'x') setTool(UI.tool && UI.tool.demolish ? null : { demolish: true });
  if ((k === 'delete' || k === 'backspace') && UI.selected) { demolish(UI.selected); closeInfo(); }
  if (k === 'p' && UI.selected && BUILDINGS[UI.selected.type].workers) { setPaused(UI.selected, !UI.selected.paused); renderInfo(); }
  if (e.key === 'F9') { ACTIONS.save(); }
});
addEventListener('keyup', (e) => { INPUT.keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { INPUT.keys = {}; });

// ---------- loop ----------
let last = performance.now(), uiT = 0, infoT = 0, modalT = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  let simDt = 0;
  if (!SIM.paused && !(UI.modal && UI.modal !== 'ledger' && UI.modal !== 'stores')) {
    simDt = dt * (UI.titleOpen ? 1 : SIM.speed);
    let left = simDt;
    while (left > 0) { const s = Math.min(0.05, left); simStep(s); left -= s; }
    advisorTick(dt); netTick(simDt);
  }
  // keyboard pan
  const K = INPUT.keys, ps = 700 * dt / CAM.z;
  if (!UI.titleOpen) {
    if (K['a'] || K['arrowleft']) CAM.x -= ps; if (K['d'] || K['arrowright']) CAM.x += ps;
    if (K['w'] || K['arrowup']) CAM.y -= ps; if (K['s'] || K['arrowdown']) CAM.y += ps;
    // Q and E turn the view (zoom is on the mouse wheel)
    clampCam();
  } else {
    CAM.x += Math.sin(now / 9000) * 8 * dt; CAM.y += Math.cos(now / 11000) * 4 * dt;
  }
  fxUpdate(dt, simDt);
  render(ctx, VW, VH, DPR, UI);
  drawMinimap(mini, VW, VH);
  ambientTick(dt, UI.dayNight && nightAmount() > 0.5);
  uiT += dt; infoT += dt; modalT += dt;
  if (uiT > 0.2) { uiT = 0; updateTopbar(); refreshCardAfford(); if (UI.tool && !INPUT.down) updateHover(); }
  if (infoT > 0.4) { infoT = 0; if (UI.selected || UI.selWorker) renderInfo(); }
  if (modalT > 0.8) { modalT = 0; if (UI.modal === 'ledger' || UI.modal === 'stores' || UI.modal === 'market') renderModal(); }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
(function boot() {
  resize();
  try { const p = JSON.parse(localStorage.getItem('fortify_prefs') || '{}'); if (p.sound === false) AUDIO.on = false; if (p.music === false) AUDIO.music = false; if (p.dayNight === false) UI.dayNight = false; } catch (e) { }
  initArt();
  initClouds();
  buildTopbar();
  buildCats();
  bindUI(ACTIONS);
  newGame((Math.random() * 1e9) | 0, {});
  centerOn(SIM.keep.x + 3, SIM.keep.y + 5); CAM.z = 1.1;
  openTitle();
  updateTopbar();
  requestAnimationFrame(frame);
})();

// ---------- commanding the king ----------
function kingOrder() {
  const foe = pickEnemy(INPUT.mx, INPUT.my);
  if (foe) { const u = kingTakeField(); u.engage = foe.id; u.homing = false; playSound('click'); toast(`King ${SIM.king.name} draws his sword!`); renderInfo(); return; }
  const op = orderPoint(INPUT.mx, INPUT.my); if (!inMap(op.x, op.y)) return;
  const kb = buildingAt(op.x, op.y);
  if (kb && kb.type === 'keep') { if (kingReturn()) { toast(`King ${SIM.king.name} returns to his keep.`); playSound('click'); } renderInfo(); return; }
  const u = kingTakeField();
  const r = orderMove([u], op.x, op.y, op.L, false, [op.fx, op.fy]);
  FX.marks.push({ x: op.fx - 0.5, y: op.fy - 0.5, z: op.z, t: 0 });
  if (r.failed) { playSound('error'); toast(op.L ? 'The king cannot reach that wall. Build stairs or a gatehouse.' : 'The king cannot get there.', 'warn'); }
  else playSound('click');
  renderInfo();
}

// ---------- turning the camera ----------
function setRotation(r) {
  const [wx, wy] = screenToWorld(CAM.x, CAM.y);
  W.chunkSets = W.chunkSets || {};
  W.chunkSets[ROT] = { chunks: W.chunks, dirty: W.chunkDirty };
  ROT = ((r % 4) + 4) % 4;
  rebuildView();
  const cs = W.chunkSets[ROT];
  if (cs) { W.chunks = cs.chunks; W.chunkDirty = cs.dirty; }
  else { W.chunks = W.chunks.map(() => null); W.chunkDirty = W.chunkDirty.map(() => true); }
  const p = proj(wx, wy, 0); CAM.x = p[0]; CAM.y = p[1]; clampCam();
  // paint what is on screen straight away
  const z = CAM.z, L = CAM.x - VW / 2 / z, R = CAM.x + VW / 2 / z, Tp = CAM.y - VH / 2 / z, B = CAM.y + VH / 2 / z;
  for (let cy = 0; cy < W.nc; cy++) for (let cx = 0; cx < W.nc; cx++) {
    const b = chunkBounds(cx, cy), k = cy * W.nc + cx;
    if (b.left > R || b.left + b.w < L || b.top > B || b.top + b.h < Tp - 200) continue;
    if (!W.chunks[k] || W.chunkDirty[k]) renderChunk(cx, cy);
  }
  MINI.t = 0; playSound('click');
  const el = $('#rot-label'); if (el) el.textContent = ['North', 'East', 'South', 'West'][ROT];
}

$('#rot-l').addEventListener('click', () => setRotation(ROT - 1));
$('#rot-r').addEventListener('click', () => setRotation(ROT + 1));
