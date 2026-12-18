'use strict';
// ---------- The royal advisor: an old scholar with his book, bottom right ----------
// He walks a new lord through the tutorial, then keeps offering counsel when things go wrong.
// Voice lines are not recorded yet: every line has an id so a recorded file can be dropped in later.

const ADV = { open: true, step: 0, done: false, text: '', said: {}, lastSay: -99, idleT: 0, tipI: 0 };

const advHas = (type, n) => SIM.buildings.filter(b => b.type === type && b.progress >= 1).length >= (n || 1);
const advHasAny = (types) => types.some(t => advHas(t));
const TUTORIAL = [
  { id: 'tut_welcome', title: 'Welcome, my lord', text: 'I am Aldous, keeper of the royal book. Your keep stands, your people warm themselves at the fire, and the land is yours to build upon. Drag with the right mouse button (or W A S D) to look about, and roll the wheel to come closer.', next: true },
  { id: 'tut_stockpile', title: 'A place for goods', text: 'First, a <b>Stockpile</b>. Wood and stone wait in the keep\'s cellars until you have somewhere to keep them. Find it under <b>Settlement</b> and set it down near the keep.', card: 'stockpile', cat: 'town', check: () => advHas('stockpile') },
  { id: 'tut_granary', title: 'The granary', text: 'Now a <b>Granary</b>, my lord. Our apples and bread go there, and your people eat from it. An empty granary means hungry, angry folk.', card: 'granary', cat: 'town', check: () => advHas('granary') },
  { id: 'tut_wood', title: 'Timber', text: 'Every castle starts with timber. Place a <b>Woodcutter\'s Hut</b> near the woods (under <b>Industry</b>). Watch: a peasant will leave the fire, walk over and put on his work clothes.', card: 'woodcutter', cat: 'industry', check: () => advHas('woodcutter') },
  { id: 'tut_food', title: 'Food', text: 'People need food. An <b>Apple Orchard</b> or <b>Dairy Farm</b> (under <b>Farms</b>) can go on any grassland.', card: 'orchard', cat: 'farm', check: () => advHasAny(['orchard', 'dairy', 'wheatfarm']) },
  { id: 'tut_homes', title: 'Homes', text: 'See the bar above the fire? When it fills, a new family arrives, but only while there is room for them. Build some <b>Hovels</b> to make room. Families will play outside their doors.', card: 'hovel', cat: 'town', check: () => SIM.buildings.filter(b => b.type === 'hovel' || b.type === 'cottage').length >= 2 },
  { id: 'tut_stone', title: 'Stone', text: 'Walls are made of stone. A <b>Stone Quarry</b> must sit on grey rock. Stone goes to the stockpile.', card: 'quarry', cat: 'industry', check: () => advHas('quarry') },
  { id: 'tut_walls', title: 'Walls', text: 'Now, a castle! Choose <b>Stone Wall</b> under <b>Castle</b> and drag a line. Hold Shift while dragging to draw a whole square at once. Leave room inside, my lord: you will want it.', card: 'wall', cat: 'castle', check: () => SIM.buildings.filter(b => b.type === 'wall').length >= 12 },
  { id: 'tut_towers', title: 'Towers and stairs', text: 'Put a <b>Tower</b> on a corner, and <b>Wall Stairs</b> against the wall so people can climb up. Soldiers walk the wall tops.', card: 'roundtower', cat: 'castle', check: () => advHasAny(['tower', 'roundtower']) && advHas('stairs') },
  { id: 'tut_king', title: 'Your Majesty', text: 'Click the <b>king</b> on the roof of the keep. Then <b>right-click</b> anywhere, even the top of a tower, and he will walk there. Right-click the keep to send him home. Guard him well.', check: () => !!(SIM.king && SIM.king.unit) },
  { id: 'tut_happy', title: 'A happy realm', text: 'Keep your people happy and more will come. Open the <b>Ruler\'s Ledger</b> (L) to set rations and taxes. A <b>Maypole</b>, an <b>Inn</b> or a <b>Chapel</b> all lift their spirits. Reach 25 people with good popularity.', check: () => population() >= 25 && SIM.popularity >= 55 },
  { id: 'tut_done', title: 'The book is yours', text: 'That is all the book can teach. The rest is yours to build: grow the town, raise great walls and fill the granary. Click me any time for counsel.', next: true, last: true },
];

// counsel when things go wrong: [line id, text, test, kind]
const COUNSEL = [
  ['adv_granary_empty', 'The granary is empty, my lord! Our people starve.', () => SIM.starving],
  ['adv_need_granary', 'We have no granary, sire. Build one before the food runs out.', () => !storagesOf('granary').length && SIM.day >= 1],
  ['adv_need_stockpile', 'Our goods have nowhere to go. Build a stockpile.', () => !storagesOf('stockpile').length && SIM.day >= 1],
  ['adv_homes_full', 'There is no room for more people. Build more homes.', () => population() >= housingCap() && SIM.popularity > 60],
  ['adv_need_food', 'We have little food left. We need more farms.', () => { const f = FOODS.reduce((s, r) => s + stockTotal(r), 0); return f > 0 && f < population() * 1.5; }],
  ['adv_need_wood', 'We are running low on wood, sire.', () => stockTotal('wood') < 8 && !advHas('woodcutter')],
  ['adv_unhappy', 'The people grumble, my lord. Check the ledger.', () => SIM.popularity < 45],
  ['adv_idle', 'Many people stand idle at the fire. Give them work.', () => SIM.workers.filter(w => !w.job && !w.leaving).length >= 10],
  ['adv_no_walls', 'A castle with no walls is no castle at all, sire.', () => SIM.day >= 6 && !advHas('wall')],
];
const IDLE_TIPS = [
  'Bread needs a wheat farm, a mill and a bakery, but it feeds far more people than apples.',
  'Food from more than one source (apples, peaches, cheese, bread, pies) makes your people happier.',
  'A Pie Kitchen turns flour and fruit into apple and peach pies. Each pie feeds more than the fruit it took.',
  'A Trading Post turns spare pots, candles, cloth and leather into gold without you lifting a finger.',
  'Fine clothes from the tailor cheer your people, and you can see them strutting in bright colours.',
  'A Feast Hall laden with pies, ham and honey lifts every heart in the town.',
  'Candles from the chandler let your priests reach more of the faithful.',
  'A Bell Tower rings when wolves or thieves appear, and sends your guards running.',
  'Masons repair worn walls. A Mason\'s Lodge keeps your castle sound.',
  'Archers on towers watch the furthest. Spearmen hold the gates.',
  'Hold Shift while dragging walls to draw a whole square.',
  'Roads make your people walk faster.',
  'Click any villager to learn their name, their family and their thoughts.',
];

// ---------- portrait ----------
function advisorPortrait() {
  const c = makeCanvas(168, 168), g = c.getContext('2d'); g.scale(2, 2);
  // backdrop: a warm study window
  const bg = g.createRadialGradient(42, 36, 6, 42, 44, 52); bg.addColorStop(0, '#6a5034'); bg.addColorStop(1, '#22170e');
  g.fillStyle = bg; g.fillRect(0, 0, 84, 84);
  g.fillStyle = 'rgba(255,214,140,0.18)'; g.fillRect(52, 8, 22, 30); g.fillStyle = '#22170e'; g.fillRect(62, 8, 2, 30); g.fillRect(52, 22, 22, 2);
  // robe and shoulders
  g.fillStyle = '#6e2a22'; g.beginPath(); g.moveTo(10, 84); g.quadraticCurveTo(14, 54, 42, 52); g.quadraticCurveTo(70, 54, 74, 84); g.fill();
  g.fillStyle = '#8a3a2c'; g.beginPath(); g.moveTo(20, 84); g.quadraticCurveTo(24, 60, 42, 58); g.quadraticCurveTo(58, 60, 64, 84); g.fill();
  g.fillStyle = '#c9a548'; g.fillRect(40, 58, 4, 26); // gold trim
  // head
  g.fillStyle = '#d9a982'; g.beginPath(); g.ellipse(42, 36, 12, 14, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(120,70,40,0.25)'; g.beginPath(); g.ellipse(47, 38, 6, 11, 0, 0, 7); g.fill();
  // cap
  g.fillStyle = '#3a2a4a'; g.beginPath(); g.ellipse(42, 25, 13, 7, 0, Math.PI, 0); g.fill(); g.fillRect(29, 24, 26, 4);
  // white hair and long beard
  g.fillStyle = '#e8e2d4'; g.beginPath(); g.ellipse(30, 34, 3, 7, 0.2, 0, 7); g.ellipse(54, 34, 3, 7, -0.2, 0, 7); g.fill();
  g.beginPath(); g.moveTo(31, 41); g.quadraticCurveTo(42, 72, 53, 41); g.quadraticCurveTo(42, 48, 31, 41); g.fill();
  g.fillStyle = '#c8c0b0'; g.beginPath(); g.moveTo(36, 46); g.quadraticCurveTo(42, 64, 48, 46); g.quadraticCurveTo(42, 50, 36, 46); g.fill();
  // brows, eyes, nose
  g.fillStyle = '#efe8da'; g.fillRect(34, 31, 6, 2); g.fillRect(44, 31, 6, 2);
  g.fillStyle = '#2a1a10'; g.fillRect(36, 34, 3, 2); g.fillRect(45, 34, 3, 2);
  g.fillStyle = '#b8846a'; g.beginPath(); g.moveTo(42, 34); g.lineTo(44, 41); g.lineTo(40, 41); g.fill();
  // spectacles
  g.strokeStyle = '#a8863a'; g.lineWidth = 0.8; g.beginPath(); g.arc(37.5, 35, 3.2, 0, 7); g.moveTo(49.7, 35); g.arc(46.5, 35, 3.2, 0, 7); g.moveTo(40.7, 35); g.lineTo(43.3, 35); g.stroke();
  // the book, open in his hands
  g.save(); g.translate(42, 72); g.rotate(-0.08);
  g.fillStyle = '#4a2a18'; g.fillRect(-22, -9, 44, 16);
  g.fillStyle = '#efe4c4'; g.beginPath(); g.moveTo(-20, -8); g.quadraticCurveTo(-10, -12, 0, -8); g.lineTo(0, 6); g.quadraticCurveTo(-10, 3, -20, 6); g.fill();
  g.beginPath(); g.moveTo(20, -8); g.quadraticCurveTo(10, -12, 0, -8); g.lineTo(0, 6); g.quadraticCurveTo(10, 3, 20, 6); g.fill();
  g.strokeStyle = 'rgba(80,60,40,0.55)'; g.lineWidth = 0.6;
  for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-17, -5 + k * 2.6); g.lineTo(-3, -5 + k * 2.6); g.moveTo(3, -5 + k * 2.6); g.lineTo(17, -5 + k * 2.6); g.stroke(); }
  g.fillStyle = '#d9a982'; g.beginPath(); g.ellipse(-21, 2, 4, 3, 0, 0, 7); g.ellipse(21, 2, 4, 3, 0, 0, 7); g.fill();
  g.restore();
  return c.toDataURL();
}

// ---------- UI ----------
function advisorInit() {
  if ($('#advisor')) return;
  const el = document.createElement('div'); el.id = 'advisor';
  el.innerHTML = `<div id="adv-bubble" class="panel"><div id="adv-title"></div><div id="adv-text"></div><div id="adv-btns"></div></div>
    <button id="adv-face" title="Your advisor (click for counsel)"><img alt="Advisor"></button>`;
  document.body.appendChild(el);
  // Aldous sits in the bottom console, beside Demolish and Keep; his speech bubble rises above it
  const dock = $('#adv-dock'); if (dock) dock.appendChild($('#adv-face'));
  $('#adv-face img').src = advisorPortrait();
  // clicking Aldous opens his bubble, and clicking him again always closes it (tutorial included)
  $('#adv-face').addEventListener('click', () => { playSound('click'); if (ADV.open) { ADV.open = false; ADV.hush = !ADV.done; renderAdvisor(); } else { ADV.open = true; ADV.hush = false; if (ADV.done) advisorTip(); renderAdvisor(); } });
  $('#adv-btns').addEventListener('click', (e) => {
    const a = e.target.dataset.a; if (!a) return; playSound('click');
    if (a === 'next') advanceTutorial();
    else if (a === 'skip') { ADV.done = true; ADV.open = false; localStorage.setItem('fortify_tut_done', '1'); setAdvisorOff(true); toast('Aldous bows out. You can call him back from the Menu.'); }
    else if (a === 'close') { ADV.open = false; renderAdvisor(); }
  });
}
// skipping the tutorial sends the advisor away entirely; the Menu can bring him back
function advisorOff() { try { return localStorage.getItem('fortify_adv_off') === '1'; } catch (e) { return false; } }
function setAdvisorOff(off) { try { localStorage.setItem('fortify_adv_off', off ? '1' : '0'); } catch (e) { } if (!off) { ADV.done = true; ADV.open = false; } renderAdvisor(); }
function advisorStart(isNew) {
  advisorInit();
  ADV.done = !isNew || localStorage.getItem('fortify_tut_done') === '1';
  ADV.step = 0; ADV.said = {}; ADV.open = !ADV.done; ADV.text = '';
  renderAdvisor();
}
function advanceTutorial() {
  const s = TUTORIAL[ADV.step];
  if (s && s.last) { ADV.done = true; ADV.open = false; localStorage.setItem('fortify_tut_done', '1'); renderAdvisor(); return; }
  ADV.step++; ADV.open = true; playSound('chime'); renderAdvisor();
}
function advisorSay(id, text, quiet) {
  if (advisorOff()) return;
  // after the tutorial, Aldous keeps quiet unless you click him (warnings arrive as notices instead)
  if (ADV.done && id !== 'tip') return;
  ADV.text = text; ADV.textId = id; ADV.lastSay = SIM.t; ADV.open = true; ADV.openedAt = performance.now();
  if (!quiet) { const el = $('#adv-face'); if (el) { el.classList.remove('talk'); void el.offsetWidth; el.classList.add('talk'); } }
  // a recorded line plays if one has been added under this id (none are recorded yet)
  if (typeof SAMPLES !== 'undefined' && SAMPLES['vo_' + id]) playSample('vo_' + id);
  renderAdvisor();
}
function advisorTip() {
  // clicked: the most pressing matter first, otherwise a general tip
  for (const [, text, test] of COUNSEL) { let hit = false; try { hit = test(); } catch (e) { } if (hit) return advisorSay('tip', text, true); }
  advisorSay('tip', IDLE_TIPS[ADV.tipI++ % IDLE_TIPS.length], true);
}
function renderAdvisor() {
  const el = $('#advisor'); if (!el) return;
  el.classList.toggle('hidden', UI.titleOpen || advisorOff());
  const dock = $('#adv-dock'); if (dock) dock.classList.toggle('hidden', advisorOff());
  const bar = $('#bottom'); if (bar) el.style.bottom = (bar.classList.contains('dropped') ? 34 : bar.offsetHeight + 12) + 'px';
  if (advisorOff()) { document.querySelectorAll('.card.tut-glow,#cats button.tut-glow').forEach(n => n.classList.remove('tut-glow')); return; }
  const b = $('#adv-bubble');
  document.querySelectorAll('.card.tut-glow,#cats button.tut-glow').forEach(n => n.classList.remove('tut-glow'));
  if (!ADV.open || (ADV.done && !ADV.text)) { b.classList.add('hidden'); return; }
  b.classList.remove('hidden');
  if (!ADV.done) {
    const s = TUTORIAL[ADV.step];
    $('#adv-title').innerHTML = `${s.title}<span>${ADV.step + 1} / ${TUTORIAL.length}</span>`;
    $('#adv-text').innerHTML = s.text;
    $('#adv-btns').innerHTML = (s.next ? `<button data-a="next">${s.last ? 'Thank you, Aldous' : 'Continue'}</button>` : `<i>${s.check && s.check() ? 'Well done!' : 'Waiting for you, my lord…'}</i>`) + (s.last ? '' : '<button data-a="skip" class="ghost">Skip tutorial</button>');
    if (s.card) { const card = document.querySelector(`.card[data-b="${s.card}"]`); if (card) card.classList.add('tut-glow'); else { const cb = document.querySelector(`#cats button[data-cat="${s.cat}"]`); if (cb) cb.classList.add('tut-glow'); } }
  } else {
    $('#adv-title').innerHTML = 'Your advisor';
    $('#adv-text').innerHTML = ADV.text || 'All is well, my lord.';
    $('#adv-btns').innerHTML = '<button data-a="close" class="ghost">Thank you</button>';
  }
}
let _advT = 0;
function advisorTick(dt) {
  if (!$('#advisor') || UI.titleOpen || advisorOff()) return;
  _advT -= dt; if (_advT > 0) return; _advT = 0.5;
  if (!ADV.done) {
    const s = TUTORIAL[ADV.step];
    if (s && s.check && s.check()) { advanceTutorial(); return; }
    renderAdvisor(); // keeps the card glow on as categories change
    return;
  }
  // counsel: when clicked, he gives the most urgent line (see advisorTip); he never pipes up on his own
  if (ADV.done) { if (ADV.open && (performance.now() - (ADV.openedAt || 0)) > 9000) { ADV.open = false; renderAdvisor(); } return; }
  for (const [id, text, test] of COUNSEL) {
    let hit = false; try { hit = test(); } catch (e) { }
    if (hit && (ADV.said[id] === undefined || SIM.t - ADV.said[id] > 120) && SIM.t - ADV.lastSay > 15) { ADV.said[id] = SIM.t; advisorSay(id, text); return; }
  }
  if (ADV.open && SIM.t - ADV.lastSay > 20) { ADV.open = false; renderAdvisor(); }
}
