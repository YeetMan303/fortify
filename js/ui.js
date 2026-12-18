'use strict';
// ================= DOM interface =================
const UI = {
  tool: null, selected: null, selWorker: null, hover: null, hoverB: null, ghostTiles: [], cat: 'town',
  dayNight: true, modal: null, titleOpen: true, confirmDemolish: 0,
  selSoldiers: new Set(), patrolPending: false, box: null, linePreview: null,
};
const $ = (s) => document.querySelector(s);
const RI = (k) => `<img class="ri" src="${ART.resIcons[k]}">`;
const NAMES_M = ['Aldous', 'Bartram', 'Cedric', 'Dunstan', 'Edmund', 'Godric', 'Hugh', 'Osric', 'Piers', 'Roland', 'Simon', 'Thurstan', 'Walter', 'Wystan', 'Ralf', 'Gilbert', 'Amis', 'Hamo'];
const NAMES_F = ['Agnes', 'Beatrice', 'Cecily', 'Edith', 'Emma', 'Godiva', 'Isolde', 'Joan', 'Matilda', 'Maud', 'Rohese', 'Sabina', 'Alys', 'Avice', 'Elinor', 'Hawise'];
const SURN = ['Ashby', 'Brook', 'Carter', 'Fletcher', 'Hayward', 'Miller', 'Thatcher', 'Wood', 'Cooper', 'Fuller', 'Marsh', 'Tanner', 'Webb', 'Greene', 'Hollis'];
function workerName(w) { return fullName(w); }

function costHtml(cost, check) {
  const parts = [];
  for (const r in cost) {
    const ok = !check || stockAvail(r) >= cost[r];
    parts.push(`<span class="${ok ? '' : 'no'}"><img src="${ART.resIcons[r] || ART.resIcons.gold}">${cost[r]}</span>`);
  }
  return parts.length ? parts.join('') : '<span>Free</span>';
}

// ---------- build ribbon ----------
function buildCats() {
  $('#cats').innerHTML = CATEGORIES.map(c => `<button data-cat="${c.id}" class="${UI.cat === c.id ? 'on' : ''}">${c.name}</button>`).join('');
  buildCards();
}
function buildCards() {
  const ids = Object.keys(BUILDINGS).filter(k => BUILDINGS[k].cat === UI.cat);
  $('#cards').innerHTML = ids.map(id => {
    const d = BUILDINGS[id];
    return `<div class="card ${UI.tool && UI.tool.type === id ? 'sel' : ''} ${canAfford(d.cost) ? '' : 'poor'}" data-b="${id}"><img src="${spriteIcon(id)}"><div class="cn">${d.name}</div></div>`;
  }).join('');
}
function refreshCardAfford() {
  document.querySelectorAll('.card').forEach(el => {
    const d = BUILDINGS[el.dataset.b];
    el.classList.toggle('poor', !canAfford(d.cost));
    el.classList.toggle('sel', !!(UI.tool && UI.tool.type === el.dataset.b));
  });
}
function cardTip(id) {
  const d = BUILDINGS[id];
  const meta = [];
  if (d.workers) meta.push(`Workers: ${d.workers}`);
  if (d.housing) meta.push(`Houses ${d.housing}`);
  if (d.storage) meta.push(`Holds ${d.storage.cap}`);
  if (d.job && d.job.kind === 'process') meta.push(`${RES[d.job.in].name} → ${RES[d.job.out].name}`);
  if (d.job && d.job.kind === 'pie') meta.push('Flour + apples or peaches → pies');
  if (d.fills) meta.push('Uses ' + d.fills.map(r => RES[r].name.toLowerCase()).join(', '));
  if (d.job && d.job.kind === 'fish') meta.push('Catches fish');
  if (d.job && (d.job.kind === 'farm' || d.job.kind === 'extract' || d.job.kind === 'tree')) meta.push(`Produces ${RES[d.job.out].name.toLowerCase()}`);
  if (d.drag) meta.push('Click and drag to paint');
  return `<h4>${d.name}</h4><div class="cost">${costHtml(d.cost, true)}</div><div class="d">${d.desc}</div>${meta.length ? `<div class="meta">${meta.join(' · ')}</div>` : ''}`;
}
function selectTool(id) {
  if (UI.tool && UI.tool.type === id) { setTool(null); return; }
  setTool({ type: id });
  playSound('click');
}
function setTool(t) {
  UI.tool = t; UI.ghostTiles = []; UI.linePreview = null; if (typeof INPUT !== 'undefined') INPUT.lineStart = null;
  $('#t-demolish').classList.toggle('on', !!(t && t.demolish));
  refreshCardAfford();
  $('#view').style.cursor = t ? 'crosshair' : 'default';
  if (!t) $('#cursor-tip').classList.add('hidden');
}

// ---------- top bar ----------
const TOP_RES = ['gold', 'pop', 'food', 'wood', 'stone', 'iron'];
function buildTopbar() {
  $('#resbar').innerHTML = TOP_RES.map(k => `<div class="res" id="res-${k}" data-tip="res-${k}"><img src="${ART.resIcons[k]}"><b>0</b><small></small></div>`).join('')
    + `<div class="res" id="res-ale" data-tip="res-ale"><img src="${ART.resIcons.ale}"><b>0</b></div>`;
  document.querySelectorAll('img[data-ri]').forEach(im => { im.src = ART.resIcons[im.dataset.ri]; });
}
function setRes(k, val, small, warn) {
  const el = $('#res-' + k); if (!el) return;
  el.querySelector('b').textContent = val;
  const s = el.querySelector('small'); if (s) s.textContent = small || '';
  el.classList.toggle('warn', !!warn);
}
function updateTopbar() {
  const pop = population(), cap = housingCap();
  setRes('gold', fmt(SIM.gold), '', SIM.gold < 20);
  setRes('pop', pop, '/' + cap, pop >= cap);
  const food = FOODS.reduce((s, r) => s + stockTotal(r), 0), fm = foodMonths();
  setRes('food', Math.floor(food), fm === Infinity ? '' : (fm > 24 ? '24+ mo' : fm.toFixed(1) + ' mo'), fm < 2 || SIM.starving);
  for (const r of ['wood', 'stone', 'iron', 'ale']) setRes(r, SIM.settings.creative && r !== 'ale' ? '∞' : Math.floor(stockTotal(r)));
  const P = SIM.popularity;
  $('#pm-fill').style.width = (100 - P) + '%';
  $('#pm-mark').style.left = 'calc(' + clamp(SIM.happyTarget * 0.7 + SIM.loyTarget * 0.3, 0, 100) + '% - 1px)';
  $('#pm-val').textContent = Math.round(P);
  const tgt = SIM.happyTarget * 0.7 + SIM.loyTarget * 0.3;
  const tr = $('#pm-trend');
  if (tgt > P + 1.5) { tr.textContent = '▲'; tr.className = 'up'; } else if (tgt < P - 1.5) { tr.textContent = '▼'; tr.className = 'down'; } else { tr.textContent = ''; }
  $('#rep-label').textContent = reputationLabel();
  $('#mb-h').style.width = SIM.rep.happiness + '%'; $('#mb-f').style.width = SIM.rep.fear + '%'; $('#mb-l').style.width = SIM.rep.loyalty + '%';
  $('#date').textContent = dateLabel() + (SIM.settings.creative ? ' · Creative' : '');
  document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', (SIM.paused ? 0 : SIM.speed) === +b.dataset.speed));
  const hasMarket = SIM.buildings.some(b => b.type === 'market' && b.progress >= 1);
  $('[data-open="market"]').style.opacity = hasMarket ? 1 : 0.5;
}
function topTip(key) {
  const pop = population(), cap = housingCap();
  switch (key) {
    case 'res-gold': { const g = pop * POLICY.tax[SIM.policy.tax].gold; return `<h4>Treasury</h4><div class="d">${Math.floor(SIM.gold)} gold. Taxes bring in about <b>${g.toFixed(0)}</b> gold per month (${POLICY.tax[SIM.policy.tax].name}).</div>`; }
    case 'res-pop': { const idle = SIM.workers.filter(w => !w.job && !w.leaving).length; return `<h4>Population</h4><div class="d">${pop} villagers, homes for ${cap}.<br>${idle} idle at the gathering fire.<br>${SIM.migRate > 0 ? 'People are arriving.' : SIM.migRate < 0 ? 'People are leaving!' : (pop >= cap ? 'No room for newcomers: build homes.' : 'Popularity must exceed 60 for newcomers.')}</div>`; }
    case 'res-food': { const fm = foodMonths(); return `<h4>Food</h4><div class="d">${FOODS.map(r => `${RES[r].name}: ${Math.floor(stockTotal(r))}`).join('<br>')}<br>Lasts ${fm === Infinity ? 'forever (no rations)' : fm.toFixed(1) + ' months'} at ${POLICY.ration[SIM.policy.ration].name.toLowerCase()} rations.</div>`; }
    case 'popularity': return `<h4>Popularity ${Math.round(SIM.popularity)}</h4><div class="d">70% happiness, 30% loyalty. Above 60 newcomers arrive if there are free homes; below 40 people leave. The white mark shows where it is heading.<br><br>Open the <b>Ledger</b> (L) for every reason.</div>`;
    case 'happiness': return `<h4>Happiness ${Math.round(SIM.rep.happiness)}</h4><div class="d">Quality of life today: food, taxes, homes, ale, faith, health and safety.</div>`;
    case 'fear': return `<h4>Fear ${Math.round(SIM.rep.fear)}</h4><div class="d">Intimidation. Speeds up work, but above 35 it lowers happiness and erodes loyalty.</div>`;
    case 'loyalty': return `<h4>Loyalty ${Math.round(SIM.rep.loyalty)}</h4><div class="d">Slow-moving trust in your rule. Follows happiness over months; harsh rule wears it down.</div>`;
    default: if (key.startsWith('res-')) { const r = key.slice(4); return `<h4>${RES[r].name}</h4><div class="d">${Math.floor(stockTotal(r))} in storage.</div>`; }
  }
  return '';
}

// ---------- toasts ----------
function toast(text, kind) {
  const el = document.createElement('div'); el.className = 'toast ' + (kind || ''); el.textContent = text;
  const box = $('#toasts'); box.appendChild(el);
  while (box.children.length > 5) box.removeChild(box.firstChild);
  setTimeout(() => el.classList.add('out'), 6500); setTimeout(() => el.remove(), 7200);
}
SIM.hooks.notice = (t, k) => toast(t, k);

// ---------- info panel ----------
function openInfo(b) { UI.selected = b; UI.selWorker = null; UI.selKing = false; UI.confirmDemolish = 0; renderInfo(); $('#info').classList.remove('hidden'); }
function openWorkerInfo(w) { UI.selWorker = w; UI.selected = null; UI.selKing = false; renderInfo(); $('#info').classList.remove('hidden'); }
function openKingInfo() { UI.selKing = true; UI.selWorker = null; UI.selected = null; UI.selSoldiers.clear(); renderInfo(); $('#info').classList.remove('hidden'); }
function closeInfo() { UI.selKing = false; UI.selected = null; UI.selWorker = null; UI.selSoldiers.clear(); UI.patrolPending = false; $('#info').classList.add('hidden'); }
function openSoldierInfo() { UI.selected = null; UI.selWorker = null; UI.selKing = false; renderInfo(); $('#info').classList.remove('hidden'); }
function soldierPanel() {
  const g = SIM.soldiers.filter(s => UI.selSoldiers.has(s.id));
  if (!g.length) return null;
  const onWall = g.filter(s => s.L).length, patrolling = g.filter(s => s.order && s.order.t === 'patrol').length, moving = g.filter(s => s.moving).length;
  const beat = g.filter(s => s.order && s.order.t === 'beat').length, guards = g.filter(s => s.kind === 'guard').length;
  const status = UI.patrolPending ? 'Right-click where they should patrol to.' : beat ? 'Walking the streets, keeping the peace' : moving ? 'Marching to their post' : patrolling ? 'On patrol' : onWall ? 'Standing watch on the battlements' : 'Holding position';
  const rows = Object.keys(SOLDIER_TYPES).map(k => [SOLDIER_TYPES[k].name, g.filter(s => s.kind === k).length]).filter(r => r[1]).map(([n, c]) => `<div class="ip-row"><span>${n}</span><span>${c}</span></div>`).join('');
  return `<div class="ip-head"><img src="${soldierIcon()}"><div><div class="sub">Garrison</div><h3>${g.length === 1 ? SOLDIER_TYPES[g[0].kind].name : g.length + ' soldiers'}</h3></div><button class="ip-x" data-act="close">✕</button></div>
    <div class="ip-body"><div class="ip-status">${status}</div>
    ${rows}
    <div class="ip-row"><span>On the walls</span><span>${onWall}</span></div>
    <div class="ip-desc"><kbd>Right-click</kbd> the ground or a wall to send them. Walls need stairs or a gatehouse to climb.</div>
    <div class="ip-btns"><button data-act="walls">Man the walls</button><button data-act="patrol" class="${UI.patrolPending ? 'on' : ''}">Patrol</button><button data-act="hold">Hold</button>${guards ? '<button data-act="beat">Walk the streets</button>' : ''}<button data-act="tobarracks">To barracks</button><button data-act="dismiss" class="danger">Disband</button></div></div>`;
}
function soldierIcon() {
  if (ART.icons._soldier) return ART.icons._soldier;
  const c = makeCanvas(44, 44), g = c.getContext('2d'); g.scale(2, 2);
  drawSoldier(g, 11, 20, { kind: 'spear', face: 1, t: 0, skin: SKIN[0] });
  return (ART.icons._soldier = c.toDataURL());
}
function bar(frac, cls) { return `<div class="bar ${cls || ''}"><div style="width:${clamp(frac, 0, 1) * 100}%"></div></div>`; }
function renderInfo() {
  const el = $('#info');
  if (UI.selSoldiers.size) { const h = soldierPanel(); if (h) { el.innerHTML = h; return; } UI.selSoldiers.clear(); closeInfo(); return; }
  if (UI.selKing) { el.innerHTML = kingPanel(); return; }
  if (UI.selWorker) {
    const w = UI.selWorker;
    if (!SIM.workers.includes(w)) { closeInfo(); return; }
    const b = SIM.bmap.get(w.job);
    const task = w.tasks[0];
    let doing = w.leaving ? 'Leaving your lands' : !b ? 'Waiting by the fire for work' : (b.status || 'Working');
    if (w.moving) doing = w.leaving ? 'Leaving your lands' : (w.carry && w.carry.amt ? `Carrying ${RES[w.carry.res].name.toLowerCase()}` : 'Walking');
    else if (task && task.leisure) doing = 'Taking a moment of leisure';
    if (w.mason && !b) doing = w.site ? (w.carry ? `Hauling ${RES[w.carry.res].name.toLowerCase()} to a building site` : (w.anim === 'hammer' ? 'Building' : 'On the way to a building site')) : 'Waiting for building work';
    el.innerHTML = villagerPanel(w, b, doing);
    return;
  }
  const b = UI.selected;
  if (!b || !SIM.bmap.has(b.id)) { closeInfo(); return; }
  const d = BUILDINGS[b.type];
  const parts = [];
  let status = b.status || '', bad = false;
  if (b.progress < 1) status = siteStatus(b);
  else if (b.paused) { status = 'Paused. Workers released.'; bad = true; }
  else if (d.workers && b.workers.length === 0) { status = 'No worker — needs an idle villager'; bad = true; }
  bad = bad || /full|Waiting for|No |Cannot|Out of/.test(status);
  if (status) parts.push(`<div class="ip-status ${bad ? 'bad' : ''}">${status}</div>`);
  if (b.progress < 1) {
    parts.push(`<div class="ip-row"><span>Built</span>${bar(b.progress)}<span>${Math.floor(b.progress * 100)}%</span></div>`);
    if (b.need) parts.push(`<div class="ip-row"><span>Materials on site</span>${bar(b.got / b.need, 'b')}<span>${b.got}/${b.need}</span></div>`);
    const crew = crewCounts().get(b.id) || 0;
    parts.push(`<div class="ip-row"><span>Builders</span><div class="workers">${Array.from({ length: crewMax(b) }, (_, i) => `<div class="wdot ${i < crew ? 'on' : ''}"></div>`).join('')}</div></div>`);
    parts.push(`<div class="ip-desc">Royal masons, the Mason's Lodge and idle villagers haul materials here and build. Mark it as a priority to have it raised first.</div>`);
  } else if (b.cond !== undefined && wearRate(b.type) > 0) {
    const c = b.cond, cls = c > 0.6 ? 'g' : c > 0.35 ? '' : 'r';
    parts.push(`<div class="ip-row"><span>Condition</span>${bar(c, cls)}<span>${Math.round(c * 100)}%</span></div>`);
    if (c < 0.5 && (d.workers || d.amenity || d.fort || d.health || d.safety)) parts.push(`<div class="ip-desc" style="color:#ffb49a">Worn down: it works at ${Math.round(condMult(b) * 100)}% of its best.</div>`);
    else if (c < 0.5) parts.push(`<div class="ip-desc" style="color:#ffb49a">Badly worn and in need of repair.</div>`);
    if (c < 0.995) { const r = repairRes(b); parts.push(`<div class="ip-desc">A full repair costs about ${repairAmount(b)} ${r ? RES[r].name.toLowerCase() : 'gold'}.</div>`); }
  }
  if (d.workers) parts.push(`<div class="ip-row"><span>Workers</span><div class="workers">${Array.from({ length: d.workers }, (_, i) => `<div class="wdot ${i < b.workers.length ? 'on' : ''}"></div>`).join('')}</div></div>`);
  if (d.job) {
    const j = d.job;
    if (j.kind === 'process') parts.push(`<div class="chain">${j.inAmt} ${RI(j.in)} → ${j.amt} ${RI(j.out)}${j.extra ? Object.keys(j.extra).map(r => ` + ${j.extra[r]} ${RI(r)}`).join('') : ''}</div>`);
    if (j.kind === 'fish') parts.push(`<div class="chain">→ ${j.amt} ${RI(j.out)} per catch</div>`);
    if (j.kind === 'sell') parts.push(`<div class="ip-desc">Sells anything the town has spare: ${Object.keys(TRADE_GOODS).map(r => `${RI(r)} over ${TRADE_GOODS[r]}`).join(', ')}.</div>`);
    if (j.kind === 'farm') { parts.push(`<div class="chain">→ ${j.amt} ${RI(j.out)} per harvest</div>`); parts.push(`<div class="ip-row"><span>${b.type === 'dairy' ? 'Cheese making' : 'Growth'}</span>${bar(b.growth, 'g')}</div>`); }
    if (j.kind === 'pie') { parts.push(`<div class="chain">${j.flour} ${RI('flour')} + ${j.fruitAmt} ${RI('apples')} → ${j.amt} ${RI('applepie')}</div><div class="chain">${j.flour} ${RI('flour')} + ${j.fruitAmt} ${RI('peaches')} → ${j.amt} ${RI('peachpie')}</div>`); parts.push(`<div class="ip-desc">Bakes whichever pie the granary has fewer of. Flour on the table: ${Math.floor(b.flour || 0)}.</div>`); }
    if (j.kind === 'extract' || j.kind === 'tree') parts.push(`<div class="chain">→ ${j.amt} ${RI(j.out)} per trip</div>`);
    if (j.kind === 'inn') {
      const fills = d.fills || ['ale'];
      parts.push(`<div class="ip-row"><span>${d.feast ? 'Food on the tables' : d.heals ? 'Remedies' : 'Drink in barrels'}</span>${bar(b.ale / 14)}</div>`);
      parts.push(`<div class="ip-desc">${d.feast ? `Feasts up to ${d.feast} villagers` : d.heals ? `Keeps ${d.heals} villagers healthy` : `Serves up to ${d.serves} villagers`} while there is ${fills.map(r => RI(r) + ' ' + RES[r].name.toLowerCase()).join(' or ')}.</div>`);
    }
    if (j.kind === 'priest') parts.push(`<div class="ip-desc">Serves ${d.faith} villagers. Faith coverage: ${Math.round((SIM.cov.faith || 0) * 100)}% of your people.</div>`);
    if (j.kind === 'guard') parts.push(`<div class="ip-desc">Watchmen keep ${d.safety} villagers safe and add a little fear.</div>`);
    if (b.delivered) parts.push(`<div class="ip-row"><span>Delivered so far</span><span>${b.delivered}</span></div>`);
  }
  if (d.storage) {
    const used = usedSpace(b);
    parts.push(`<div class="ip-row"><span>Capacity</span>${bar(used / d.storage.cap)}<span>${Math.floor(used)}/${d.storage.cap}</span></div>`);
    const keys = Object.keys(b.inv).filter(k => b.inv[k] >= 1);
    parts.push(keys.length ? `<div class="inv-grid">${keys.map(k => `<div>${RI(k)} ${RES[k].name} <b style="margin-left:auto">${Math.floor(b.inv[k])}</b></div>`).join('')}</div>` : '<div class="ip-desc">Empty.</div>');
  }
  if (d.housing && b.progress >= 1) parts.push(householdRows(b));
  else if (d.housing) parts.push(`<div class="ip-row"><span>Houses</span><span>${d.housing} villagers</span></div>`);
  if ((d.barracks || d.guards) && b.progress >= 1) {
    const at = d.guards ? 'guardhouse' : 'barracks', n = soldierCount(at), cap = soldierCap(at), cr = SIM.settings.creative;
    parts.push(`<div class="ip-row"><span>${d.guards ? 'Town guard' : 'Garrison'}</span>${bar(n / Math.max(1, cap))}<span>${n}/${cap}</span></div>`);
    if (!cr) parts.push(`<div class="ip-row"><span>Armoury</span><span>${WEAPONS.map(r => `${RI(r)} ${Math.floor(stockTotal(r))}`).join(' &nbsp; ')}</span></div>`);
    const idle = cr ? 1 : SIM.workers.filter(w => !w.job && !w.leaving).length;
    for (const k in SOLDIER_TYPES) { const T0 = SOLDIER_TYPES[k]; if ((T0.at || 'barracks') !== at) continue; parts.push(`<div class="recruit"><div><b>${T0.name}</b><div class="ip-desc">${T0.desc} Pay ${T0.upkeep} gold a month.</div></div><button data-act="recruit-${k}" ${idle ? '' : 'disabled'}>Train ${costHtml(T0.cost, true)}</button></div>`); }
    if (!idle) parts.push(`<div class="ip-desc">Needs an idle villager to train.</div>`);
    if (!cr && !storagesOf('armoury').length) parts.push(`<div class="ip-desc">Weapons are made at the Pole Turner's, Fletcher's and Blacksmith, then kept in an <b>Armoury</b>. Build one first.</div>`);
  }
  if (b.type === 'keep') {
    const kt = KEEP_TIERS[b.tier || 0], nx = KEEP_TIERS[(b.tier || 0) + 1];
    parts.push(`<div class="ip-row"><span>Seat</span><span><b>${kt.name}</b></span></div>`);
    parts.push(`<div class="ip-row"><span>Royal masons</span><span>${masonCount()} / ${kt.masons}</span></div>`);
    if (nx) parts.push(`<div class="recruit"><div><b>Raise a ${nx.name}</b><div class="ip-desc">${nx.desc}</div></div><button data-act="upgrade">${costHtml(nx.cost, true)}</button></div>`);
    parts.push(`<div class="ip-row"><span>Treasury</span><span>${RI('gold')} ${Math.floor(SIM.gold)}</span></div>`);
    parts.push(`<div class="ip-row"><span>Reputation</span><span>${reputationLabel()}</span></div>`);
  }
  if (d.amenity) parts.push(`<div class="ip-desc">A delight for the people: +${d.amenity} amenity.</div>`);
  if (d.fear && !d.workers) parts.push(`<div class="ip-desc">Instils fear: +${d.fear}. Work speeds up, but too much fear erodes loyalty.</div>`);
  if (d.health) parts.push(`<div class="ip-desc">Clean water for ${d.health} villagers.</div>`);
  if (d.fort && b.type !== 'keep') parts.push(`<div class="ip-desc">Fortification adds to your people's sense of safety.</div>`);
  parts.push(`<div class="ip-desc">${d.desc}</div>`);
  const btns = [];
  if (b.type === 'keep') btns.push(`<button data-act="ledger">Ruler's Ledger</button>`);
  if (b.type === 'market' && b.progress >= 1) btns.push(`<button data-act="market">Trade</button>`);
  if (d.storage) btns.push(`<button data-act="stores">All stores</button>`);
  if (b.progress < 1) btns.push(`<button data-act="prio" class="${b.priority ? 'on' : ''}">${b.priority ? 'Priority site' : 'Build first'}</button>`);
  if (b.progress >= 1 && b.cond !== undefined && b.cond < 0.995 && wearRate(b.type) > 0) btns.push(`<button data-act="repair" class="${b.repairNow ? 'on' : ''}">${b.repairNow ? 'Repair ordered' : 'Repair'}</button>`);
  if (d.workers && b.progress >= 1) {
    btns.push(`<button data-act="pause" class="${b.paused ? 'on' : ''}">${b.paused ? 'Resume' : 'Pause'}</button>`);
    btns.push(`<button data-act="prio" class="${b.priority ? 'on' : ''}" title="Filled first when workers are scarce">${b.priority ? 'High priority' : 'Priority'}</button>`);
  }
  if (b.type !== 'keep' && b.type !== 'campfire') btns.push(`<button data-act="demolish" class="danger">${UI.confirmDemolish ? 'Confirm?' : 'Demolish'}</button>`);
  if (d.barracks && SIM.soldiers.length) btns.unshift(`<button data-act="selectall">Command soldiers</button>`);
  const icon = b.type === 'keep' ? keepIcon(b.tier || 0) : spriteIcon(b.type);
  el.innerHTML = `<div class="ip-head"><img src="${icon}"><div><div class="sub">${d.cat ? CATEGORIES.find(c => c.id === d.cat).name : 'Government'}</div><h3>${b.type === 'keep' ? KEEP_TIERS[b.tier || 0].name : d.name}</h3></div><button class="ip-x" data-act="close">✕</button></div>
    <div class="ip-body">${parts.join('')}<div class="ip-btns">${btns.join('')}</div></div>`;
}
function keepIcon(t) { const k = '_keep' + t; if (ART.icons[k]) return ART.icons[k]; const s = getSprite('keep', t); const c = makeCanvas(72, 60), g = c.getContext('2d'); const sc = Math.min(68 / s.c.width, 56 / s.c.height); g.drawImage(s.c, (72 - s.c.width * sc) / 2, (60 - s.c.height * sc) / 2, s.c.width * sc, s.c.height * sc); return (ART.icons[k] = c.toDataURL()); }
function infoAction(act) {
  const b = UI.selected;
  playSound('click');
  const group = SIM.soldiers.filter(s => UI.selSoldiers.has(s.id));
  if (act.startsWith('recruit-')) { const err = recruitSoldier(act.slice(8), b); if (err) { toast(err, 'warn'); playSound('error'); } else toast(`A new ${SOLDIER_TYPES[act.slice(8)].name.toLowerCase()} reports for duty.`, 'good'); renderInfo(); return; }
  switch (act) {
    case 'repair': b.repairNow = !b.repairNow; b.repairWaitT = 0; break;
    case 'upgrade': { const err = upgradeKeep(); if (err) { toast(err, 'warn'); playSound('error'); } break; }
    case 'selectall': UI.selSoldiers = new Set(SIM.soldiers.map(s => s.id)); openSoldierInfo(); return;
    case 'walls': { const err = orderManWalls(group); if (err) toast(err, 'warn'); break; }
    case 'patrol': UI.patrolPending = !UI.patrolPending; break;
    case 'kinghome': kingReturn(); break;
    case 'hold': for (const s of group) { s.path = []; s.order = { t: 'hold' }; } break;
    case 'beat': for (const s of group) if (s.kind === 'guard') { const gh = SIM.buildings.find(q => q.type === 'guardhouse' && q.progress >= 1); s.order = { t: 'beat', home: gh ? gh.id : SIM.keep.id }; s.waitT = 99; } break;
    case 'tobarracks': { const bk = SIM.buildings.find(q => q.type === 'barracks' && q.progress >= 1); if (bk) { const [rx, ry] = barracksRally(bk); orderMove(group, rx, ry, 0); } else toast('You have no barracks.', 'warn'); break; }
    case 'dismiss': for (const s of group) dismissSoldier(s, true); closeInfo(); toast('The soldiers return to village life.', 'good'); return;
    case 'close': closeInfo(); break;
    case 'pause': setPaused(b, !b.paused); break;
    case 'prio': b.priority = b.priority ? 0 : 1; break;
    case 'demolish':
      if (!UI.confirmDemolish) { UI.confirmDemolish = 1; break; }
      demolish(b); closeInfo(); return;
    case 'ledger': openModal('ledger'); break;
    case 'market': openModal('market'); break;
    case 'stores': openModal('stores'); break;
    case 'gohome': { const w = UI.selWorker; const h = w && SIM.bmap.get(w.home); if (h) { centerOn(h.x + 1, h.y + 1); openInfo(h); } return; }
    case 'gotob': { const w = UI.selWorker; const bb = SIM.bmap.get(w.job); if (bb) { centerOn(bb.x + 1, bb.y + 1); openInfo(bb); } return; }
  }
  renderInfo();
}

// ---------- modals ----------
function openModal(kind) {
  if (kind === 'market' && !SIM.buildings.some(b => b.type === 'market' && b.progress >= 1)) { toast('Build a Market (Settlement tab) to trade goods.', 'warn'); playSound('error'); return; }
  UI.modal = kind; $('#modal').classList.remove('hidden');
  $('#modal-title').textContent = { ledger: "The Ruler's Ledger", stores: 'Stores & Granaries', market: 'Market', menu: 'Fortify', help: 'How to Rule' }[kind];
  renderModal(true);
}
function closeModal() { UI.modal = null; $('#modal').classList.add('hidden'); }
function renderModal(first) {
  const body = $('#modal-body'); const st = body.scrollTop;
  switch (UI.modal) {
    case 'ledger': body.innerHTML = ledgerHtml(); drawChart(); break;
    case 'stores': body.innerHTML = storesHtml(); break;
    case 'market': body.innerHTML = marketHtml(); break;
    case 'menu': if (first) body.innerHTML = menuHtml(); break;
    case 'help': if (first) body.innerHTML = helpHtml(); break;
  }
  body.scrollTop = st;
}
function polRow(key, label, list, hint) {
  return `<div class="pol"><div class="lbl">${label}</div><div class="opts">${list.map((p, i) => `<button data-pol="${key}" data-v="${i}" class="${SIM.policy[key] === i ? 'on' : ''}">${p.name}</button>`).join('')}</div><div class="hint">${hint}</div></div>`;
}
function ledgerHtml() {
  const R = SIM.rep, pop = population();
  const rat = POLICY.ration[SIM.policy.ration], tax = POLICY.tax[SIM.policy.tax], hrs = POLICY.hours[SIM.policy.hours];
  const factors = SIM.factors.map(f => {
    const pts = f.mod ? f.c : f.c - f.w * 60;
    return `<div class="factor" title="${f.tip}"><span>${f.name}</span>${f.mod ? `<span style="font-size:12px;color:#6a5030">${f.tip}</span>` : bar(f.s / 100, f.s >= 60 ? 'g' : f.s < 35 ? 'r' : '')}<span class="pts ${pts >= 0 ? 'pos' : 'neg'}">${pts >= 0 ? '+' : ''}${pts.toFixed(1)}</span></div>`;
  }).join('');
  const lm = SIM.lastMonth;
  const prodList = lm ? Object.keys(lm.produced).map(r => `${RI(r)}${lm.produced[r]}`).join(' &nbsp;') : '';
  const mig = SIM.migRate > 0 ? `<span class="pos">Newcomers arriving</span>` : SIM.migRate < 0 ? `<span class="neg">People are leaving</span>` : (pop >= housingCap() ? 'Homes are full' : 'Stable');
  return `<div class="cols">
    <div class="sec">
      <h3>Your reputation</h3>
      <div class="big-rep">${reputationLabel()}</div>
      <div class="stat3">
        <span>Popularity</span>${bar(SIM.popularity / 100, SIM.popularity >= 60 ? 'g' : SIM.popularity < 40 ? 'r' : '')}<b>${Math.round(SIM.popularity)}</b>
        <span>Happiness</span>${bar(R.happiness / 100)}<b>${Math.round(R.happiness)}<small style="color:#6a5030">→${Math.round(SIM.happyTarget)}</small></b>
        <span>Fear</span>${bar(R.fear / 100, 'r')}<b>${Math.round(R.fear)}<small style="color:#6a5030">→${Math.round(SIM.fearTarget)}</small></b>
        <span>Loyalty</span>${bar(R.loyalty / 100, 'b')}<b>${Math.round(R.loyalty)}<small style="color:#6a5030">→${Math.round(SIM.loyTarget)}</small></b>
      </div>
      <div class="ip-row" style="color:var(--ink)"><span style="color:#4a3420">Work output</span><b>${Math.round(SIM.prod * 100)}%</b></div>
      <div class="ip-row" style="color:var(--ink)"><span style="color:#4a3420">Migration</span><b>${mig}</b></div>
      <div class="ip-row" style="color:var(--ink)"><span style="color:#4a3420">Stress</span><b>${Math.round(SIM.stress)}</b></div>
      <h3 style="margin-top:14px">What moves your people</h3>
      ${factors}
      <div class="hint" style="font-size:11px;color:#6a5030;margin-top:4px">Points are relative to a neutral 60 in each area. Hover a row for details.</div>
    </div>
    <div class="sec">
      <h3>Decrees</h3>
      ${polRow('ration', 'Food rations', POLICY.ration, `Each villager eats ${(FOOD_PER_PERSON * rat.eat).toFixed(2)} food a month. More kinds of food add happiness.`)}
      ${polRow('tax', 'Taxes', POLICY.tax, `${tax.gold >= 0 ? 'Collect' : 'Pay out'} ${Math.abs(tax.gold * pop).toFixed(0)} gold a month. Heavy taxes stir fear and resentment.`)}
      ${polRow('hours', 'Working hours', POLICY.hours, `Work speed ×${hrs.prod.toFixed(2)}. Long days bring stress and fear; lenient days, contentment.`)}
      <div style="display:flex;gap:10px;align-items:center;margin:6px 0 14px">
        <button class="mbtn" data-act="festival" ${SIM.festival > 0 ? 'disabled' : ''}>Hold a Festival</button>
        <span style="font-size:12px;color:#4a3420">${SIM.festival > 0 ? 'The festival is under way!' : '150 gold, plus up to 10 ale. +12 happiness for 3 months.'}</span>
      </div>
      <h3>The realm over time</h3>
      <canvas class="chart" id="chart" width="400" height="120"></canvas>
      <div class="legend"><span><i style="background:#2f6a1f"></i>Popularity</span><span><i style="background:#7a2a1a"></i>Fear</span><span><i style="background:#3a5aa8"></i>Population</span><span><i style="background:#b8862a"></i>Food</span></div>
      ${lm ? `<h3 style="margin-top:12px">Last month</h3><div style="font-size:14px">Taxes: ${RI('gold')} ${lm.taxIn.toFixed(0)} &nbsp; Eaten: ${RI('food')} ${lm.eaten}<br>Delivered: ${prodList || 'nothing yet'}</div>` : ''}
      ${SIM.events.length ? `<h3 style="margin-top:12px">Happenings</h3>${SIM.events.map(e => { const ev = EVENTS.find(q => q.id === e.id); return `<div style="font-size:13px"><b>${ev.name}</b> — ${ev.desc} (${Math.ceil(e.left)} mo)</div>`; }).join('')}` : ''}
    </div></div>`;
}
function drawChart() {
  const c = $('#chart'); if (!c) return;
  const g = c.getContext('2d'), H = SIM.history, w = c.width, h = c.height;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'rgba(100,70,30,.25)'; g.lineWidth = 1;
  for (const y of [0.4, 0.6]) { g.beginPath(); g.moveTo(0, h - y * h); g.lineTo(w, h - y * h); g.stroke(); }
  if (H.length < 2) { g.fillStyle = '#6a5030'; g.font = '13px serif'; g.fillText('The chronicle begins after the first month.', 70, 64); return; }
  const maxPop = Math.max(10, ...H.map(e => e.pop_cap)), maxFood = Math.max(20, ...H.map(e => e.food));
  const line = (col, f) => { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); H.forEach((e, i) => { const x = i / (H.length - 1) * w, y = h - f(e) * (h - 6) - 3; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); };
  line('#b8862a', e => e.food / maxFood); line('#3a5aa8', e => e.pop / maxPop); line('#7a2a1a', e => e.f / 100); line('#2f6a1f', e => e.popularity / 100);
}
function storesHtml() {
  const rows = (kind) => Object.keys(RES).filter(r => RES[r].store === kind).map(r => `<tr><td>${RI(r)}${RES[r].name}</td><td><b>${Math.floor(stockTotal(r))}</b></td><td style="color:#6a5030">${Math.floor(stockTotal(r) - stockAvail(r)) > 0 ? Math.floor(stockTotal(r) - stockAvail(r)) + ' reserved' : ''}</td></tr>`).join('');
  const cap = (kind) => { const s = storagesOf(kind); const used = s.reduce((a, b) => a + usedSpace(b), 0), c = s.reduce((a, b) => a + BUILDINGS[b.type].storage.cap, 0); return `${Math.floor(used)} / ${c}`; };
  const fm = foodMonths();
  return `<div class="cols"><div class="sec"><h3>Stockpiles (${cap('stockpile')})</h3><table class="tbl">${rows('stockpile')}</table>
    <h3>Armouries (${cap('armoury')})</h3><table class="tbl">${rows('armoury')}</table></div>
    <div class="sec"><h3>Granaries (${cap('granary')})</h3><table class="tbl">${rows('granary')}</table>
    <p style="font-size:14px">Food lasts <b>${fm === Infinity ? '—' : fm.toFixed(1) + ' months'}</b> at ${POLICY.ration[SIM.policy.ration].name.toLowerCase()} rations for ${population()} villagers.</p>
    <p style="font-size:13px;color:#4a3420">Workers carry every good by hand. A workplace far from storage produces less; build stockpiles and granaries near your industry and farms.</p></div></div>`;
}
function marketHtml() {
  const merch = SIM.events.some(e => e.id === 'merchant');
  return `<p style="margin-top:0">Treasury: ${RI('gold')} <b>${Math.floor(SIM.gold)}</b> ${merch ? '<span class="pos"> — Travelling merchants pay 40% more!</span>' : ''}</p>
  <table class="tbl"><tr><th>Good</th><th>In store</th><th>Buy (each)</th><th></th><th>Sell (each)</th><th></th></tr>
  ${Object.keys(RES).map(r => `<tr><td>${RI(r)}${RES[r].name}</td><td><b>${Math.floor(stockTotal(r))}</b></td><td>${marketPrice(r, false)}</td>
  <td><button data-trade="${r}" data-n="5">Buy 5</button> <button data-trade="${r}" data-n="20">Buy 20</button></td><td>${marketPrice(r, true)}</td>
  <td><button data-trade="${r}" data-n="-5">Sell 5</button> <button data-trade="${r}" data-n="-20">Sell 20</button></td></tr>`).join('')}</table>
  <p style="font-size:12px;color:#4a3420">Bought goods go straight into storage, if there is room.</p>`;
}
function menuHtml() {
  const has = !!localStorage.getItem('fortify_save');
  return `<div class="menu-list">
    <button class="mbtn" data-act="resume">Resume</button>
    <button class="mbtn" data-act="save">Save Castle</button>
    <button class="mbtn" data-act="load" ${has ? '' : 'disabled'}>Load Castle</button>
    <button class="mbtn" data-act="newgame">New Castle</button>
    <button class="mbtn" data-act="help">How to Rule</button>
    <div style="margin-top:8px">
      <label class="toggle">Sound <input type="checkbox" data-set="sound" ${AUDIO.on ? 'checked' : ''}></label>
      <label class="toggle">Music <input type="checkbox" data-set="music" ${AUDIO.music ? 'checked' : ''}></label>
      <label class="toggle">Day & night <input type="checkbox" data-set="daynight" ${UI.dayNight ? 'checked' : ''}></label>
      <label class="toggle">Peaceful events (merchants, droughts...) <input type="checkbox" data-set="events" ${SIM.settings.events ? 'checked' : ''}></label>
      <label class="toggle">Builders repair worn buildings automatically (uses materials) <input type="checkbox" data-set="autorepair" ${SIM.settings.autoRepair ? 'checked' : ''}></label>
      <label class="toggle">Advisor (Aldous and his book) <input type="checkbox" data-set="advisor" ${advisorOff() ? '' : 'checked'}></label>
      <label class="toggle">Creative mode (free & instant building) <input type="checkbox" data-set="creative" ${SIM.settings.creative ? 'checked' : ''}></label>
    </div></div>`;
}
function helpHtml() {
  return `<div class="help cols"><div>
  <h3>Your aim</h3>
  <p>Grow a small keep into a thriving fortified town. There is no time limit, and only small dangers: wolves from the woods and the odd thief. Your challenge is to keep your people fed, housed and content while you raise walls and towers.</p>
  <h3>Getting started</h3>
  <ol>
    <li>Build a few <b>Hovels</b> (Settlement) so newcomers have somewhere to live.</li>
    <li>Build a <b>Woodcutter's Hut</b> near trees, then <b>Apple Orchards</b> on any grassland.</li>
    <li>Find grey rock and build a <b>Stone Quarry</b>.</li>
    <li>Chain <b>Wheat Farm → Windmill → Bakery</b> for bread, add <b>Peach Orchards</b> and a <b>Pie Kitchen</b> for apple and peach pies, and <b>Hop Farm → Brewery → Inn</b> for ale.</li>
    <li>More food: <b>Vegetable Gardens</b>, <b>Fishing Huts</b> by the lake, <b>Apiaries</b> for honey, and <b>Pig Farm → Butcher</b> for sausages and ham. Apples also make <b>cider</b> for the inns.</li>
    <li>Crafts: <b>Sheep Farm → Weaver → Tailor</b> for fine clothes, <b>Butcher → Tannery</b> for leather, the <b>Chandler</b> for candles and the <b>Potter</b> for pots. A <b>Trading Post</b> sells whatever is spare.</li>
    <li>Delights: a <b>Feast Hall</b> stocked with pies, ham and honey, a <b>Tiltyard</b>, a <b>Bathhouse</b>, and a <b>Healer</b> with herbs for fevers.</li>
    <li>A <b>Bell Tower</b> calls your guards when trouble comes. <b>Stables</b> let the barracks train mounted knights.</li>
    <li>Build a <b>Chapel</b>, gardens and wells as your town grows.</li>
  </ol>
  <h3>Popularity</h3>
  <p>Above 60, new villagers arrive if there are free homes. Below 40, they leave. Open the <b>Ledger</b> to see exactly why, and change rations, taxes and working hours.</p>
  </div><div>
  <h3>Rule by love or fear</h3>
  <p><b>Delights</b> (gardens, statues, fountains, maypoles, inns) raise happiness but people take time off to enjoy them. <b>Fear</b> (stocks, stern monuments) makes them work faster, but heavy fear drains loyalty and drives people away over time.</p>
  <h3>Logistics</h3>
  <p>Every good is carried by hand. Keep stockpiles and granaries close to your workplaces. Click any building to see what it is doing and why it might be idle.</p>
  <h3>Controls</h3>
  <p><kbd>Left click</kbd> select / build &nbsp; <kbd>Right click</kbd> cancel<br>
  <kbd>Drag</kbd> pan the land (or <kbd>WASD</kbd> / arrows) &nbsp; <kbd>Wheel</kbd> zoom &nbsp; <kbd>Q</kbd> <kbd>E</kbd> turn the view<br>
  Walls, palisades and roads: <kbd>click and drag</kbd> to paint<br>
  <kbd>Space</kbd> pause &nbsp; <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> speed &nbsp; <kbd>H</kbd> keep<br>
  <kbd>L</kbd> ledger &nbsp; <kbd>I</kbd> stores &nbsp; <kbd>M</kbd> market &nbsp; <kbd>X</kbd> demolish &nbsp; <kbd>Esc</kbd> menu</p>
  <p>Walls block villagers: leave a <b>Gatehouse</b> or <b>Timber Gate</b> so they can pass.</p>
  <h3>Builders and repairs</h3>
  <p>Materials are paid when you place a building, then builders carry them from the stockpile and raise it. Your keep has <b>royal masons</b>; a <b>Mason's Lodge</b> adds more, and idle villagers lend a hand. Buildings wear over time and storms batter them: worn buildings work slower until masons repair them with a little material.</p>
  <h3>Garrison</h3>
  <p>Build a <b>Barracks</b> and train idle villagers into spearmen and archers. Add <b>Wall Stairs</b> against a wall (or a gatehouse) and soldiers can walk the battlements. Soldiers raise safety, eat food and draw pay. Upgrade your <b>Keep</b> to raise its grandeur.</p>
  </div></div>`;
}

// ---------- tooltip ----------
function showTip(html, x, y) {
  const t = $('#tooltip'); t.innerHTML = html; t.classList.remove('hidden');
  const r = t.getBoundingClientRect();
  let tx = x + 14, ty = y + 14;
  if (tx + r.width > innerWidth - 6) tx = x - r.width - 10;
  if (ty + r.height > innerHeight - 6) ty = y - r.height - 10;
  t.style.left = tx + 'px'; t.style.top = ty + 'px';
}
function hideTip() { $('#tooltip').classList.add('hidden'); }

function bindUI(actions) {
  $('#cats').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; UI.cat = b.dataset.cat; playSound('click'); buildCats(); });
  $('#cards').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) selectTool(c.dataset.b); });
  $('#cards').addEventListener('mousemove', (e) => { const c = e.target.closest('.card'); if (c) showTip(cardTip(c.dataset.b), e.clientX, e.clientY); else hideTip(); });
  $('#cards').addEventListener('mouseleave', hideTip);
  $('#cards').addEventListener('wheel', (e) => { $('#cards').scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false });
  $('#topbar').addEventListener('mousemove', (e) => { const el = e.target.closest('[data-tip]'); if (el) { const h = topTip(el.dataset.tip); if (h) { showTip(h, e.clientX, e.clientY); return; } } hideTip(); });
  $('#topbar').addEventListener('mouseleave', hideTip);
  $('#speed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; actions.setSpeed(+b.dataset.speed); });
  $('#menubtns').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; playSound('click'); UI.modal === b.dataset.open ? closeModal() : openModal(b.dataset.open); });
  $('#info').addEventListener('click', (e) => {
    const who = e.target.closest('[data-who]');
    if (who) { const w = byId(+who.dataset.who); if (w) { playSound('click'); openWorkerInfo(w); centerOn(w.x, w.y); } return; }
    const b = e.target.closest('[data-act]'); if (b) infoAction(b.dataset.act);
  });
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('pointerdown', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('#modal-body').addEventListener('pointerdown', (e) => {
    const p = e.target.closest('[data-pol]');
    if (p) { SIM.policy[p.dataset.pol] = +p.dataset.v; computeReputation(0.001); playSound('click'); renderModal(); return; }
    const t = e.target.closest('[data-trade]');
    if (t) { const n = +t.dataset.n; const got = trade(t.dataset.trade, Math.abs(n), n < 0); if (!got) playSound('error'); renderModal(); return; }
  });
  $('#modal-body').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    playSound('click');
    switch (a.dataset.act) {
      case 'festival': { const err = holdFestival(); if (err) toast(err, 'warn'); renderModal(); break; }
      case 'resume': closeModal(); break;
      case 'save': actions.save(); closeModal(); break;
      case 'load': actions.load(); closeModal(); break;
      case 'newgame': closeModal(); actions.showTitle(); break;
      case 'help': openModal('help'); break;
    }
  });
  $('#modal-body').addEventListener('change', (e) => {
    const s = e.target.dataset.set; if (!s) return;
    if (s === 'sound') setSoundOn(e.target.checked);
    if (s === 'music') setMusicOn(e.target.checked);
    if (s === 'daynight') UI.dayNight = e.target.checked;
    if (s === 'events') SIM.settings.events = e.target.checked;
    if (s === 'autorepair') SIM.settings.autoRepair = e.target.checked;
    if (s === 'advisor') setAdvisorOff(!e.target.checked);
    if (s === 'creative') { SIM.settings.creative = e.target.checked; buildCards(); }
    localStorage.setItem('fortify_prefs', JSON.stringify({ sound: AUDIO.on, music: AUDIO.music, dayNight: UI.dayNight }));
  });
  // the arrow tab drops the build console out of the way, and brings it back
  const dropBar = (down) => {
    const bar = $('#bottom'); bar.classList.toggle('dropped', down);
    const t = $('#bar-toggle'); t.textContent = down ? '▲' : '▼'; t.title = down ? 'Show the build menu (Tab)' : 'Hide the build menu (Tab)';
    try { localStorage.setItem('fortify_bar_down', down ? '1' : '0'); } catch (e) { }
    setTimeout(renderAdvisor, 300);
  };
  UI.dropBar = dropBar;
  $('#bar-toggle').addEventListener('click', () => { playSound('click'); dropBar(!$('#bottom').classList.contains('dropped')); });
  try { if (localStorage.getItem('fortify_bar_down') === '1') dropBar(true); } catch (e) { }
  $('#t-demolish').addEventListener('click', () => { playSound('click'); setTool(UI.tool && UI.tool.demolish ? null : { demolish: true }); });
  $('#t-home').addEventListener('click', () => { playSound('click'); centerOn(SIM.keep.x + 3, SIM.keep.y + 5); });
}

// ---------- villager lives ----------
function whoLink(w) { return w ? `<a class="who" data-who="${w.id}">${fullName(w)}</a>` : ''; }
function villagerStory(w) {
  const t = w.traits.map(id => TRAITS[id].name.toLowerCase());
  const sp = byId(w.spouse), kids = familyKids(w);
  let s = `${w.first}, ${w.age}, ${w.origin}. ${w.female ? 'She' : 'He'} is ${t[0]} and ${t[1]}, and loves ${w.hobby}.`;
  if (sp) s += ` Married to ${sp.first}${kids.length ? `, with ${kids.length === 1 ? 'one child' : kids.length + ' children'}` : ''}.`;
  else if (w.widowed) s += ` ${w.female ? 'She' : 'He'} still thinks of ${w.widowed}.`;
  else s += ` Not yet married.`;
  return s;
}
function villagerPanel(w, b, doing) {
  ensureBio(w);
  const { mood, thoughts } = personalMood(w);
  const sp = byId(w.spouse), kids = familyKids(w), home = SIM.bmap.get(w.home);
  const friends = w.friends.map(byId).filter(Boolean), rival = byId(w.rival), parents = (w.parents || []).map(byId).filter(Boolean);
  const icon = villagerIcon(w);
  return `<div class="ip-head"><img src="${icon}"><div><div class="sub">${jobTitle(w)}</div><h3>${fullName(w)}</h3></div><button class="ip-x" data-act="close">✕</button></div>
    <div class="ip-body"><div class="ip-status">${doing}</div>
    <div class="ip-desc story">${villagerStory(w)}</div>
    <div class="chips">${w.traits.map(t => `<span class="chip">${TRAITS[t].name}</span>`).join('')}<span class="chip like">Likes ${LIKES[w.likes].what}</span></div>
    <div class="ip-row"><span>Mood</span>${bar(mood / 100, mood >= 50 ? 'g' : mood >= 35 ? '' : 'r')}<span>${moodWord(mood)}</span></div>
    <div class="thoughts">${thoughts.slice(0, 5).map(([t, v]) => `<div class="${v > 0 ? 'up' : 'down'}">${v > 0 ? '▲' : '▼'} ${t}</div>`).join('')}</div>
    ${w.carry && w.carry.amt ? `<div class="ip-row"><span>Carrying</span><span>${RI(w.carry.res)} ${w.carry.amt} ${RES[w.carry.res].name}</span></div>` : ''}
    <div class="ip-row"><span>Home</span><span>${home ? (home.type === 'keep' ? 'Servants\' quarters, the keep' : BUILDINGS[home.type].name) : '<i>None</i>'}</span></div>
    ${sp ? `<div class="ip-row"><span>${sp.female ? 'Wife' : 'Husband'}</span>${whoLink(sp)}</div>` : ''}
    ${kids.length ? `<div class="ip-row"><span>Children</span><span>${kids.map(k => `${k.first} (${k.age})`).join(', ')}</span></div>` : ''}
    ${parents.length ? `<div class="ip-row"><span>Parents</span><span>${parents.map(whoLink).join(' & ')}</span></div>` : ''}
    ${friends.length ? `<div class="ip-row top"><span>Friends</span><span class="links">${friends.slice(0, 4).map(whoLink).join(', ')}</span></div>` : ''}
    ${rival ? `<div class="ip-row"><span>Rival</span>${whoLink(rival)}</div>` : ''}
    <div class="ip-btns">${b ? `<button data-act="gotob">Workplace</button>` : ''}${home ? `<button data-act="gohome">Home</button>` : ''}</div></div>`;
}
function villagerIcon(w) {
  const b = SIM.bmap.get(w.job), jt = b ? b.type : 'idle';
  let tunic = JOB_COLORS[jt] || JOB_COLORS.idle;
  if (jt === 'idle') tunic = w.mason ? JOB_COLORS.mason : ['#8a7a5c', '#7a6a8a', '#6a7a5a', '#8a6a5a', '#5a6a7a'][w.id % 5];
  const k = '_v' + tunic + w.skin + w.hair; if (ART.icons[k]) return ART.icons[k];
  const c = makeCanvas(44, 44), g = c.getContext('2d'); g.scale(2, 2);
  drawPerson(g, 11, 20, { face: 1, t: 0, tunic, skin: w.skin, hair: w.hair, female: w.female });
  return (ART.icons[k] = c.toDataURL());
}
function householdRows(h) {
  const rs = residents(h), cap = homeCap(h);
  const kids = rs.reduce((n, w) => n + w.kids.length, 0);
  let out = `<div class="ip-row"><span>${householdName(h)}</span><span>${rs.length}/${cap} beds</span></div>`;
  if (kids) out += `<div class="ip-row"><span>Children</span><span>${kids}</span></div>`;
  if (rs.length) out += `<div class="residents">${rs.slice(0, 14).map(w => `<div>${whoLink(w)}<span>${jobTitle(w)}</span></div>`).join('')}${rs.length > 14 ? `<div><i>and ${rs.length - 14} more</i></div>` : ''}</div>`;
  return out;
}
function kingPanel() {
  const K = SIM.king, kt = KEEP_TIERS[SIM.keep.tier || 0];
  return `<div class="ip-head"><img src="${kingIcon()}"><div><div class="sub">Your Majesty</div><h3>King ${K.name}</h3></div><button class="ip-x" data-act="close">✕</button></div>
    <div class="ip-body"><div class="ip-status">${K.unit ? (K.unit.homing ? 'Returning to the keep' : K.unit.moving ? 'Striding through his realm' : 'Surveying his lands') : 'Walking the roof of the ' + kt.name}</div>
    <div class="ip-desc"><kbd>Right-click</kbd> anywhere, even the top of a wall or tower, to lead the king there. Right-click the keep to send him home. Guard him well: if the king falls, all is lost.</div>
    <div class="ip-row"><span>Subjects</span><span>${population()}</span></div>
    <div class="ip-row"><span>Popularity</span>${bar(SIM.popularity / 100, 'g')}<span>${Math.round(SIM.popularity)}</span></div>
    <div class="ip-row"><span>Treasury</span><span>${Math.floor(SIM.gold)} gold</span></div>
    <div class="thoughts">${kingThoughts().map(t => `<div class="up">♛ ${t}</div>`).join('')}</div>
    ${K.unit ? '<div class="ip-btns"><button data-act="kinghome">Return to the keep</button></div>' : ''}</div>`;
}
function kingIcon() {
  if (ART.icons._king) return ART.icons._king;
  const c = makeCanvas(44, 44), g = c.getContext('2d'); g.scale(2, 2);
  drawKing(g, 11, 20, { face: 1, t: 0 });
  return (ART.icons._king = c.toDataURL());
}
