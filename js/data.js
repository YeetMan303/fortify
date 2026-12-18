'use strict';
// All tuning values are proposals (see design doc 13) and live here so they can be edited in one place.
const DAY_SECONDS = 20;          // one in-game month passes every DAY_SECONDS at 1x speed
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const START_YEAR = 1187;

const RES = {
  wood:   { name: 'Wood',   store: 'stockpile', buy: 4,  sell: 2 },
  stone:  { name: 'Stone',  store: 'stockpile', buy: 9,  sell: 4 },
  iron:   { name: 'Iron',   store: 'stockpile', buy: 28, sell: 13 },
  wheat:  { name: 'Wheat',  store: 'stockpile', buy: 7,  sell: 3 },
  flour:  { name: 'Flour',  store: 'stockpile', buy: 12, sell: 5 },
  hops:   { name: 'Hops',   store: 'stockpile', buy: 7,  sell: 3 },
  ale:    { name: 'Ale',    store: 'stockpile', buy: 14, sell: 6 },
  apples: { name: 'Apples', store: 'granary', food: true, buy: 8,  sell: 4 },
  cheese: { name: 'Cheese', store: 'granary', food: true, buy: 10, sell: 5 },
  bread:  { name: 'Bread',  store: 'granary', food: true, buy: 9,  sell: 4 },
  peaches: { name: 'Peaches', store: 'granary', food: true, buy: 9, sell: 4 },
  applepie: { name: 'Apple Pies', store: 'granary', food: true, buy: 16, sell: 8 },
  peachpie: { name: 'Peach Pies', store: 'granary', food: true, buy: 18, sell: 9 },
  veg:     { name: 'Vegetables', store: 'granary', food: true, buy: 7, sell: 3 },
  fish:    { name: 'Fish', store: 'granary', food: true, buy: 9, sell: 4 },
  honey:   { name: 'Honey', store: 'granary', food: true, buy: 14, sell: 7 },
  meat:    { name: 'Sausages & Ham', store: 'granary', food: true, buy: 15, sell: 7 },
  cider:   { name: 'Cider', store: 'stockpile', buy: 14, sell: 6 },
  pigs:    { name: 'Pigs', store: 'stockpile', buy: 12, sell: 6 },
  hides:   { name: 'Hides', store: 'stockpile', buy: 8, sell: 4 },
  leather: { name: 'Leather', store: 'stockpile', buy: 24, sell: 12, good: true },
  wool:    { name: 'Wool', store: 'stockpile', buy: 8, sell: 4 },
  cloth:   { name: 'Cloth', store: 'stockpile', buy: 22, sell: 11, good: true },
  clothes: { name: 'Fine Clothes', store: 'stockpile', buy: 42, sell: 21, good: true },
  candles: { name: 'Candles', store: 'stockpile', buy: 18, sell: 10, good: true },
  pots:    { name: 'Pots', store: 'stockpile', buy: 15, sell: 8, good: true },
  herbs:   { name: 'Herbs', store: 'stockpile', buy: 8, sell: 4 },
  spears: { name: 'Spears', store: 'armoury', weapon: true, buy: 30, sell: 14 },
  bows:   { name: 'Bows',   store: 'armoury', weapon: true, buy: 40, sell: 18 },
  swords: { name: 'Swords', store: 'armoury', weapon: true, buy: 70, sell: 32 },
};
const WEAPONS = ['spears', 'bows', 'swords'];
const FOODS = ['apples', 'peaches', 'veg', 'fish', 'cheese', 'bread', 'honey', 'meat', 'applepie', 'peachpie'];
const FEAST_FOODS = ['applepie', 'peachpie', 'meat', 'honey'];
// what the trading post may sell, and how much of each the town keeps back for itself
const TRADE_GOODS = { pots: 10, candles: 15, leather: 12, cloth: 8, clothes: 20, wool: 20, hides: 10, cider: 30, honey: 40 };
const PIE_OF = { apples: 'applepie', peaches: 'peachpie' };
const MATERIALS = ['wood', 'stone', 'iron'];

const POLICY = {
  ration: [
    { name: 'No Rations',   eat: 0,    score: 0 },
    { name: 'Half Rations', eat: 0.5,  score: 35 },
    { name: 'Normal',       eat: 1,    score: 62 },
    { name: 'Extra',        eat: 1.5,  score: 80 },
    { name: 'Double',       eat: 2,    score: 94 },
  ],
  tax: [
    { name: 'Relief',     gold: -0.8, score: 96 },
    { name: 'No Tax',     gold: 0,    score: 80 },
    { name: 'Low',        gold: 0.6,  score: 62 },
    { name: 'Fair',       gold: 1.0,  score: 48 },
    { name: 'High',       gold: 1.5,  score: 30 },
    { name: 'Crushing',   gold: 2.2,  score: 10 },
  ],
  hours: [
    { name: 'Lenient',    prod: 0.88, score: 85, stress: 0,  fear: 0 },
    { name: 'Normal',     prod: 1.0,  score: 62, stress: 12, fear: 4 },
    { name: 'Long Days',  prod: 1.15, score: 38, stress: 45, fear: 18 },
    { name: 'Gruelling',  prod: 1.3,  score: 15, stress: 78, fear: 34 },
  ],
};
const FOOD_PER_PERSON = 0.22;  // food units eaten per person per month at Normal rations

// Building categories for the construction ribbon
const CATEGORIES = [
  { id: 'castle',   name: 'Castle' },
  { id: 'town',     name: 'Settlement' },
  { id: 'industry', name: 'Industry' },
  { id: 'farm',     name: 'Farms' },
  { id: 'food',     name: 'Food & Drink' },
  { id: 'faith',    name: 'Faith' },
  { id: 'military', name: 'Military' },
  { id: 'rule',     name: 'Rule' },
];

// footprint w,h; cost; workers; terrain rule; job; services
const BUILDINGS = {
  keep: { name: 'Keep', cat: null, w: 10, h: 10, aw: 5, ah: 5, cost: {}, housing: 12, buildTime: 1, desc: 'Seat of your rule. Holds the treasury.', fort: 6 },
  campfire: { name: 'Gathering Fire', cat: null, w: 2, h: 2, aw: 1, ah: 1, cost: {}, walkable: true, buildTime: 1, desc: 'Idle villagers gather here waiting for work.' },

  // ---- Castle ----
  wall: { name: 'Stone Wall', cat: 'castle', w: 2, h: 2, aw: 1, ah: 1, cost: { stone: 1 }, drag: true, line: true, buildTime: 3, fort: 0.35, rampart: true, desc: 'Drag a line of crenellated wall (hold Shift for a rectangle). Soldiers walk the battlements; reach them by stairs or a gatehouse.' },
  stairs: { name: 'Wall Stairs', cat: 'castle', w: 2, h: 2, aw: 1, ah: 1, cost: { stone: 4 }, buildTime: 4, rampart: true, desc: 'Stone steps up onto a wall. Must be built against a stone wall.' },
  palisade: { name: 'Palisade', cat: 'castle', w: 1, h: 1, aw: 1, ah: 1, cost: { wood: 1 }, drag: true, line: true, buildTime: 2, fort: 0.15, desc: 'Cheap sharpened-timber fence. Drag to place.' },
  woodgate: { name: 'Timber Gate', cat: 'castle', w: 2, h: 2, aw: 1, ah: 1, cost: { wood: 6 }, walkable: true, buildTime: 4, fort: 0.5, desc: 'Passable gate for palisades and walls.' },
  gatehouse: { name: 'Gatehouse', cat: 'castle', w: 4, h: 4, aw: 2, ah: 2, cost: { stone: 20 }, walkable: true, buildTime: 12, fort: 4, rampart: true, desc: 'Fortified stone gate. Villagers pass beneath; soldiers climb inside it to the battlements.' },
  tower: { name: 'Square Tower', cat: 'castle', w: 4, h: 4, aw: 2, ah: 2, cost: { stone: 24 }, buildTime: 14, fort: 4, rampart: true, desc: 'Tall stone tower joined to the wall-walk. A lookout post for your soldiers.' },
  roundtower: { name: 'Round Tower', cat: 'castle', w: 4, h: 4, aw: 2, ah: 2, cost: { stone: 32 }, buildTime: 16, fort: 5, rampart: true, desc: 'Strong round tower with a crenellated crown, joined to the wall-walk.' },

  // ---- Military ----
  barracks: { name: 'Barracks', cat: 'military', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 20, stone: 25 }, buildTime: 14, fort: 2, desc: 'Trains idle villagers into soldiers you can command, using weapons from the armoury. Houses up to 16 soldiers.', barracks: 16, smoke: true },
  armoury: { name: 'Armoury', cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 10 }, storage: { kind: 'armoury', cap: 240 }, buildTime: 8, desc: 'Stores spears, bows and swords until the barracks hands them out.' },
  poleturner: { name: "Pole Turner's", cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 12 }, workers: 1, buildTime: 7,
               job: { kind: 'process', in: 'wood', inAmt: 2, out: 'spears', amt: 1, work: 9 }, desc: 'Turns wood into spears for spearmen and the town guard.' },
  fletcher: { name: "Fletcher's", cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 12 }, workers: 1, buildTime: 7,
               job: { kind: 'process', in: 'wood', inAmt: 2, out: 'bows', amt: 1, work: 11 }, desc: 'Carves wood into bows for archers.' },
  blacksmith: { name: 'Blacksmith', cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 8 }, workers: 1, buildTime: 9, smoke: true,
               job: { kind: 'process', in: 'iron', inAmt: 1, out: 'swords', amt: 1, work: 13 }, desc: 'Forges iron into swords for men-at-arms.' },
  guardhouse: { name: 'Guardhouse', cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 12 }, buildTime: 9, guards: 6, fort: 1, smoke: true, desc: 'Home of the town guard: up to 6 constables who walk the streets, catch thieves and chase off wolves on their own.' },

  stables: { name: 'Stables', cat: 'military', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 30, gold: 60 }, buildTime: 12, desc: 'Horses for mounted knights (trained at the barracks), and faster trade carts.' },
  belltower: { name: 'Bell Tower', cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 18 }, buildTime: 10, safety: 15, desc: 'Rings out when wolves or thieves are spotted, so guards and soldiers rush to stop them.' },

  // ---- Settlement ----
  hovel: { name: 'Hovel', cat: 'town', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 6 }, housing: 8, buildTime: 6, desc: 'Thatched timber home for 8 villagers.', smoke: true },
  cottage: { name: 'Stone Cottage', cat: 'town', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 8, stone: 8 }, housing: 14, buildTime: 10, desc: 'Sturdy home for 14 villagers.', smoke: true },
  stockpile: { name: 'Stockpile', cat: 'town', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 4 }, storage: { kind: 'stockpile', cap: 900 }, buildTime: 3, desc: 'Stores wood, stone, iron, grain, flour, hops and ale.' },
  granary: { name: 'Granary', cat: 'town', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 12 }, storage: { kind: 'granary', cap: 2400 }, buildTime: 8, desc: 'Stores apples, peaches, cheese, bread and pies. Rations are drawn from here.' },
  market: { name: 'Market', cat: 'town', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 12 }, buildTime: 8, desc: 'Lets you buy and sell goods. Townsfolk browse its stalls.', amenity: 4, leisure: true },
  lodge: { name: "Mason's Lodge", cat: 'town', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 15, stone: 5 }, workers: 3, buildTime: 8, smoke: true,
               job: { kind: 'build' }, desc: 'Three masons who haul materials to building sites, raise new buildings and repair worn ones.' },
  tradingpost: { name: 'Trading Post', cat: 'town', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 20, gold: 60 }, workers: 1, buildTime: 9,
               job: { kind: 'sell' }, desc: 'A merchant sells spare pots, candles, leather, cloth, clothes, wool, cider and honey for gold, keeping some back for the town.' },
  healer: { name: "Healer's Hut", cat: 'town', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10 }, workers: 1, buildTime: 6,
               job: { kind: 'inn' }, fills: ['herbs'], heals: 60, desc: 'A wise woman with herbal remedies keeps 60 villagers healthy and softens summer fevers.' },
  bathhouse: { name: 'Bathhouse', cat: 'town', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 15, stone: 20, gold: 80 }, buildTime: 12, smoke: true, amenity: 8, health: 35, leisure: true, desc: 'Steaming tubs of hot water. +Health, +Happiness.' },
  well: { name: 'Well', cat: 'town', w: 2, h: 2, aw: 1, ah: 1, cost: { wood: 4, gold: 30 }, buildTime: 4, health: 25, desc: 'Clean water keeps 25 villagers healthy.' },
  path: { name: 'Dirt Road', cat: 'town', w: 1, h: 1, aw: 1, ah: 1, cost: {}, drag: true, terrainPaint: true, buildTime: 0, desc: 'Drag to lay roads. Villagers walk faster on roads.' },

  // ---- Industry ----
  woodcutter: { name: "Woodcutter's Hut", cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 3 }, workers: 1, buildTime: 5,
               job: { kind: 'tree', out: 'wood', amt: 5, chop: 3.5, work: 2.5, radius: 36 }, desc: 'Fells nearby trees and saws them into planks.' },
  quarry: { name: 'Stone Quarry', cat: 'industry', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 20 }, workers: 2, terrain: 'rock', buildTime: 10,
               job: { kind: 'extract', out: 'stone', amt: 4, work: 9 }, desc: 'Cuts stone blocks. Must be placed on grey rock.' },
  ironmine: { name: 'Iron Mine', cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 20, gold: 40 }, workers: 1, terrain: 'iron', buildTime: 10,
               job: { kind: 'extract', out: 'iron', amt: 2, work: 12 }, desc: 'Digs iron ore. Must be placed on red iron deposits.', smoke: true },

  potter: { name: "Potter's Kiln", cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 4 }, workers: 1, buildTime: 7, smoke: true,
               job: { kind: 'extract', out: 'pots', amt: 2, work: 12, anim: 'hammer' }, desc: 'Digs clay and fires it into pots. A good to sell.' },
  candlemaker: { name: 'Chandler', cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10 }, workers: 1, buildTime: 6, smoke: true,
               job: { kind: 'process', in: 'honey', inAmt: 2, out: 'candles', amt: 2, work: 9 }, desc: 'Makes beeswax candles. Candles in the chapels make worship reach further.' },
  tannery: { name: 'Tannery', cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10 }, workers: 1, buildTime: 6,
               job: { kind: 'process', in: 'hides', inAmt: 2, out: 'leather', amt: 1, work: 10 }, desc: 'Tans hides into leather, for knights\' saddles or for sale.' },
  weaver: { name: "Weaver's", cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 12 }, workers: 1, buildTime: 7,
               job: { kind: 'process', in: 'wool', inAmt: 2, out: 'cloth', amt: 1, work: 9 }, desc: 'Weaves wool into cloth on a great loom.' },
  tailor: { name: 'Tailor', cat: 'industry', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 4 }, workers: 1, buildTime: 7,
               job: { kind: 'process', in: 'cloth', inAmt: 1, out: 'clothes', amt: 2, work: 10 }, desc: 'Sews fine clothes. Well-dressed villagers are happier and wear brighter colours.' },

  // ---- Farms ----
  orchard: { name: 'Apple Orchard', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 6 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 6,
               job: { kind: 'farm', out: 'apples', amt: 8, grow: 18 }, desc: 'Grows apples. Builds on any grassland.' },
  peachorchard: { name: 'Peach Orchard', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 8 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 6,
               job: { kind: 'farm', out: 'peaches', amt: 7, grow: 18 }, desc: 'Grows sweet peaches. Builds on any grassland.' },
  veggarden: { name: 'Vegetable Garden', cat: 'farm', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 4 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 4,
               job: { kind: 'farm', out: 'veg', amt: 4, grow: 11 }, desc: 'A small plot of cabbages, carrots and leeks. Fits in the gaps between houses.' },
  apiary: { name: 'Apiary', cat: 'farm', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 6 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 5,
               job: { kind: 'farm', out: 'honey', amt: 3, grow: 16 }, desc: 'Straw beehives among the flowers. Honey to eat, and wax for the candle maker.' },
  herbgarden: { name: 'Herb Garden', cat: 'farm', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 4 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 4,
               job: { kind: 'farm', out: 'herbs', amt: 4, grow: 12 }, desc: 'Sage, comfrey and feverfew for the healer.' },
  pigfarm: { name: 'Pig Farm', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 10 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 7, animals: 'pig',
               job: { kind: 'farm', out: 'pigs', amt: 3, grow: 18 }, desc: 'Raises pigs for the butcher. Builds on any grassland.' },
  sheepfarm: { name: 'Sheep Farm', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 10 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 7, animals: 'sheep',
               job: { kind: 'farm', out: 'wool', amt: 5, grow: 18 }, desc: 'Sheep are sheared for wool for the weaver. Builds on any grassland.' },
  fishinghut: { name: 'Fishing Hut', cat: 'farm', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 8 }, workers: 1, terrain: 'shore', buildTime: 5,
               job: { kind: 'fish', out: 'fish', amt: 4, work: 9 }, desc: 'A fisherman casts his line from the bank. Must be built beside a lake.' },
  dairy: { name: 'Dairy Farm', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 10 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 8,
               animals: 'cow', job: { kind: 'farm', out: 'cheese', amt: 7, grow: 20 }, desc: 'Cows give milk for cheese. Builds on any grassland.' },
  wheatfarm: { name: 'Wheat Farm', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 15 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 8,
               job: { kind: 'farm', out: 'wheat', amt: 8, grow: 18 }, desc: 'Grows wheat for the mill. Builds on any grassland.' },
  hopfarm: { name: 'Hop Farm', cat: 'farm', w: 5, h: 5, aw: 3, ah: 3, cost: { wood: 15 }, workers: 1, terrain: 'meadow', farm: true, buildTime: 8,
               job: { kind: 'farm', out: 'hops', amt: 6, grow: 18 }, desc: 'Grows hops for the brewery. Builds on any grassland.' },

  // ---- Food & drink ----
  mill: { name: 'Windmill', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 20 }, workers: 1, buildTime: 10,
               job: { kind: 'process', in: 'wheat', inAmt: 3, out: 'flour', amt: 3, work: 6 }, desc: 'Grinds wheat into flour.' },
  bakery: { name: 'Bakery', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10 }, workers: 1, buildTime: 7, smoke: true,
               job: { kind: 'process', in: 'flour', inAmt: 2, out: 'bread', amt: 4, work: 7 }, desc: 'Bakes flour into bread. Bread goes to the granary.' },
  piekitchen: { name: 'Pie Kitchen', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 12, stone: 4 }, workers: 1, buildTime: 8, smoke: true,
               job: { kind: 'pie', flour: 1, fruitAmt: 2, amt: 5, work: 8 }, desc: 'Bakes apple pies and peach pies from flour and fruit. Pies feed more people and make them happier.' },
  ciderpress: { name: 'Cider Press', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 12 }, workers: 1, buildTime: 7,
               job: { kind: 'process', in: 'apples', inAmt: 3, out: 'cider', amt: 2, work: 8 }, desc: 'Presses apples into cider. Inns pour cider as well as ale.' },
  butcher: { name: 'Butcher', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10, stone: 4 }, workers: 1, buildTime: 7, smoke: true,
               job: { kind: 'process', in: 'pigs', inAmt: 1, out: 'meat', amt: 4, work: 8, extra: { hides: 1 } }, desc: 'Turns pigs into sausages and ham. The hides go to the tannery.' },
  brewery: { name: 'Brewery', cat: 'food', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 10 }, workers: 1, buildTime: 7, smoke: true,
               job: { kind: 'process', in: 'hops', inAmt: 2, out: 'ale', amt: 2, work: 8 }, desc: 'Brews hops into ale for the inns.' },
  inn: { name: 'Inn', cat: 'food', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 20, gold: 100 }, workers: 1, buildTime: 12, smoke: true, leisure: true,
               job: { kind: 'inn' }, fills: ['ale', 'cider'], serves: 45, desc: 'The innkeeper fetches ale or cider and serves up to 45 villagers. Raises happiness.' },
  feasthall: { name: 'Feast Hall', cat: 'food', w: 4, h: 4, aw: 3, ah: 3, cost: { wood: 25, stone: 10, gold: 80 }, workers: 1, buildTime: 14, smoke: true, leisure: true,
               job: { kind: 'inn' }, fills: FEAST_FOODS, feast: 60, desc: 'Long tables of pies, ham and honey cakes. Feasts up to 60 villagers and lifts their spirits a great deal.' },

  // ---- Faith ----
  chapel: { name: 'Chapel', cat: 'faith', w: 3, h: 3, aw: 2, ah: 2, cost: { stone: 10, gold: 200 }, workers: 1, buildTime: 12, leisure: true,
               job: { kind: 'priest' }, faith: 30, desc: 'A priest tends the faithful. Serves 30 villagers.' },
  church: { name: 'Church', cat: 'faith', w: 4, h: 4, aw: 3, ah: 3, cost: { stone: 30, gold: 450 }, workers: 1, buildTime: 20, leisure: true,
               job: { kind: 'priest' }, faith: 75, desc: 'A parish church with bell tower. Serves 75 villagers.' },
  cathedral: { name: 'Cathedral', cat: 'faith', w: 6, h: 6, aw: 4, ah: 4, cost: { stone: 90, iron: 15, gold: 1200 }, workers: 2, buildTime: 40, leisure: true,
               job: { kind: 'priest' }, faith: 200, prestige: 10, desc: 'A towering cathedral. Serves 200 villagers and inspires awe.' },

  // ---- Rule: delights and fear ----
  garden: { name: 'Garden', cat: 'rule', w: 3, h: 3, aw: 2, ah: 2, cost: { gold: 40 }, buildTime: 4, amenity: 6, leisure: true, desc: 'Hedges and flowers. +Happiness.', good: true },
  statue: { name: 'Statue', cat: 'rule', w: 2, h: 2, aw: 1, ah: 1, cost: { stone: 8, gold: 60 }, buildTime: 6, amenity: 8, desc: 'A noble statue. +Happiness.', good: true },
  fountain: { name: 'Fountain', cat: 'rule', w: 3, h: 3, aw: 2, ah: 2, cost: { stone: 15, gold: 100 }, buildTime: 8, amenity: 13, health: 10, leisure: true, desc: 'Splashing fountain. +Happiness, a little health.', good: true },
  maypole: { name: 'Maypole', cat: 'rule', w: 2, h: 2, aw: 1, ah: 1, cost: { wood: 8, gold: 50 }, buildTime: 4, amenity: 10, leisure: true, desc: 'Ribbons and dancing. +Happiness.', good: true },
  tiltyard: { name: 'Tiltyard', cat: 'rule', w: 6, h: 4, aw: 3, ah: 2, cost: { wood: 30, gold: 150 }, buildTime: 12, amenity: 16, prestige: 3, leisure: true, good: true, desc: 'Knights joust before cheering crowds. +Happiness, +Loyalty.' },
  stocks: { name: 'Stocks', cat: 'rule', w: 2, h: 2, aw: 1, ah: 1, cost: { wood: 6, gold: 30 }, buildTime: 4, fear: 6, desc: 'A symbol of harsh justice. +Fear (faster work, less loyalty).', bad: true },
  effigy: { name: 'Stern Monument', cat: 'rule', w: 2, h: 2, aw: 1, ah: 1, cost: { stone: 10, gold: 60 }, buildTime: 6, fear: 10, desc: "A glowering likeness of the lord. +Fear.", bad: true },
  guardpost: { name: 'Watch Post', cat: 'military', w: 3, h: 3, aw: 2, ah: 2, cost: { wood: 15, gold: 40 }, workers: 1, buildTime: 7,
               job: { kind: 'guard' }, fear: 4, safety: 30, desc: 'A watchman patrols the streets. +Safety, a little fear.' },
};

// Worker clothing by job
// Heights (in screen px) of walkable battlements, by building type
const RAMPART_Z = { wall: 46, stairs: 27, gatehouse: 72, tower: 98, roundtower: 94 };
const KEEP_TIERS = [
  { name: 'Stone Keep', fort: 6, housing: 12, prestige: 0, masons: 2 },
  { name: 'Great Keep', fort: 10, housing: 20, prestige: 4, masons: 3, cost: { stone: 120, wood: 40, gold: 500 }, desc: 'Adds a great hall wing and a second tower. +Housing, +Safety, +Loyalty.' },
  { name: 'Royal Castle', fort: 16, housing: 30, prestige: 10, masons: 4, cost: { stone: 260, iron: 20, gold: 1400 }, desc: 'A towering royal donjon with gilded spires. The pride of the realm.' },
];
// each soldier is trained from an idle villager and takes one weapon from the armoury
const SOLDIER_TYPES = {
  spear:  { name: 'Spearman', at: 'barracks', cost: { gold: 10, spears: 1 }, upkeep: 1, safety: 7, desc: 'Steady troops with spear and shield.' },
  archer: { name: 'Archer', at: 'barracks', cost: { gold: 15, bows: 1 }, upkeep: 1.5, safety: 9, desc: 'Bowmen who shoot from afar, best placed on walls and towers.' },
  sword:  { name: 'Man-at-Arms', at: 'barracks', cost: { gold: 30, swords: 1 }, upkeep: 2.5, safety: 14, desc: 'Armoured swordsmen. Hard to bring down and hit hard.' },
  knight: { name: 'Mounted Knight', at: 'barracks', needs: 'stables', cost: { gold: 50, swords: 1, leather: 2 }, upkeep: 4, safety: 22, desc: 'Armoured knights on warhorses: fast and deadly. Needs stables.' },
  guard:  { name: 'Town Guard', at: 'guardhouse', cost: { gold: 10, spears: 1 }, upkeep: 1, safety: 10, desc: 'Constables who patrol the town by themselves and deal with trouble.' },
};

const JOB_COLORS = {
  idle: '#8a7a5c', woodcutter: '#4f6b2e', quarry: '#7d7a72', ironmine: '#7a3f2e',
  orchard: '#9a4a3a', peachorchard: '#d9824a', piekitchen: '#e6d2b0', dairy: '#d9d2bf', wheatfarm: '#c49a3a', hopfarm: '#5e8a3a',
  mill: '#e2dccb', bakery: '#efe7d2', brewery: '#8a5a2e', inn: '#7a2e2e',
  lodge: '#a8713e', mason: '#a8713e', chapel: '#2e2a35', church: '#2e2a35', cathedral: '#5a2e6b', guardpost: '#3a4f7a', poleturner: '#7a5a3a', fletcher: '#4f6b3e', blacksmith: '#3e3a38', veggarden: '#6a8a3a', apiary: '#c8962a', herbgarden: '#5a7a4a', pigfarm: '#8a6a4a', sheepfarm: '#d8d0bc', fishinghut: '#4a6a7a', ciderpress: '#a87a3a', butcher: '#b8a898', feasthall: '#7a3a2a', potter: '#a8603a', candlemaker: '#d8c070', tannery: '#6a4a2a', weaver: '#7a6a9a', tailor: '#8a3a5a', tradingpost: '#4a5a3a', healer: '#5a6a3a',
};

const EVENTS = [
  { id: 'merchant', name: 'Travelling Merchants', days: 3, desc: 'Merchants pay 40% more for your goods.', good: true },
  { id: 'minstrels', name: 'Wandering Minstrels', days: 3, desc: 'Music in the streets. +8 happiness.', good: true, happy: 8 },
  { id: 'harvest', name: 'Bountiful Season', days: 4, desc: 'Farms grow 50% faster.', good: true, farm: 1.5 },
  { id: 'drought', name: 'Dry Spell', days: 3, desc: 'Farms grow 40% slower.', farm: 0.6 },
  { id: 'rats', name: 'Rats in the Granary', days: 0, desc: 'Rats spoiled some food.' },
  { id: 'pilgrims', name: 'Pilgrims Arrive', days: 0, desc: 'Pilgrims leave gifts at your churches.', good: true, needs: 'faith' },
  { id: 'storm', name: 'Great Storm', days: 1, desc: 'Wind and rain batter your buildings.', storm: true },
  { id: 'fever', name: 'Summer Fever', days: 3, desc: 'Sickness spreads. Wells and fountains reduce its effect.', happy: -8, healthHit: true },
];
