'use strict';
// Villager lives: personalities, friendships, marriages, children and households, plus the king.

const TRAITS = {
  cheerful:  { name: 'Cheerful', mood: 8, says: 'Always has a song on the go.' },
  grumpy:    { name: 'Grumpy', mood: -8, says: 'Finds fault with everything.' },
  devout:    { name: 'Devout', likes: 'faith' },
  merry:     { name: 'Fond of ale', likes: 'ale' },
  hungry:    { name: 'Hearty eater', likes: 'food' },
  proud:     { name: 'Proud of the castle', likes: 'castle' },
  dreamer:   { name: 'Loves gardens', likes: 'beauty' },
  diligent:  { name: 'Hard-working', mood: 2 },
  idle:      { name: 'Idle', mood: -2 },
  romantic:  { name: 'Romantic', marry: 2.5 },
  shy:       { name: 'Shy', marry: 0.4, friends: -1 },
  gossip:    { name: 'Gossip', friends: 2 },
  loyal:     { name: 'Loyal to the crown', mood: 4 },
  homesick:  { name: 'Homesick', mood: -4 },
  kind:      { name: 'Kind-hearted', friends: 1 },
  stubborn:  { name: 'Stubborn', rival: 2 },
};
const TRAIT_IDS = Object.keys(TRAITS);
const ORIGINS = [
  'came here from a fishing village on the coast', 'was born in a farmhouse two valleys over', 'is the youngest of nine children',
  'ran away from a harsh master in the city', 'was once a pilgrim who never finished the journey', 'grew up in the shadow of an old abbey',
  'arrived with nothing but a cart and a goat', 'followed a cousin here hoping for steady work', 'was raised by a blacksmith uncle',
  'lost the family farm to a flood', 'sold ribbons at fairs across the land', 'served in a lord\'s kitchen as a child',
];
const HOBBIES = ['whittling little animals', 'singing by the fire', 'tending herbs', 'telling tall tales', 'playing dice', 'fishing in the stream',
  'carving spoons', 'dancing at the maypole', 'watching the stars', 'mending nets', 'brewing nettle tea', 'collecting pretty stones'];
const LIKES = {
  faith: { what: 'going to church', ok: () => hasBuilt(['chapel', 'church', 'cathedral']) },
  ale: { what: 'a mug of ale', ok: () => stockAvail('ale') > 0 || hasBuilt(['inn']) },
  food: { what: 'a varied table', ok: () => SIM.variety >= 2 },
  castle: { what: 'a mighty castle', ok: () => (SIM.keep && (SIM.keep.tier || 0) >= 1) || SIM.buildings.filter(b => BUILDINGS[b.type].fort && b.type !== 'keep').length >= 10 },
  beauty: { what: 'gardens and fountains', ok: () => hasBuilt(['garden', 'fountain', 'statue', 'maypole']) },
};
const JOB_TITLES = {
  woodcutter: 'Woodcutter', quarry: 'Stonecutter', ironmine: 'Miner', orchard: 'Orchard Keeper', peachorchard: 'Peach Grower', piekitchen: 'Pie Baker', wheatfarm: 'Wheat Farmer', hopfarm: 'Hop Farmer',
  dairy: 'Dairy Farmer', mill: 'Miller', bakery: 'Baker', brewery: 'Brewer', inn: 'Innkeeper', chapel: 'Priest', church: 'Priest', cathedral: 'Bishop',
  market: 'Trader', lodge: 'Mason', well: 'Water Carrier',
};
const KIDS_M = ['Tom', 'Wat', 'Hal', 'Kit', 'Ned', 'Robin', 'Jack', 'Perkin', 'Davy', 'Will'];
const KIDS_F = ['Alys', 'Bess', 'Nell', 'Molly', 'Kate', 'Meg', 'Tibby', 'Annot', 'Ide', 'Sib'];
const KING_NAMES = ['Aldric', 'Edmund', 'Godfrey', 'Leofric', 'Osbert', 'Richard', 'Baldwin', 'Henry'];

function hasBuilt(types) { return SIM.buildings.some(b => types.includes(b.type) && b.progress >= 1); }
function byId(id) { return id ? SIM.workers.find(w => w.id === id && !w.leaving) : null; }
function fullName(w) { ensureBio(w); return w.first + ' ' + w.sur; }
function jobTitle(w) {
  const b = SIM.bmap.get(w.job);
  if (b) return JOB_TITLES[b.type] || ('Works at the ' + BUILDINGS[b.type].name.toLowerCase());
  if (w.mason) return 'Royal Mason';
  return w.site ? 'Labourer' : 'Peasant';
}
function he(w) { return w.female ? 'she' : 'he'; }
function his(w) { return w.female ? 'her' : 'his'; }

// Personality is created the first time anyone looks for it, then kept for life.
function ensureBio(w) {
  if (w.first) return w;
  const L = w.female ? NAMES_F : NAMES_M;
  w.first = pick(L); w.sur = pick(SURN);
  w.age = 16 + Math.floor(rand() * 38);
  const t1 = pick(TRAIT_IDS); let t2 = pick(TRAIT_IDS); while (t2 === t1 || (t1 === 'cheerful' && t2 === 'grumpy') || (t1 === 'grumpy' && t2 === 'cheerful') || (t1 === 'romantic' && t2 === 'shy') || (t1 === 'shy' && t2 === 'romantic') || (t1 === 'diligent' && t2 === 'idle') || (t1 === 'idle' && t2 === 'diligent')) t2 = pick(TRAIT_IDS);
  w.traits = [t1, t2];
  const lk = w.traits.map(t => TRAITS[t].likes).find(Boolean);
  w.likes = lk || pick(Object.keys(LIKES));
  w.origin = pick(ORIGINS); w.hobby = pick(HOBBIES);
  w.friends = w.friends || []; w.rival = w.rival || 0; w.spouse = w.spouse || 0; w.kids = w.kids || []; w.home = w.home || 0;
  w.bornT = SIM.day;
  return w;
}
function traitSum(w, key) { return w.traits.reduce((s, t) => s + (TRAITS[t][key] || 0), 0); }

// A newcomer makes a friend or two (and maybe a rival) among the folk already here.
function meetNeighbours(w) {
  ensureBio(w);
  const others = SIM.workers.filter(o => o !== w && !o.leaving);
  if (!others.length) return;
  const n = clamp(1 + traitSum(w, 'friends') + (rand() < 0.5 ? 1 : 0), 0, 4);
  for (let i = 0; i < n; i++) { const o = pick(others); ensureBio(o); if (o.id !== w.rival && !w.friends.includes(o.id)) { w.friends.push(o.id); if (!o.friends.includes(w.id)) o.friends.push(w.id); } }
  if (rand() < 0.15 + 0.1 * traitSum(w, 'rival')) { const o = pick(others); if (!w.friends.includes(o.id)) { w.rival = o.id; ensureBio(o); if (!o.rival) o.rival = w.id; } }
}

// ---------- mood ----------
function personalMood(w) {
  ensureBio(w);
  let m = SIM.rep.happiness + traitSum(w, 'mood');
  const thoughts = [];
  const like = LIKES[w.likes];
  if (like.ok()) { m += 6; thoughts.push([`Enjoys ${like.what}`, 1]); } else { m -= 6; thoughts.push([`Misses ${like.what}`, -1]); }
  const sp = byId(w.spouse);
  if (sp) { m += 6; thoughts.push([`Happily wed to ${sp.first}`, 1]); }
  else if (w.widowed) { m -= 4; thoughts.push([`Misses ${w.widowed}`, -1]); }
  if (!w.home) { m -= 12; thoughts.push(['Has no roof over ' + his(w) + ' head', -1]); }
  const kids = familyKids(w);
  if (kids.length) { m += 3; thoughts.push([`Proud of ${his(w)} ${kids.length === 1 ? 'child' : kids.length + ' children'}`, 1]); }
  const fr = w.friends.filter(id => byId(id)).length;
  if (fr >= 2) { m += 4; thoughts.push(['Has good friends nearby', 1]); } else if (fr === 0) { m -= 4; thoughts.push(['Feels lonely', -1]); }
  if (byId(w.rival)) { m -= 3; thoughts.push([`Can't stand ${byId(w.rival).first}`, -1]); }
  if (SIM.starving) { m -= 15; thoughts.push(['Is starving', -1]); }
  if (w.newlywed && SIM.day - w.newlywed < 3) { m += 8; thoughts.push(['Still glowing from the wedding', 1]); }
  if (w.newBaby && SIM.day - w.newBaby < 3) { m += 6; thoughts.push(['Has a new baby at home', 1]); }
  return { mood: clamp(m, 0, 100), thoughts };
}
function moodWord(m) { return m >= 80 ? 'Overjoyed' : m >= 65 ? 'Happy' : m >= 50 ? 'Content' : m >= 35 ? 'Unhappy' : 'Miserable'; }
function familyKids(w) { const sp = byId(w.spouse); return w.kids.length ? w.kids : (sp ? sp.kids : []); }

// ---------- households ----------
function homeCap(h) { return h.type === 'keep' ? KEEP_TIERS[h.tier || 0].housing : BUILDINGS[h.type].housing; }
function assignHomes() {
  const houses = SIM.buildings.filter(b => BUILDINGS[b.type].housing && b.progress >= 1);
  const cap = new Map(houses.map(h => [h.id, homeCap(h)])), used = new Map();
  const ws = SIM.workers.filter(w => !w.leaving);
  for (const w of ws) { ensureBio(w); if (w.home && cap.has(w.home) && (used.get(w.home) || 0) < cap.get(w.home)) used.set(w.home, (used.get(w.home) || 0) + 1); else w.home = 0; }
  const free = (id) => cap.get(id) - (used.get(id) || 0);
  const move = (w, id) => { if (w.home) used.set(w.home, used.get(w.home) - 1); w.home = id; used.set(id, (used.get(id) || 0) + 1); };
  // married couples live together
  for (const w of ws) {
    const s = byId(w.spouse); if (!s || w.id > s.id || (w.home && w.home === s.home)) continue;
    if (w.home && free(w.home) > 0) move(s, w.home);
    else if (s.home && free(s.home) > 0) move(w, s.home);
    else { const h = houses.find(h => h.type !== 'keep' && free(h.id) >= 2) || houses.find(h => free(h.id) >= 2); if (h) { move(w, h.id); move(s, h.id); } }
  }
  // everyone else: near a spouse or friend if possible, cottages before the keep's servants' quarters
  for (const w of ws) {
    if (w.home) continue;
    const s = byId(w.spouse), fr = w.friends.map(byId).filter(Boolean);
    let h = s && s.home && free(s.home) > 0 ? s.home : 0;
    if (!h) { const f = fr.find(f => f.home && free(f.home) > 0); if (f) h = f.home; }
    if (!h) { const cand = houses.filter(q => free(q.id) > 0).sort((a, b) => (a.type === 'keep') - (b.type === 'keep') || free(b.id) - free(a.id)); if (cand[0]) h = cand[0].id; }
    if (h) move(w, h);
  }
}
function residents(h) { return SIM.workers.filter(w => !w.leaving && w.home === h.id); }
function householdName(h) {
  const rs = residents(h);
  if (h.type === 'keep') return rs.length ? 'Servants\' quarters' : 'Empty quarters';
  if (!rs.length) return 'Empty';
  const fams = [...new Set(rs.map(w => w.sur))];
  if (fams.length === 1) return `Home of the ${fams[0]} family`;
  if (fams.length === 2) return `Home of the ${fams[0]} and ${fams[1]} families`;
  return `Home of the ${fams[0]}, ${fams[1]} and ${fams.length - 2} other famil${fams.length - 2 === 1 ? 'y' : 'ies'}`;
}

// ---------- life events (monthly) ----------
function folkMonth() {
  const ws = SIM.workers.filter(w => !w.leaving);
  for (const w of ws) ensureBio(w);
  // tidy up after folk who left
  for (const w of ws) {
    w.friends = w.friends.filter(id => byId(id));
    if (w.rival && !byId(w.rival)) w.rival = 0;
    if (w.spouse && !byId(w.spouse)) { const gone = SIM.workers.find(o => o.id === w.spouse); w.widowed = gone ? gone.first : 'an old love'; w.spouse = 0; }
  }
  // birthdays every January
  if (SIM.day % 12 === 0) for (const w of ws) { w.age++; for (const k of w.kids) k.age++; }
  // new friendships
  if (ws.length > 2 && rand() < 0.5) { const a = pick(ws), b = pick(ws); if (a !== b && a.rival !== b.id && !a.friends.includes(b.id)) { a.friends.push(b.id); b.friends.push(a.id); } }
  // weddings
  const single = ws.filter(w => !w.spouse && w.age >= 18);
  for (const a of single) {
    if (a.spouse) continue;
    const pool = a.friends.map(byId).filter(b => b && !b.spouse && b.female !== a.female && b.age >= 18 && Math.abs(b.age - a.age) < 18);
    if (!pool.length) continue;
    const b = pick(pool);
    const p = 0.05 * (1 + traitSum(a, 'marry') * 0.5) * (1 + traitSum(b, 'marry') * 0.5);
    if (rand() < p) marry(a, b);
  }
  // babies
  for (const w of ws) {
    const s = byId(w.spouse); if (!s || !w.female) continue;
    if (w.age > 44 || w.kids.length >= 4 || (w.kids.length && w.kids[w.kids.length - 1].age < 1)) continue;
    if (rand() < 0.035) {
      const girl = rand() < 0.5, kid = { first: pick(girl ? KIDS_F : KIDS_M), female: girl, age: 0 };
      w.kids.push(kid); w.newBaby = s.newBaby = SIM.day;
      notify(`${w.first} and ${s.first} ${w.sur} welcome a baby ${girl ? 'girl' : 'boy'}, ${kid.first}!`, 'good', 'baby' + w.id);
    }
  }
  // children come of age and join the village
  for (const w of ws) {
    const k = w.kids.find(k => k.age >= 15);
    if (!k || population() >= housingCap()) continue;
    w.kids.splice(w.kids.indexOf(k), 1);
    const h = SIM.bmap.get(w.home) || SIM.keep, d = BUILDINGS[h.type];
    const c = makeWorker(h.x + Math.floor(d.w / 2), h.y + d.h);
    c.female = k.female; c.first = k.first; c.sur = w.sur; c.age = k.age; c.parents = [w.id, w.spouse].filter(Boolean);
    c.friends = []; ensureBioRest(c); c.home = w.home;
    notify(`${c.first} ${c.sur} has come of age and joins the village.`, 'good');
  }
  assignHomes();
}
function ensureBioRest(w) { const f = w.first, s = w.sur, a = w.age; w.first = null; ensureBio(w); w.first = f; w.sur = s; w.age = a; meetNeighbours(w); }
function marry(a, b) {
  a.spouse = b.id; b.spouse = a.id; a.widowed = b.widowed = null;
  const wife = a.female ? a : b, man = a.female ? b : a;
  const old = wife.sur; wife.sur = man.sur;
  a.newlywed = b.newlywed = SIM.day;
  const where = hasBuilt(['cathedral']) ? ' in the cathedral' : hasBuilt(['church']) ? ' at the church' : hasBuilt(['chapel']) ? ' at the chapel' : ' by the village fire';
  notify(`Wedding bells! ${man.first} ${man.sur} and ${wife.first} ${old} were wed${where}.`, 'good');
  sound('chime');
  assignHomes();
}

// ---------- the king ----------
function initKing() {
  SIM.king = SIM.king || { name: pick(KING_NAMES), i: 0, u: 0, wait: 2, t: 0, face: 1 };
}
const KING_ROUTE = [[3.7, 2.3], [7.3, 2.3], [7.3, 7.0], [2.5, 7.0], [2.5, 3.7]]; // on the keep roof, in cells
function keepTopZ() { const t = SIM.keep ? SIM.keep.tier || 0 : 0; return t >= 2 ? 122 : t >= 1 ? 108 : 96; }
// The king can come down from his roof and be led about like a soldier (select him, right-click).
function kingDoor() { const p = SIM.plaza; return [p.x0 + 4, p.y0]; }
function kingTakeField() {
  const K = SIM.king;
  if (K.unit) return K.unit;
  const [dx, dy] = kingDoor();
  K.unit = { id: -1, kind: 'king', x: dx + 0.5, y: dy + 0.5, z: 0, L: 0, path: [], order: { t: 'hold' }, face: 1, t: K.t, moving: false, waitT: 0, hp: 100 };
  notify(`King ${K.name} strides out of his keep.`, 'info', 'kingout');
  return K.unit;
}
function kingReturn() {
  const K = SIM.king; if (!K.unit) return false;
  const [dx, dy] = kingDoor();
  if (orderMove([K.unit], dx, dy, 0).failed) { K.unit = null; return true; }
  K.unit.homing = true; return true;
}
function updateKing(dt) {
  const K = SIM.king; if (!K || !SIM.keep) return;
  K.t += dt;
  if (K.unit) {
    const u = K.unit; updateSoldier(u, dt); K.face = u.face; K.moving = u.moving;
    if (u.homing && !u.path.length && !u.fine) { K.unit = null; K.wait = 1; }
    return;
  }
  if (K.wait > 0) { K.wait -= dt; K.moving = false; return; }
  const a = KING_ROUTE[K.i], b = KING_ROUTE[(K.i + 1) % KING_ROUTE.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  K.u += dt * 0.45 / len; K.moving = true;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  K.face = (dx - dy) >= 0 ? 1 : -1;
  if (K.u >= 1) { K.u = 0; K.i = (K.i + 1) % KING_ROUTE.length; if (rand() < 0.6) K.wait = 1.5 + rand() * 4; }
}
function kingPos() {
  const K = SIM.king, k = SIM.keep;
  if (K.unit) return [K.unit.x, K.unit.y, K.unit.z];
  const a = KING_ROUTE[K.i], b = KING_ROUTE[(K.i + 1) % KING_ROUTE.length];
  return [k.x + a[0] + (b[0] - a[0]) * K.u, k.y + a[1] + (b[1] - a[1]) * K.u, keepTopZ()];
}
function kingThoughts() {
  const out = [], P = SIM.popularity;
  out.push(P >= 70 ? 'The people love their king, and he knows it.' : P >= 45 ? 'He watches the village with a careful eye.' : 'He frets that the people grumble against him.');
  if (SIM.starving) out.push('"Bread! My people must have bread!"');
  else if (SIM.variety >= 3) out.push('He is pleased by the full larders.');
  const walls = SIM.buildings.filter(b => b.type === 'wall').length;
  out.push(walls >= 40 ? 'He admires the long sweep of his walls.' : walls ? 'He dreams of taller, longer walls.' : '"A castle with no walls is no castle at all."');
  if (SIM.soldiers.length) out.push(`${SIM.soldiers.length} soldier${SIM.soldiers.length > 1 ? 's' : ''} salute him from the battlements.`);
  return out;
}

// ---------- hooks ----------
let _folkT = 0;
function folkTick(dt) {
  updateKing(dt);
  _folkT -= dt;
  if (_folkT <= 0) {
    _folkT = 3;
    for (const w of SIM.workers) if (!w.first) meetNeighbours(w);
    assignHomes();
  }
}
