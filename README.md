# Fortify — peaceful castle builder (first playable)

Open `index.html` in Chrome or Edge (double-click works, no install or build step).

## What's in this build
- **Isometric living settlement**: procedurally painted terrain (grass, fertile meadow, rock, iron, river, lake), swaying forests, cloud shadows, day/night with lit windows, chimney smoke.
- **Visible workers & physical logistics**: every good is carried by hand: woodcutters fell trees, farmers tend fields that visibly grow, millers fetch wheat from the stockpile, bakers deliver bread to the granary. Reservations stop double-spending; full storage stalls production with a clear reason.
- **Production chains**: wood, stone, iron · apples, cheese · wheat → flour → bread · hops → ale → inn.
- **31 original buildings** in 7 tabs: Castle (stone walls, palisade, gates, gatehouse, square and round towers), Settlement, Industry, Farms, Food & Drink, Faith (chapel → church → cathedral), Rule (gardens, statues, fountain, maypole vs. stocks, stern monument, watch post).
- **Governance (docs 03/10)**: separate Happiness, Fear and Loyalty. Popularity = 0.7·H + 0.3·L, migration above 60 and below 40, rations, taxes, working hours, productivity multiplier, ruler reputation label (Beloved … Tyrannical), festivals. Expectations rise with town size, so growth needs services.
- **Ruler's Ledger** (L): every factor and its points, targets and trends, a chart of the realm, last month's numbers.
- **Market**, **Stores**, optional peaceful events, **Creative mode**, save/load + autosave (browser storage), minimap.
- No enemies, no game over. A loyal core of 8 villagers never leaves, so you can always recover.

## Castle update (build 2)
- 5×5 keep with three tiers (Stone Keep → Great Keep → Royal Castle), upgraded from the keep's panel. Each tier adds housing, safety and loyalty.
- The gathering fire sits in a paved courtyard right outside the keep's door. The courtyard is kept clear.
- Homes and workshops need a one-tile gap between them. Walls, gates, towers and 1×1 ornaments are exempt, and farms may touch other farms.
- Stone walls, towers and gatehouses have a walkable wall-walk. Soldiers climb up by Wall Stairs (built against a wall) or inside a gatehouse.
- The Barracks trains idle villagers into spearmen or archers. Soldiers can be box-selected, moved, set to patrol, sent to man the walls (archers take towers first) or disbanded. They raise safety, eat food and draw pay; unpaid soldiers desert.
- Look: soft baked cast shadows on buildings and trees, a warm/cool colour grade, and a frosted-glass interface.
- Saves are now version 2. Saves from build 1 are refused with a message.

## Builders and repairs (build 3)
- Materials are paid at placement. Builders then carry them from the nearest stockpile, and a site only rises as far as its delivered materials allow. One builder can carry a load for a run of nearby wall tiles.
- The keep's royal masons (2, 3 or 4 by tier), the new Mason's Lodge (3 masons) and idle villagers all build. The "Build first" button puts a site at the front of the queue.
- Buildings wear each month. Wood wears faster than stone. The Great Storm event damages several buildings at once.
- Worn buildings show grime and cracks. Below 50% they work at reduced strength.
- Masons repair anything below 75%, using a little of its main material. This can be switched off in the menu, and the Repair button orders a repair by hand.

## Castle life (build 4)
- Buildings can be placed right next to each other: there is no spacing rule.
- Every villager has a name, age, background, two personality traits, something they love, a hobby, friends and sometimes a rival. Click one to read about them and their mood.
- Villagers marry friends, have children, and children come of age at 15 and join the village. Couples share a home.
- Click a house to see whose home it is and everyone living there; names are clickable.
- The king walks the roof of the keep. Click him for his view of the realm.
- The granary is open-topped: you can see the food inside, and it fills up as stock grows.
- The colours are warmer and sunnier.

## Audio
Sound effects, a village ambience loop, a music loop and two herald voice lines were made with ElevenLabs and live in `assets/audio` (see `assets/audio/MANIFEST.md`). Any missing file falls back to a synthesized sound. Sound and Music can each be switched off in the menu.

## Controls
Left click: select or build · Left-drag: box-select soldiers · Right click: cancel, or order selected soldiers · Right-drag or WASD: pan · Wheel: zoom · Walls: drag a line (Shift for a rectangle) · Roads: drag to paint · F: select all soldiers
Space: pause · 1/2/3: speed · H: keep · L: ledger · I: stores · M: market · X: demolish · Esc: menu

## Code layout
`js/data.js` holds all tuning (buildings, costs, policies, events); edit numbers there.
`js/art.js` procedural sprites · `js/world.js` terrain + A* · `js/sim.js` simulation · `js/render.js` drawing · `js/ui.js` interface · `js/main.js` input + loop.

## Decisions to confirm (proposed, per doc 09)
- Engine: plain HTML5 Canvas + JavaScript for a fast, shareable vertical slice. Porting the data-driven model to Godot later is straightforward.
- One in-game month = 20 seconds at 1× speed.
- Biome: temperate first; desert oasis later.
- Advanced crime, sanitation and disease modules are not built yet.
