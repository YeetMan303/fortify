'use strict';
// ---------- Small threats: wolves from the wild woods, and the odd thief ----------
// Wolves lie about their dens. Now and then a hungry pack goes hunting for a villager.
// Soldiers (and the king, if he is out) fight them; archers shoot from the walls.
// A thief sometimes slips in from the road to rob the treasury and run for it.

const ENEMY = {
  wolf: { hp: 55, speed: 2.4, slow: 0.7, bite: 15, biteT: 1.1, name: 'Wolf' },
  thief: { hp: 40, speed: 1.8, slow: 1.8, name: 'Thief' },
};
const FIGHT = {
  spear: { aggro: 9, dmg: 22, rate: 1.0, range: 1.15 },
  sword: { aggro: 9, dmg: 34, rate: 1.0, range: 1.15 },
  knight: { aggro: 12, dmg: 46, rate: 1.1, range: 1.4 },
  guard: { aggro: 14, dmg: 18, rate: 1.0, range: 1.15 },
  archer: { aggro: 13, dmg: 15, rate: 1.6, range: 13, ranged: true },
  king: { aggro: 7, dmg: 30, rate: 0.9, range: 1.15 },
};
const THREAT = { arrows: [] };

function threatsOn() { return !SIM.settings.creative && SIM.settings.threats !== false; }

// ---------- setup ----------
function initThreats() {
  SIM.enemies = []; SIM.dens = [];
  SIM.huntT = DAY_SECONDS * (3 + rand() * 1.5); SIM.thiefT = DAY_SECONDS * (6 + rand() * 3);
  const R = mulberry32((W.seed | 0) + 4242), c = SIM.keep ? [SIM.keep.x + 5, SIM.keep.y + 5] : [MAP / 2, MAP / 2];
  const sites = (W.sites && W.sites.length) ? W.sites : [c];
  for (let tries = 0; SIM.dens.length < 6 && tries < 600; tries++) {
    const a = R() * Math.PI * 2, d = 105 + R() * 80, x = Math.round(c[0] + Math.cos(a) * d), y = Math.round(c[1] + Math.sin(a) * d);
    if (!inMap(x, y) || x < 6 || y < 6 || x > MAP - 6 || y > MAP - 6) continue;
    if (!walkable(x, y) || W.terr[idx(x, y)] === T.WATER) continue;
    if (sites.some(s => dist(x, y, s[0], s[1]) < 95)) continue;
    if (SIM.dens.some(o => dist(x, y, o.x, o.y) < 40)) continue;
    const den = { id: SIM.dens.length + 1, x, y, popT: DAY_SECONDS * 6 };
    SIM.dens.push(den);
    for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) spawnWolf(den);
  }
}
function spawnWolf(den) {
  const a = rand() * 6.28, r = 1 + rand() * 2.5;
  const e = { id: SIM.nextId++, kind: 'wolf', x: den.x + Math.cos(a) * r, y: den.y + Math.sin(a) * r, hp: ENEMY.wolf.hp, state: 'rest', den: den.id, path: [], t: rand() * 10, face: rand() < 0.5 ? 1 : -1, restT: rand() * 20, atkT: 0, fur: Math.floor(rand() * 3) };
  SIM.enemies.push(e); return e;
}
function denOf(e) { return SIM.dens.find(d => d.id === e.den); }

// ---------- helpers ----------
function people() {
  const out = [];
  for (const w of SIM.workers) if (!w.leaving && !w.gone) out.push(w);
  for (const s of SIM.soldiers) out.push(s);
  if (SIM.king && SIM.king.unit) out.push(SIM.king.unit);
  return out;
}
function nearestEnemy(x, y, r, onlyKind) {
  let best = null, bd = r;
  for (const e of SIM.enemies) { if (e.dead || (onlyKind && e.kind !== onlyKind)) continue; const d = dist(x, y, e.x, e.y); if (d < bd) { bd = d; best = e; } }
  return best;
}
function hurt(p, dmg, by) {
  if (p.hp === undefined) p.hp = 100;
  if (p.kind === 'sword' || p.kind === 'knight') dmg *= 0.5; // mail and plate
  p.hp -= dmg; p.hurtT = SIM.t;
  emit('blood', proj(p.x, p.y, (p.z || 0) + 8)[0], proj(p.x, p.y, (p.z || 0) + 8)[1], 3);
  if (p.hp > 0) return;
  if (p.kind === 'king') { kingSlain(by); return; }
  if (SIM.soldiers.includes(p)) {
    SIM.soldiers.splice(SIM.soldiers.indexOf(p), 1); if (UI.selSoldiers) UI.selSoldiers.delete(p.id);
    notify(`A ${SOLDIER_TYPES[p.kind].name.toLowerCase()} has fallen to ${by === 'thief' ? 'a thief' : 'the wolves'}.`, 'bad', 'soldier-dead');
  } else {
    killWorker(p, by);
  }
}
function killWorker(w, by) {
  unassign(w); cancelPlan(w);
  const i = SIM.workers.indexOf(w); if (i >= 0) SIM.workers.splice(i, 1);
  for (const o of SIM.workers) if (o.spouse === w.id) o.spouse = 0;
  if (UI.selWorker === w) closeInfo();
  notify(`${typeof fullName === 'function' ? fullName(w) : 'A villager'} was killed by ${by === 'thief' ? 'a thief' : 'wolves'}.`, 'bad');
  sound('starve');
}
function enemyPath(e, tx, ty) {
  const sx = clamp(Math.floor(e.x), 0, MAP - 1), sy = clamp(Math.floor(e.y), 0, MAP - 1);
  const p = findPath(sx, sy, (x, y) => Math.abs(x - tx) <= 1 && Math.abs(y - ty) <= 1 && walkable(x, y), tx, ty, 9000);
  e.path = p || []; e.direct = !p;
}
function stepEnemy(e, dt, speed, tx, ty) {
  let gx = tx, gy = ty;
  if (e.path.length) { gx = e.path[0][0] + 0.5; gy = e.path[0][1] + 0.5; }
  const dx = gx - e.x, dy = gy - e.y, d = Math.hypot(dx, dy), st = speed * dt;
  e.moving = d > 0.02; if (Math.abs(dx - dy) > 0.02) e.face = dx - dy > 0 ? 1 : -1;
  if (d <= st) { e.x = gx; e.y = gy; if (e.path.length) e.path.shift(); return; }
  const nx = e.x + dx / d * st, ny = e.y + dy / d * st;
  if (e.path.length || walkable(Math.floor(nx), Math.floor(ny))) { e.x = nx; e.y = ny; }
  else if (walkable(Math.floor(nx), Math.floor(e.y))) e.x = nx;
  else if (walkable(Math.floor(e.x), Math.floor(ny))) e.y = ny;
  else e.moving = false;
}

// ---------- the tick ----------
// a bell tower raises the alarm: every guard and idle soldier goes after the trouble for a while
function ringBell(what) {
  if (!SIM.buildings.some(b => b.type === 'belltower' && b.progress >= 1)) return;
  SIM.bellT = DAY_SECONDS * 1.5;
  setTimeout(() => sound('bell'), 400);
  notify(`The bell tower rings out: ${what}! Your guards and soldiers are on their way.`, 'warn', 'bell');
}
function threatsTick(dt) {
  if (!SIM.enemies) return;
  if (SIM.bellT > 0) SIM.bellT -= dt;
  if (threatsOn()) {
    if (SIM.day >= 3) { SIM.huntT -= dt; if (SIM.huntT <= 0) { SIM.huntT = DAY_SECONDS * (2.5 + rand() * 3); startHunt(); } }
    if (SIM.day >= 6) { SIM.thiefT -= dt; if (SIM.thiefT <= 0) { SIM.thiefT = DAY_SECONDS * (7 + rand() * 4); spawnThief(); } }
  }
  for (const den of SIM.dens) { den.popT -= dt; if (den.popT <= 0) { den.popT = DAY_SECONDS * 6; if (SIM.enemies.filter(e => e.den === den.id).length < 3) spawnWolf(den); } }
  for (const e of SIM.enemies) updateEnemy(e, dt);
  SIM.enemies = SIM.enemies.filter(e => !e.dead);
  defenders(dt);
  villagersFlee(dt);
  for (const a of THREAT.arrows) a.t += dt;
  THREAT.arrows = THREAT.arrows.filter(a => a.t < a.dur);
}
function startHunt() {
  const homes = SIM.dens.map(d => ({ d, ws: SIM.enemies.filter(e => e.den === d.id && e.kind === 'wolf' && e.hp > 25 && e.state === 'rest') })).filter(o => o.ws.length);
  if (!homes.length) return;
  const ppl = SIM.workers.filter(w => !w.leaving); if (!ppl.length) return;
  // the den nearest to someone out working the land
  let best = null, bd = 1e9;
  for (const o of homes) for (const w of ppl) { const d = dist(o.d.x, o.d.y, w.x, w.y); if (d < bd) { bd = d; best = o; } }
  const pack = best.ws.slice(0, 1 + Math.floor(rand() * Math.min(3, best.ws.length)));
  for (const e of pack) { e.state = 'hunt'; e.target = null; e.repath = 0; e.huntT = 0; }
  notify(pack.length > 1 ? `A pack of ${pack.length} wolves is coming out of the woods!` : 'A hungry wolf is prowling towards the village!', 'bad', 'wolves');
  sound('storm'); ringBell('wolves');
  if (typeof advisorSay === 'function') advisorSay('adv_wolves', 'Wolves, my lord! Send your soldiers to protect the villagers.');
}
function spawnThief() {
  if (!SIM.keep) return;
  const e = { id: SIM.nextId++, kind: 'thief', x: W.entry.x + 0.5, y: W.entry.y + 0.5, hp: ENEMY.thief.hp, state: 'sneak', path: [], t: 0, face: 1, loot: 0, repath: 0 };
  SIM.enemies.push(e);
  notify('A thief has been seen on the road, heading for your treasury!', 'warn', 'thief'); ringBell('a thief');
  if (typeof advisorSay === 'function') advisorSay('adv_thief', 'A thief is on the road, sire! Stop him before he reaches the treasury.');
}
function personAt(e, r) {
  let best = null, bd = r;
  for (const p of people()) { if (p.L) continue; const d = dist(e.x, e.y, p.x, p.y); if (d < bd) { bd = d; best = p; } }
  return best;
}
function updateEnemy(e, dt) {
  e.t += dt; e.atkT = Math.max(0, (e.atkT || 0) - dt);
  if (e.hp <= 0) {
    e.dead = true; const p = proj(e.x, e.y, 6); emit('puff', p[0], p[1], 6);
    if (e.kind === 'thief' && e.loot) { SIM.gold += e.loot; notify(`The thief is caught! ${e.loot} gold returned to the treasury.`, 'good'); }
    else if (e.kind === 'thief') notify('The thief has been stopped.', 'good', 'thief-dead');
    else notify('A wolf has been slain.', 'good', 'wolf-dead');
    return;
  }
  if (e.kind === 'thief') return updateThief(e, dt);
  const den = denOf(e);
  if (e.state === 'rest') {
    e.moving = false; e.restT -= dt;
    if (e.hp < ENEMY.wolf.hp) e.hp = Math.min(ENEMY.wolf.hp, e.hp + dt * 0.8);
    if (e.restT <= 0 && den) { e.restT = 15 + rand() * 30; e.state = 'roam'; const a = rand() * 6.28, r = 1 + rand() * 4; e.goal = [den.x + Math.cos(a) * r, den.y + Math.sin(a) * r]; e.path = []; }
    return;
  }
  if (e.state === 'roam') { stepEnemy(e, dt, ENEMY.wolf.slow, e.goal[0], e.goal[1]); if (dist(e.x, e.y, e.goal[0], e.goal[1]) < 0.2) { e.state = 'rest'; e.moving = false; } return; }
  if (e.state === 'home') {
    if (!den) { e.dead = true; return; }
    e.repath -= dt; if (e.repath <= 0) { e.repath = 3; enemyPath(e, den.x, den.y); }
    stepEnemy(e, dt, ENEMY.wolf.speed * 0.8, den.x + 0.5, den.y + 0.5);
    if (dist(e.x, e.y, den.x, den.y) < 2) { e.state = 'rest'; e.restT = 20; e.path = []; }
    return;
  }
  // hunting
  e.huntT = (e.huntT || 0) + dt;
  if (e.hp < 15 || e.huntT > DAY_SECONDS * 2.5 || !threatsOn()) { e.state = 'home'; e.repath = 0; return; }
  const near = personAt(e, 3);
  if (near) e.target = near;
  if (!e.target || e.target.hp <= 0 || (!SIM.workers.includes(e.target) && !SIM.soldiers.includes(e.target) && !(SIM.king && SIM.king.unit === e.target))) {
    // pick the nearest villager on the ground
    let best = null, bd = 1e9;
    for (const p of people()) { if (p.L) continue; const d = dist(e.x, e.y, p.x, p.y); if (d < bd) { bd = d; best = p; } }
    e.target = best; e.repath = 0; if (!best) { e.state = 'home'; return; }
  }
  const tg = e.target, d = dist(e.x, e.y, tg.x, tg.y);
  if (d < 0.9) {
    e.moving = false; e.face = tg.x - tg.y > e.x - e.y ? 1 : -1;
    if (e.atkT <= 0) { e.atkT = ENEMY.wolf.biteT; e.lunge = SIM.t; hurt(tg, tg.kind === 'king' ? 10 : SIM.soldiers.includes(tg) ? 11 : ENEMY.wolf.bite, 'wolf'); sound('click'); }
    return;
  }
  e.repath -= dt;
  if (e.repath <= 0 || (!e.path.length && !e.direct && d > 2)) { e.repath = 1.5; if (d > 2.5) enemyPath(e, Math.floor(tg.x), Math.floor(tg.y)); else { e.path = []; e.direct = true; } }
  stepEnemy(e, dt, ENEMY.wolf.speed, tg.x, tg.y);
}
function updateThief(e, dt) {
  const T0 = ENEMY.thief;
  if (e.state === 'sneak') {
    const sp = storagesOf('stockpile')[0], goal = sp ? [sp.x + 1, sp.y + BUILDINGS[sp.type].h] : [SIM.keep.x + 5, SIM.keep.y + 10];
    e.repath -= dt; if (e.repath <= 0) { e.repath = 4; enemyPath(e, goal[0], goal[1]); }
    stepEnemy(e, dt, T0.slow, goal[0] + 0.5, goal[1] + 0.5);
    if (dist(e.x, e.y, goal[0] + 0.5, goal[1] + 0.5) < 1.6) { e.state = 'steal'; e.stealT = 3; e.moving = false; }
  } else if (e.state === 'steal') {
    e.stealT -= dt; e.anim = 'hammer';
    if (e.stealT <= 0) {
      const g = Math.min(Math.floor(SIM.gold), 40 + Math.floor(rand() * 60)); SIM.gold -= g; e.loot = g; e.state = 'flee'; e.repath = 0; e.anim = null;
      notify(g ? `A thief stole ${g} gold! Catch him before he escapes!` : 'A thief found the treasury empty and runs off.', 'bad', 'thief-stole');
    }
  } else {
    e.repath -= dt; if (e.repath <= 0) { e.repath = 4; enemyPath(e, W.entry.x, W.entry.y); }
    stepEnemy(e, dt, T0.speed, W.entry.x + 0.5, W.entry.y + 0.5);
    if (dist(e.x, e.y, W.entry.x + 0.5, W.entry.y + 0.5) < 1.5) { e.dead = true; if (e.loot) notify(`The thief escaped with ${e.loot} gold.`, 'bad'); }
  }
}

// ---------- soldiers and the king fight back ----------
function defenders(dt) {
  const units = SIM.soldiers.slice(); if (SIM.king && SIM.king.unit) units.push(SIM.king.unit);
  for (const s of units) {
    const F = FIGHT[s.kind] || FIGHT.spear;
    s.atkT = Math.max(0, (s.atkT || 0) - dt);
    let e = s.engage ? SIM.enemies.find(q => q.id === s.engage && !q.dead && q.hp > 0) : null;
    if (!e) { s.engage = null; if (s.path.length && !s.chasing && !(s.order && s.order.t === 'beat')) continue; e = nearestEnemy(s.x, s.y, F.aggro * (SIM.bellT > 0 && !s.L ? 5 : 1)); if (!e) { s.chasing = false; continue; } if (!F.ranged && s.L) continue; }
    const d = dist(s.x, s.y, e.x, e.y);
    if (F.ranged) {
      if (d > F.range) { if (s.engage && !s.path.length) { pathSoldier(s, Math.floor(e.x), Math.floor(e.y), 0); s.chasing = true; } continue; }
      if (s.path.length && s.chasing) { s.path = []; s.chasing = false; }
      s.face = e.x - e.y > s.x - s.y ? 1 : -1;
      if (s.atkT <= 0) { s.atkT = F.rate; shootArrow(s, e, F.dmg); }
      continue;
    }
    if (d <= F.range) {
      if (s.path.length) s.path = []; s.chasing = false; s.moving = false; s.face = e.x - e.y > s.x - s.y ? 1 : -1;
      if (s.atkT <= 0) { s.atkT = F.rate; s.lunge = SIM.t; e.hp -= F.dmg; e.hurtT = SIM.t; const p = proj(e.x, e.y, 6); emit('blood', p[0], p[1], 3); sound('click'); if (e.kind === 'wolf' && e.state === 'rest') { e.state = 'hunt'; e.target = s; } }
    } else if (!s.L) {
      s.repathT = (s.repathT || 0) - dt;
      if (s.repathT <= 0 || !s.path.length) { s.repathT = 1; if (pathSoldier(s, Math.floor(e.x), Math.floor(e.y), 0)) s.chasing = true; }
    }
  }
}
function shootArrow(s, e, dmg) {
  const z0 = (s.z || 0) + 12, dur = 0.25 + dist(s.x, s.y, e.x, e.y) * 0.04;
  THREAT.arrows.push({ x0: s.x, y0: s.y, z0, e, x1: e.x, y1: e.y, t: 0, dur });
  setTimeout(() => { if (!e.dead && rand() < 0.85) { e.hp -= dmg; e.hurtT = SIM.t; if (e.kind === 'wolf' && e.state === 'rest') { e.state = 'hunt'; e.target = null; } } }, dur * 1000 / Math.max(1, SIM.speed || 1));
}
// villagers run for the fire when wolves come close, and heal when safe
function villagersFlee(dt) {
  if (!SIM.camp) return;
  for (const w of SIM.workers) {
    if (w.hp !== undefined && w.hp < 100) w.hp = Math.min(100, w.hp + dt * 1.5);
    const wolf = nearestEnemy(w.x, w.y, w.fleeing ? 9 : 6, 'wolf');
    const hunting = wolf && wolf.state === 'hunt';
    if (hunting && !w.fleeing && dist(w.x, w.y, SIM.camp.x, SIM.camp.y) > 4) {
      cancelPlan(w); w.fleeing = true;
      w.tasks = [{ t: 'goT', x: SIM.camp.x, y: SIM.camp.y, adj: true }, { t: 'wait', dur: 4 }, { t: 'fn', f: (q) => { q.fleeing = false; } }];
    } else if (!hunting && w.fleeing && !w.tasks.length) w.fleeing = false;
  }
  for (const s of SIM.soldiers) if (s.hp !== undefined && s.hp < 100 && !nearestEnemy(s.x, s.y, 10)) s.hp = Math.min(100, s.hp + dt * 2);
}

// ---------- the king falls ----------
function kingSlain(by) {
  if (SIM.over) return;
  SIM.over = true; SIM.speed = 0;
  const el = document.createElement('div'); el.id = 'gameover';
  el.innerHTML = `<div class="go-box panel"><h1>The King Has Fallen</h1><p>King ${SIM.king.name} was slain by ${by === 'thief' ? 'a thief' : 'wolves'} beyond his walls. His line is ended, and his realm passes into legend.</p>
    <div class="go-btns"><button data-go="load">Load last save</button><button data-go="title">Return to the title</button></div></div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (ev) => {
    const a = ev.target.dataset.go; if (!a) return;
    el.remove(); SIM.over = false;
    if (a === 'load') location.reload(); else { openTitle(); }
  });
  sound('starve');
}

// ---------- save ----------
function saveThreats() {
  return { dens: SIM.dens, huntT: SIM.huntT, thiefT: SIM.thiefT, enemies: (SIM.enemies || []).map(e => ({ id: e.id, kind: e.kind, x: +e.x.toFixed(2), y: +e.y.toFixed(2), hp: Math.round(e.hp), den: e.den, state: e.state === 'hunt' ? 'home' : e.state === 'steal' ? 'flee' : e.state, loot: e.loot || 0, fur: e.fur || 0, face: e.face })) };
}
function loadThreats(o) {
  if (!o) { initThreats(); return; }
  SIM.dens = o.dens || []; SIM.huntT = o.huntT || DAY_SECONDS * 3; SIM.thiefT = o.thiefT || DAY_SECONDS * 6;
  SIM.enemies = (o.enemies || []).map(e => Object.assign({ path: [], t: rand() * 10, restT: rand() * 20, atkT: 0, repath: 0, goal: [e.x, e.y] }, e));
}

// ---------- drawing ----------
const WOLF_FUR = [['#6e6a62', '#4a4640', '#9a948a'], ['#5a544c', '#3a3630', '#8a8278'], ['#7e766a', '#56504a', '#aaa196']];
function drawWolf(g, x, y, e) {
  const [c, dk, lt] = WOLF_FUR[e.fur || 0], f = e.face || 1, t = e.t || 0;
  g.save(); g.translate(x, y); g.scale(f * 1.4, 1.4);
  g.fillStyle = 'rgba(20,14,8,0.28)'; g.beginPath(); g.ellipse(0, 0.5, 8, 2.6, 0, 0, 7); g.fill();
  if (e.state === 'rest' && !e.moving) { // curled up asleep
    g.fillStyle = c; g.beginPath(); g.ellipse(0, -2.6, 6.5, 3.2, 0, 0, 7); g.fill();
    g.fillStyle = dk; g.beginPath(); g.ellipse(-0.5, -4, 5, 1.6, 0, 0, 7); g.fill();
    g.fillStyle = c; g.beginPath(); g.ellipse(5, -2, 2.6, 2, 0.3, 0, 7); g.fill(); // head tucked in
    g.fillStyle = dk; g.beginPath(); g.moveTo(5, -4); g.lineTo(6, -6); g.lineTo(6.8, -3.8); g.fill();
    g.fillStyle = lt; g.beginPath(); g.ellipse(-5, -1.5, 3.2, 1.4, -0.4, 0, 7); g.fill(); // tail wrapped round
    g.restore(); return;
  }
  const run = e.moving ? (e.state === 'hunt' || e.state === 'home' ? 1 : 0.5) : 0, ph = t * (run > 0.7 ? 16 : 9);
  const lunge = e.lunge && SIM.t - e.lunge < 0.25 ? 2 : 0;
  const bob = run ? Math.abs(Math.sin(ph)) * 1.2 : 0;
  // legs
  g.strokeStyle = dk; g.lineWidth = 1.5; g.lineCap = 'round';
  const legs = [[-4, 0], [-2.5, Math.PI], [3, Math.PI], [4.5, 0]];
  for (const [lx, o] of legs) { const sw = run ? Math.sin(ph + o) * 2.2 : 0; g.beginPath(); g.moveTo(lx + lunge * 0.5, -4 - bob); g.lineTo(lx + sw + lunge * 0.5, 0); g.stroke(); }
  // body
  g.fillStyle = c; g.beginPath(); g.ellipse(0 + lunge * 0.5, -5.2 - bob, 6, 2.6, 0, 0, 7); g.fill();
  g.fillStyle = dk; g.beginPath(); g.ellipse(-0.5 + lunge * 0.5, -6.6 - bob, 5, 1.2, 0, 0, 7); g.fill();
  g.fillStyle = lt; g.beginPath(); g.ellipse(1 + lunge * 0.5, -4.2 - bob, 4, 1, 0, 0, 7); g.fill();
  // tail
  g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.moveTo(-5.5, -5.6 - bob); g.quadraticCurveTo(-8.5, -5 - bob + Math.sin(ph) * 0.8, -9.5, -3 - bob); g.stroke();
  // head and snout
  const hx = 6.2 + lunge, hy = -7 - bob + (run ? 0.8 : 0);
  g.fillStyle = c; g.beginPath(); g.ellipse(hx, hy, 2.4, 2, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(hx + 1, hy - 0.6); g.lineTo(hx + 4.3, hy + 0.4); g.lineTo(hx + 1, hy + 1.4); g.fill();
  g.fillStyle = '#1a1410'; g.fillRect(hx + 3.8, hy - 0.1, 1, 0.9);
  g.fillStyle = dk; g.beginPath(); g.moveTo(hx - 1.2, hy - 1.2); g.lineTo(hx - 0.6, hy - 3.6); g.lineTo(hx + 0.6, hy - 1.4); g.fill();
  g.fillStyle = e.state === 'hunt' ? '#e8c040' : '#2a2018'; g.fillRect(hx + 0.6, hy - 0.9, 0.9, 0.8);
  g.restore();
}
function drawDen(g, x, y) {
  g.save(); g.translate(x, y); g.scale(1.6, 1.6);
  g.fillStyle = 'rgba(20,14,8,0.3)'; g.beginPath(); g.ellipse(0, 1, 16, 6, 0, 0, 7); g.fill();
  g.fillStyle = '#6a6258'; g.beginPath(); g.ellipse(-3, -4, 12, 7, 0, Math.PI, 0); g.fill();
  g.fillStyle = '#7e766a'; g.beginPath(); g.ellipse(4, -2, 9, 5, 0, Math.PI, 0); g.fill();
  g.fillStyle = '#1e1812'; g.beginPath(); g.ellipse(-1, -2, 5, 3.4, 0, Math.PI, 0); g.fill();
  g.strokeStyle = '#e6dcc4'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(7, 0); g.lineTo(11, -1.5); g.moveTo(-10, 1); g.lineTo(-7, 0); g.stroke();
  g.restore();
}
function drawHpBar(g, x, y, frac, foe) {
  if (frac >= 1) return;
  g.fillStyle = 'rgba(20,12,8,0.8)'; g.fillRect(x - 8, y, 16, 3);
  g.fillStyle = foe ? '#d0402a' : frac > 0.5 ? '#7ac050' : frac > 0.25 ? '#d8b040' : '#d04030'; g.fillRect(x - 7.5, y + 0.5, 15 * Math.max(0, frac), 2);
}
// drawables for the render list
function threatDrawables(L, R, Tp, B) {
  const out = [];
  if (!SIM.enemies) return out;
  for (const d of SIM.dens) { const p = proj(d.x + 0.5, d.y + 0.5, 0); if (p[0] > L - 30 && p[0] < R + 30 && p[1] > Tp - 30 && p[1] < B + 30) out.push({ k: vdepth(d.x + 0.5, d.y + 0.5) - 0.5, den: d }); }
  for (const e of SIM.enemies) { const p = proj(e.x, e.y, 0); if (p[0] > L - 20 && p[0] < R + 20 && p[1] > Tp - 20 && p[1] < B + 30) out.push({ k: vdepth(e.x, e.y), foe: e }); }
  return out;
}
function drawThreatItem(g, it) {
  if (it.den) { const p = proj(it.den.x + 0.5, it.den.y + 0.5, 0); drawDen(g, p[0], p[1]); return; }
  const e = it.foe, p = proj(e.x, e.y, 0), f0 = e.face; e.face = viewFace(e, p[0]);
  if (e.kind === 'wolf') drawWolf(g, p[0], p[1], e);
  else drawPerson(g, p[0], p[1], { id: e.id, tunic: '#2e2c30', hood: '#1e1c20', skin: '#c8946a', hair: '#2a1e14', t: e.t, face: e.face, moving: e.moving, anim: e.anim || (e.moving ? 'walk' : 'idle'), carry: e.loot ? 'flour' : null, noBeard: false });
  e.face = f0;
  drawHpBar(g, p[0], p[1] - (e.kind === 'wolf' ? 18 : 26), e.hp / ENEMY[e.kind].hp, true);
}
function drawArrows(g) {
  g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.2;
  for (const a of THREAT.arrows) {
    const u = a.t / a.dur, tx = a.e.dead ? a.x1 : a.e.x, ty = a.e.dead ? a.y1 : a.e.y;
    const x = a.x0 + (tx - a.x0) * u, y = a.y0 + (ty - a.y0) * u, z = a.z0 * (1 - u) + 6 * u + Math.sin(u * Math.PI) * 14;
    const p = proj(x, y, z), q = proj(a.x0 + (tx - a.x0) * Math.max(0, u - 0.08), a.y0 + (ty - a.y0) * Math.max(0, u - 0.08), a.z0 * (1 - u + 0.08) + 6 * (u - 0.08) + Math.sin(Math.max(0, u - 0.08) * Math.PI) * 14);
    g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(p[0], p[1]); g.stroke();
  }
}
// right-clicking a wolf or thief with soldiers (or the king) selected sends them after it
function pickEnemy(mx, my) {
  let best = null, bd = 1e9;
  for (const e of SIM.enemies || []) { const p = tileToScreen(e.x, e.y, 0, VW, VH); const dx = mx - p[0], dy = my - (p[1] - 6 * CAM.z), d = dx * dx + dy * dy; if (Math.abs(dx) < 12 * CAM.z && Math.abs(dy) < 12 * CAM.z && d < bd) { bd = d; best = e; } }
  return best;
}
