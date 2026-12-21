export const W = 1200;
export const H = 700;
export const AGES = ["Dark Age", "Feudal Age", "Castle Age", "Imperial Age"];
export const AGE_COST = [null, { food: 200, wood: 100 }, { food: 300, gold: 150 }, { food: 400, wood: 200, gold: 250 }];
export const VILLAGER = { food: 50 };
export const SOLDIER = { food: 60, gold: 25 };
export const UNIT_TYPES = {
  infantry: { role: "infantry", name: "Swordsman", plural: "Swordsmen", trait: "Cuts down archers and siege engines",
    hp: 55, speed: 45, reach: 11, interval: 1, gateBonus: 0 },
  spear: { role: "spear", name: "Spearman", plural: "Spearmen", trait: "Long thrusts against cavalry",
    hp: 46, speed: 42, reach: 15, interval: 1.1, gateBonus: -1 },
  archer: { role: "archer", name: "Archer", plural: "Archers", trait: "Picks off spearmen at range",
    hp: 34, speed: 44, reach: 86, interval: 1.35, gateBonus: -4 },
  cavalry: { role: "cavalry", name: "Horseman", plural: "Horsemen", trait: "Runs down infantry and archers",
    hp: 58, speed: 66, reach: 13, interval: 1.15, gateBonus: -2 },
  siege: { role: "siege", name: "Battering Ram", plural: "Battering Rams", trait: "Crushes structures but weak against units",
    hp: 100, speed: 32, reach: 13, interval: 1.8, gateBonus: 44 },
  scout: { role: "scout", name: "Scout", plural: "Scouts", trait: "Fast, lightly armored worker raider",
    hp: 24, speed: 85, reach: 10, interval: .9, gateBonus: -6 },
};
export const ARCHERY = {
  cost: { wood: 60 }, seconds: 6, interval: 2, capacity: 4, bonus: 25,
  tiers: [null,
    { name: "Archery post", maxHp: 120, damage: 4, range: 145 },
    { name: "Stone tower", maxHp: 160, damage: 5, range: 155 },
    { name: "Imperial tower", maxHp: 200, damage: 6, range: 165 },
  ],
};
export const canGarrison = post => !post.buildLeft && post.hp > post.tier.maxHp * .15;
export const freeSlots = (c, post) => canGarrison(post) ? ARCHERY.capacity - c.villagers.filter(v => v.order?.post === post).length : 0;
export const TC_HP = 900;
export const defenses = [
  { maxGateHp: 180, towerDamage: 7, towerRange: 125 },
  { maxGateHp: 220, towerDamage: 8, towerRange: 135 },
  { maxGateHp: 260, towerDamage: 9, towerRange: 145 },
  { maxGateHp: 300, towerDamage: 10, towerRange: 155 },
];
export const buildingScale = .75;
export const gateOffset = 46 * buildingScale;
export const wallWidth = 264 * buildingScale;
export const gatePath = gateOffset + 19;
export const TRUCE = 45;
export const WEIGHT = { food: 2, wood: 1, gold: 1.2 };
const grove = [[0,12],[-34,1],[34,1],[-13,-16],[16,-21],
  [-46,-27],[46,-29],[0,-44],[-30,-53],[30,-56]];
export const RESOURCE_COLOR = { food: "#e0483c", wood: "#9a6a35", gold: "#f4cc4a" };

export const COLONIES = [
  {
    id: "jpm",
    name: "JPMorgan Chase",
    role: "Payments & wealth management",
    banner: "Japanese stronghold",
    unit: { role: "infantry", name: "Samurai", plural: "Samurai", trait: "Rapid katana strikes", hp: 62, reach: 11, interval: 0.85, gateBonus: 0 },
    commander: "Tokugawa Ieyasu",
    voice: {
      age: ["The granaries are full enough. Now I can arm the Samurai.", "Give our archers a longer reach. Time favors us behind these walls.", "I’ve saved for this. Raise the strongest gate we can build."],
      attack: "I’ve counted their defenders. Send the Samurai in together.",
      breach: "The way is open. Take the town before they rebuild.",
      hold: "Let them spend their strength beneath our towers.",
      recall: "I won’t trade our home for a siege. Bring the army back.",
      ally: "One rival at a time. Shall we begin with",
      accept: "Agreed. Our quarrel can wait.",
      betray: "Our pact has served its purpose. I end it here.",
      betrayed: "I’ll remember what your word is worth.",
    },
    advantage: "50% more HP per repair",
    drawback: "−1 damage per tower arrow",
    repairHp: 3, towerBonus: -1, marchSpeed: 45, fireRatePerVillager: 10,
    strategy: "Build a strong economy. When two towns are equally vulnerable, eliminate the larger army’s base.",
    openingWorkers: 9,
    raidSize: 5,
    color: "#2f5fb3",
    x: 195,
    y: 155,
    years: "Nov 2019–Nov 2025",
    summary: "Six years building enterprise payment and wealth-management applications.",
    nodes: { food: [115, 260], wood: [307, 347], gold: [325, 75] },
    spots: [[170, -10], [20, 115], [148, 104]],
    buildings: [
      ["Transaction Hall", "Real-time transaction management for enterprise payments."],
      ["Rebalancing Mill", "Portfolio rebalancing for wealth management."],
      ["Data Watchtower", "FactSet data validation, advanced search, and automated delivery pipelines."],
    ],
  },
  {
    id: "koxa",
    name: "Koxa Corp",
    role: "Real-time banking infrastructure",
    banner: "English keep",
    unit: { role: "cavalry", name: "Knight", plural: "Knights", trait: "Heavy armor and gate damage", hp: 75, reach: 11, interval: 1, gateBonus: 5 },
    commander: "Henry V",
    voice: {
      age: ["Bring me a forge. I want knights who can batter down a gate.", "Raise the towers. I need my knights in the field, not on watch.", "Fit the knights with our finest steel. We’ll break their walls."],
      attack: "Knights, hammer the gate. Give their carpenters no rest!",
      breach: "Through the breach! Ride straight for the town center.",
      hold: "Stand fast! Let the tower crews take the first shot.",
      recall: "Knights, turn back! They’ve brought the fight to our door.",
      ally: "Lend me your banners. Shall we march on",
      accept: "Aye. My knights will take the gate.",
      betray: "Our truce ends here. Face my knights!",
      betrayed: "Then come and try my walls!",
    },
    advantage: "+1 damage per tower arrow",
    drawback: "Knights march 10% slower",
    repairHp: 2, towerBonus: 1, marchSpeed: 45 * .9, fireRatePerVillager: 10,
    strategy: "Use armored Knights to exploit damaged gates before repairs finish.",
    openingWorkers: 8,
    raidSize: 5,
    color: "#2f8a4a",
    x: 1005,
    y: 155,
    years: "2025–2026",
    summary: "TypeScript and Node.js platform services for real-time banking.",
    nodes: { food: [1085, 260], wood: [893, 347], gold: [875, 75] },
    spots: [[-170, -10], [-20, 115], [-148, 104]],
    buildings: [
      ["API Forge", "PostgreSQL-backed REST APIs for real-time payments."],
      ["Payments Bridge", "Platform services with predictable integrations and production reliability."],
      ["Log Tower", "Schema validation, standardized errors, structured logging, and automated tests."],
    ],
  },
  {
    id: "bbs",
    name: "Billboard Source",
    role: "AI sales & call routing",
    banner: "American frontier",
    unit: { role: "archer", name: "Minuteman", plural: "Minutemen", trait: "Musket volleys and bayonets", hp: 45, reach: 66, interval: 1, gateBonus: -2 },
    commander: "George Washington",
    voice: {
      age: ["Put muskets in the hands of our Minutemen. We’ll need them soon.", "Extend the watch. I want warning before they reach the farms.", "Strengthen the walls. Every minute they hold buys us another volley."],
      attack: "Keep the column tight. I want a full volley when we reach the gate.",
      breach: "No gate to slow us down. Move before they can rally.",
      hold: "Keep the militia close to town. Make every shot count.",
      recall: "They’ve outnumbered the home guard. Get our people back here.",
      ally: "We stand a better chance together. Will you help me stop",
      accept: "You have my word. We’ll cover your advance.",
      betray: "I’m calling off our agreement. My people come first.",
      betrayed: "So much for our agreement. Rally the militia!",
    },
    advantage: "+15% fire rate per villager inside",
    drawback: "−2 damage against gates",
    repairHp: 2, towerBonus: 0, marchSpeed: 45, fireRatePerVillager: 15,
    strategy: "Protect the town and raid exposed rivals while their guards are away.",
    openingWorkers: 9,
    raidSize: 6,
    color: "#b8312a",
    x: 600,
    y: 555,
    years: "Consulting → full-time",
    summary: "An AI sales intake and call-routing platform: $2M+ in sales supported since launch.",
    nodes: { food: [445, 620], wood: [830, 620], gold: [600, 653] },
    spots: [[-210, -20], [210, -20], [0, -96]],
    buildings: [
      ["Call Router", "Twilio phone workflows that route customer calls."],
      ["Intake Hall", "AI-powered sales intake built on OpenAI."],
      ["CRM Market", "Nutshell CRM integration: $2M+ in sales supported since the January 2026 launch."],
    ],
  },
];

for (const c of COLONIES) {
  c.defenses = defenses.map(d => ({ ...d, towerDamage: d.towerDamage + c.towerBonus }));
}

export const deckHalf = 16;

// Reserve the upgrade plots from the start so construction never traps a worker.
const buildings = COLONIES.flatMap(c => [
  { left: c.x - wallWidth / 2 - 19, right: c.x + wallWidth / 2 + 19,
    top: c.y - 28 * buildingScale - 19, bottom: c.y + gatePath, gate: c.y + gateOffset },
  ...c.spots.map(([dx, dy]) => ({
    left: c.x + dx - 24, right: c.x + dx + 24,
    top: c.y + dy - 21, bottom: c.y + dy + 21,
  })),
]);

function nearRiver(rivers, x, y, margin) {
  return rivers.some(r => x > r.left - margin && x < r.right + margin && y > r.top - margin && y < r.bottom + margin);
}
export function createMap(random, previousLayout) {
  const roll = (low, high) => low + Math.floor(random() * (high - low + 1));
  const deposits = { wood: [], food: [], gold: [] };
  function add(kind, x, y, capacity) {
    const nodes = deposits[kind];
    const node = { id: `${kind}-${nodes.length}`, x, y, capacity, remaining: capacity };
    nodes.push(node);
    return node;
  }
  // Give each town a home farm and mine, with shared supplies on both banks.
  for (const { nodes: { food, gold } } of COLONIES) {
    add("food", food[0] + roll(-13, 13), food[1] + roll(-9, 9), 1500);
    add("gold", gold[0] + roll(-18, 18), gold[1] + roll(-10, 10), 610);
  }
  // The long river can isolate any one of the three towns. Route side channels
  // through the gap between the southern walls and their outlying buildings.
  const layouts = ["west", "east", "south"].filter(name => name !== previousLayout);
  const layout = layouts[roll(0, layouts.length - 1)];
  const fork = layout === "west" ? roll(438, 455) : layout === "east" ? roll(745, 762) : roll(545, 655);
  const channel = roll(354, 412);
  if (layout === "west") deposits.food[2].x += 85;
  const tributary = { left: fork - 18, right: fork + 18, top: 0, bottom: layout === "south" ? channel : H };
  const main = { left: layout === "west" ? fork : 0, right: layout === "east" ? fork : W, top: channel - 18, bottom: channel + 18 };
  const rivers = [tributary, main];
  const north = { x: fork, y: roll(135, 245), horizontal: true };
  const west = layout === "west" ? { x: fork, y: roll(458, 485), horizontal: true }
    : { x: roll(220, 405), y: channel, horizontal: false };
  const east = layout === "east" ? { x: fork, y: roll(458, 485), horizontal: true }
    : { x: roll(795, 980), y: channel, horizontal: false };
  const bridges = [north, west, east];
  // Split each obstacle at its decks. Extend outer edges past the map to prevent bypasses.
  const water = [];
  let top = -1, left = main.left || -1;
  for (const bridge of bridges) {
    if (bridge.horizontal) {
      water.push({ ...tributary, top, bottom: bridge.y - deckHalf });
      top = bridge.y + deckHalf;
    } else {
      water.push({ ...main, left, right: bridge.x - deckHalf });
      left = bridge.x + deckHalf;
    }
  }
  water.push({ ...tributary, top, bottom: tributary.bottom === H ? H + 1 : channel },
    { ...main, left, right: main.right === W ? W + 1 : fork });
  const plots = [...buildings, ...water];
  // One farm and mine per flank, trading places between the highlands and lowlands.
  for (const side of [-1, 1]) {
    const swap = random() < .5;
    const upper = layout === "south" ? W / 2 + side * roll(130, 175) : W / 2 + side * roll(50, 72);
    const lower = W / 2 + side * roll(310, 480);
    add(swap ? "food" : "gold", upper, roll(95, channel - 65), swap ? 2100 : 1110);
    add(swap ? "gold" : "food", lower, roll(488, 630), swap ? 1110 : 2100);
  }
  const ridges = [];
  for (const side of [-1, 1]) {
    ridges.push([W / 2 + side * roll(390, 510), roll(476, 555)],
      [W / 2 + side * roll(310, 365), roll(540, 650)], [W / 2 + side * roll(85, 115), roll(65, 155)]);
  }
  const supplies = [...deposits.food, ...deposits.gold];
  for (const ridge of ridges) {
    if (supplies.some(s => Math.abs(ridge[0] - s.x) < 85 && Math.abs(ridge[1] - s.y) < 65)) {
      ridge[1] = ridge[1] < channel ? 40 : 672;
    }
  }
  // Draw tree sizes without replacement to preserve the total wood budget.
  let tall = 188;
  function plant(x, y) {
    const left = 435 - deposits.wood.length;
    if (!left || x < 5 || x > W - 5 || y < 5 || y > H - 5 || nearRiver(rivers, x, y, 23)) return;
    if (plots.some(p => x > p.left - 21 && x < p.right + 21 && y > p.top - 10 && y < p.bottom + 10)) return;
    // Leave room in front of each site for the canopy in the angled camera view.
    if (supplies.some(p => Math.abs(p.x - x) < 44 && y > p.y - 32 && y < p.y + 66)) return;
    if (bridges.some(b => Math.hypot(b.x - x, b.y - y) < 58)) return;
    if (deposits.wood.some(t => Math.hypot(t.x - x, t.y - y) < 17)) return;
    const large = random() * left < tall;
    if (large) tall--;
    const tree = add("wood", x, y, large ? 20 : 10);
    tree.height = large ? roll(48, 63) : roll(28, 47);
    tree.color = random() < .25 ? [0xe9822a, 0xe4ba3a, 0xbb5228][roll(0, 2)] : null;
  }
  for (const { nodes: { wood } } of COLONIES) {
    const x = wood[0] + roll(-16, 16), y = wood[1] + roll(-8, 8);
    for (const [dx, dy] of grove) plant(x + dx, y + dy);
  }
  for (let x = 24; x <= W - 24; x += 21) {
    plant(x, roll(7, 20));
    plant(x, H - roll(12, 22));
  }
  for (let y = 32; y < H - 20; y += 21) {
    plant(roll(11, 24), y);
    plant(W - roll(12, 24), y);
  }
  const forests = [...ridges];
  for (const side of [-1, 1]) {
    for (const [x, y] of [[140, 80], [515, 335], [415, 540], [260, 595], [170, 330], [485, 610], [420, 65]]) {
      forests.push([W / 2 + side * (x + roll(-55, 55)), y + roll(-30, 30)]);
    }
  }
  for (let i = 0; i < 64 && deposits.wood.length < 435; i++) {
    const radius = 16 * Math.sqrt(i);
    for (const [x, y] of forests) {
      const angle = x + i * 2.4;
      plant(x + Math.round(radius * Math.sin(angle)), y + Math.round(.72 * radius * Math.cos(angle)));
    }
  }
  // Overlapping groves can leave gaps in the wood budget. Fill from open ground.
  for (let y = 32; y < H && deposits.wood.length < 435; y += 20) {
    for (let x = 32; x < W && deposits.wood.length < 435; x += 20) plant(x, y);
  }
  // Soldiers reach the gate itself to attack or heal. Workers queue in front.
  const troopPlots = plots.map(p => p.gate ? { ...p, bottom: p.gate } : p);
  return { layout, deposits, ridges, rivers, bridges, water, plots, troopPlots };
}
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function openPostSite(game, point) {
  const { x, y } = point;
  if (nearRiver(game.rivers, x, y, 22)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 95 || x > W - 40 || y < 55 || y > H - 32) return false;
  if (buildings.some(p => x > p.left - 18 && x < p.right + 18 && y > p.top - 18 && y < p.bottom + 18)) return false;
  if (game.colonies.some(c => c.posts.some(p => p.hp && dist(point, p) < 45))) return false;
  return !Object.values(game.deposits).some(nodes => nodes.some(n => n.remaining && dist(point, n) < 36));
}
export const afford = (c, cost) => Object.entries(cost).every(([key, value]) => c[key] >= value);
export const costText = (cost) => Object.entries(cost).map(([key, value]) => `${value} ${key}`).join(", ");
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function pay(c, cost) {
  for (const [key, value] of Object.entries(cost)) c[key] -= value;
}

export const hostile = (c, other) => other.alive && other !== c && c.ally !== other.id && c.truce !== other.id;
export const guards = team => team.soldiers.filter(s => s.mode === "guard" && s.hp > 0).length;

export const atPost = v => v.order?.action === "garrison";
export const garrison = (c, post) => c.villagers.filter(v => v.state === "sheltered" && v.order?.post === post).length;
export const fireBonus = (c, post) => garrison(c, post) * (post ? ARCHERY.bonus : c.fireRatePerVillager);
export const repairers = c => c.villagers.filter(v => v.state === "repair").length;

export const canRecall = s => s.mode !== "retreat" && s.mode !== "heal" && (s.mode !== "guard" || s.hp < s.maxHp);
export const arrowFlight = .42;
export const arrowFade = .14;
export function depleted(c) {
  if (c.queue.some(item => item.kind === "soldier")) return false;
  return ["food", "gold"].some(kind => c[kind] < SOLDIER[kind]
    && !c.routes[kind].some(site => site.remaining)
    && !c.villagers.some(v => v.task === kind && v.carry));
}

export function outOfRecruits(c) {
  return depleted(c) || (c.ai && c.blockaded && !c.queue.some(item => item.kind === "soldier"));
}
