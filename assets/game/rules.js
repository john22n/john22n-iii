export const W = 960;
export const H = 560;
export const AGES = ["Dark Age", "Feudal Age", "Castle Age", "Imperial Age"];
export const AGE_COST = [null, { food: 200, wood: 100 }, { food: 300, gold: 150 }, { food: 400, wood: 200, gold: 250 }];
export const VILLAGER = { food: 50 };
export const SOLDIER = { food: 60, gold: 25 };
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
export const PEACE = 100;
export const WEIGHT = { food: 2, wood: 1, gold: 1.2 };
const grove = [[0,12,40],[-34,1,42],[34,1,46],[-13,-16,48],[16,-21,52],
  [-46,-27,52],[46,-29,54],[0,-44,56],[-30,-53,60],[30,-56,60]];
export const RESOURCE_COLOR = { food: "#e0483c", wood: "#9a6a35", gold: "#f4cc4a" };

export const COLONIES = [
  {
    id: "jpm",
    name: "JPMorgan Chase",
    role: "Payments & wealth management",
    banner: "Japanese stronghold",
    unit: { name: "Samurai", plural: "Samurai", trait: "Rapid katana strikes", hp: 48, reach: 11, interval: 0.85, gateBonus: 0 },
    commander: "Tokugawa Ieyasu",
    voice: {
      age: ["The granaries are full enough. Now I can arm the Samurai.", "Give our archers a longer reach. Time favors us behind these walls.", "I’ve saved for this. Raise the strongest gate we can build."],
      horn: "We have the numbers. Another day of peace only helps our rivals.",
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
    openingWorkers: 10,
    raidSize: 5,
    color: "#2f5fb3",
    x: 170,
    y: 150,
    years: "Nov 2019–Nov 2025",
    summary: "Six years building enterprise payment and wealth-management applications.",
    nodes: { food: [90, 255], wood: [282, 342], gold: [300, 70] },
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
    unit: { name: "Knight", plural: "Knights", trait: "Heavy armor and gate damage", hp: 75, reach: 11, interval: 1, gateBonus: 5 },
    commander: "Henry V",
    voice: {
      age: ["Bring me a forge. I want knights who can batter down a gate.", "Raise the towers. I need my knights in the field, not on watch.", "Fit the knights with our finest steel. We’ll break their walls."],
      horn: "Sound the horn! I’ll have my knights at their gates before they muster.",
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
    openingWorkers: 7,
    raidSize: 5,
    color: "#2f8a4a",
    x: 790,
    y: 150,
    years: "2025–2026",
    summary: "TypeScript and Node.js platform services for real-time banking.",
    nodes: { food: [870, 255], wood: [678, 342], gold: [660, 70] },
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
    unit: { name: "Minuteman", plural: "Minutemen", trait: "Musket volleys and bayonets", hp: 45, reach: 66, interval: 1, gateBonus: -2 },
    commander: "George Washington",
    voice: {
      age: ["Put muskets in the hands of our Minutemen. We’ll need them soon.", "Extend the watch. I want warning before they reach the farms.", "Strengthen the walls. Every minute they hold buys us another volley."],
      horn: "We can outnumber either army today. Let’s move while that’s true.",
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
    openingWorkers: 6,
    raidSize: 4,
    color: "#b8312a",
    x: 480,
    y: 420,
    years: "Consulting → full-time",
    summary: "An AI sales intake and call-routing platform: $2M+ in sales supported since launch.",
    nodes: { food: [325, 485], wood: [710, 485], gold: [480, 518] },
    spots: [[-168, -20], [168, -20], [0, -96]],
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

// Reserve the upgrade plots from the start so construction never traps a worker.
export const plots = COLONIES.flatMap(c => [
  { left: c.x - wallWidth / 2 - 19, right: c.x + wallWidth / 2 + 19,
    top: c.y - 28 * buildingScale - 19, bottom: c.y + gatePath },
  ...c.spots.map(([dx, dy]) => ({
    left: c.x + dx - 24, right: c.x + dx + 24,
    top: c.y + dy - 21, bottom: c.y + dy + 21,
  })),
]);
// The renderer and all three economies share one map, including the shoreline.
export const sites = { wood: [], food: [], gold: [] };
function plant(x, y, height) {
  if (plots.some(p => x > p.left - 21 && x < p.right + 21 && y > p.top - 10 && y < p.bottom + 10)) return;
  if (sites.wood.some(t => Math.hypot(t.x - x, t.y - y) < 17)) return;
  const color = (x + y) % 4 ? null : [0xe9822a, 0xe4ba3a, 0xbb5228][(x + y) % 3];
  sites.wood.push({ x, y, height, color, capacity: height >= 48 ? 20 : 10 });
}
for (const { nodes: { food, gold, wood } } of COLONIES) {
  sites.food.push({ x: food[0], y: food[1], capacity: 1100 });
  sites.gold.push({ x: gold[0], y: gold[1], capacity: 450 });
  for (const [dx, dy, h] of grove) plant(wood[0] + dx, wood[1] + dy, h);
}
sites.food.push({ x: 480, y: 220, capacity: 5400 });
sites.gold.push({ x: 480, y: 280, capacity: 2700 });
for (const [x, y] of [[85,380], [218,440], [765,405], [890,345], [425,165], [558,178], [390,104], [480,108], [570,105]]) {
  for (let i = 0; i < 8; i++) {
    plant(x + Math.round(32 * Math.sin(i * 2.4)), y + Math.round(23 * Math.cos(i * 2.4)), 30 + (x + i * 13) % 30);
  }
}
for (let x = 24; x <= 936; x += 21) {
  plant(x, 7 + x % 13, 28 + x % 32);
  plant(x, 548 - x % 11, Math.abs(x - 480) < 54 ? 15 : 24 + x % 31);
}
for (let y = 32; y < 540; y += 21) {
  plant(11 + y % 14, y, 25 + y % 32);
  plant(948 - y % 13, y, 24 + y % 29);
}
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const afford = (c, cost) => Object.entries(cost).every(([key, value]) => c[key] >= value);
export const costText = (cost) => Object.entries(cost).map(([key, value]) => `${value} ${key}`).join(", ");
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function pay(c, cost) {
  for (const [key, value] of Object.entries(cost)) c[key] -= value;
}

export const hostile = (c, other) => other.alive && other !== c && c.ally !== other.id;
export const guards = team => team.soldiers.filter(s => s.mode === "guard" && s.hp > 0).length;

export const garrison = c => c.villagers.reduce((n, v) => v.state === "sheltered" ? n + 1 : n, 0);
export const fireBonus = c => garrison(c) * c.fireRatePerVillager;
export const repairers = c => c.villagers.filter(v => v.state === "repair").length;

export const canRecall = s => s.mode !== "retreat" && s.mode !== "heal" && (s.mode !== "guard" || s.hp < s.maxHp);
export const arrowFlight = .42;
export const arrowFade = .14;
export function outOfRecruits(c) {
  if (c.queue.some(item => item.kind === "soldier")) return false;
  return ["food", "gold"].some(kind => c[kind] < SOLDIER[kind]
    && !c.routes[kind].some(site => site.remaining)
    && !c.villagers.some(v => v.task === kind && v.carry));
}
