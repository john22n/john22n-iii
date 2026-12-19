import { AGES, AGE_COST, SOLDIER, VILLAGER, W, WEIGHT, afford, buildingScale, costText, defenses, dist, gatePath, hostile, pay } from "./rules.js";
import { walk } from "./movement.js";

export function createEconomy({ game, rand, decision, log, addSoldier }) {
  function nextTask(c) {
    const counts = { food: 0, wood: 0, gold: 0 };
    for (const v of c.villagers) if (v.task) counts[v.task]++;
    const weights = c.ai && c.age && game.war
      ? { food: c.food < SOLDIER.food ? 4 : 2, gold: c.gold < SOLDIER.gold ? 3 : 1, wood: c.age < 3 && c.wood < 200 ? 1 : .1 }
      : { ...WEIGHT };
    if (c.ai && c.plan?.resource) weights[c.plan.resource] *= 3;
    return Object.keys(counts).filter(key => c.routes[key].some(node => node.remaining))
      .sort((a, b) => counts[a] / weights[a] - counts[b] / weights[b])[0];
  }

  function addVillager(c) {
    const x = c.x + rand(-15, 15), y = c.y + gatePath;
    c.villagers.push({
      id: `${c.id}-${++c.serial}`,
      x, y, guide: { x, y },
      hp: 25,
      task: nextTask(c),
      state: "out",
      carry: 0,
      timer: 0,
      ox: rand(-14, 14),
      oy: rand(-10, 10),
    });
  }

  function train(c, kind) {
    const cost = kind === "villager" ? VILLAGER : SOLDIER;
    if (c.queue.length >= 5 || !afford(c, cost) || (kind === "soldier" && c.age < 1)) return false;
    pay(c, cost);
    c.queue.push({ kind, left: kind === "villager" ? 3 : 4 });
    return true;
  }

  function advance(c, source, slot = c.age) {
    const cost = AGE_COST[c.age + 1];
    if (!cost || c.research || !afford(c, cost)) return false;
    [c.spots[c.age], c.spots[slot]] = [c.spots[slot], c.spots[c.age]];
    pay(c, cost);
    c.research = { left: 8 };
    const reason = c.ai ? c.voice.age[c.age] : c.age === 0 ? `Unlock ${c.unit.plural} for ${c.unit.trait.toLowerCase()}.`
      : `Raise gate capacity to ${defenses[c.age + 1].maxGateHp} HP and extend tower range.`;
    decision(c, `Advance to the ${AGES[c.age + 1]}`, costText(cost), reason, source);
    return true;
  }

  function assignWorker(v, order) {
    v.order = order;
    v.site = null;
    if (v.carry) v.state = "home";
    else {
      v.task = null;
      v.state = "out";
    }
  }

  function updateVillager(c, v, dt, postIndex) {
    if (v.hp <= 0) return;
    if (v.order?.action === "shelter" || (!v.order && game.t < c.shelterUntil)) {
      if (v.state === "sheltered") return;
      v.state = walk(v, c.x, c.y + gatePath, dt, 70) ? "sheltered" : "retreat";
      if (v.state === "sheltered") {
        v.x = v.guide.x;
        v.y = v.guide.y;
      }
      return;
    }
    // One worker per gatepost leaves the rest of the colony free to gather.
    const { maxGateHp } = defenses[c.age];
    if (c.gateHp < maxGateHp && postIndex >= 0) {
      const post = c.x + (postIndex ? 18 : -18) * buildingScale;
      if (v.state !== "repair") {
        v.state = "approach";
        if (!walk(v, post, c.y + gatePath, dt)) return;
        v.left = postIndex === 1;
        v.state = "repair";
        v.timer = .65;
      }
      v.timer -= dt;
      if (v.timer <= 0) {
        v.timer += .65;
        if (c.lastRepair !== game.t) c.beforeRepair = c.gateHp;
        c.lastRepair = game.t;
        c.gateHp = Math.min(maxGateHp, c.gateHp + c.repairHp);
        c.breach = null;
      }
      return;
    }
    if (["retreat", "sheltered", "approach", "repair"].includes(v.state)) v.state = v.carry ? "home" : "out";
    if (v.state === "idle") return;
    if (v.order?.action === "move" && !v.carry) {
      v.task = null;
      v.state = walk(v, v.order.x, v.order.y, dt) ? "idle" : "out";
      return;
    }
    if (v.state !== "home" && !v.site?.remaining) {
      if (v.order?.resource) {
        v.task = v.order.resource;
        if (v.order.site?.remaining) v.site = v.order.site;
        else if (!c.routes[v.task].some(node => node.remaining)) v.order = null;
      }
      if (!v.site?.remaining) v.site = c.routes[v.task]?.find(node => node.remaining);
      if (!v.site) {
        v.task = nextTask(c);
        v.site = c.routes[v.task]?.find(node => node.remaining);
      }
      v.state = v.task ? "out" : "home";
    }
    if (v.state === "out") {
      const { x: nx, y: ny } = v.site;
      const field = v.task === "food";
      const x = field ? nx + v.ox : nx + (nx < 32 ? 20 : nx > W - 32 ? -20 : v.ox < 0 ? -20 : 20);
      const y = field ? ny + v.oy : ny + 5 + v.oy * .4;
      if (walk(v, x, y, dt)) {
        v.left = v.x > nx;
        v.state = "gather";
        v.timer = 1.6;
      }
    } else if (v.state === "gather") {
      v.timer -= dt;
      if (v.timer <= 0) {
        v.carry = Math.min(10, v.site.remaining);
        v.site.remaining -= v.carry;
        if (!v.site.remaining) {
          if (v.task === "wood") {
            v.site.cut = { at: game.t, direction: v.left ? -1 : 1 };
            game.cuts.push(v.site);
          }
          if (!c.routes[v.task].some(site => site.remaining)) log(`The valley is out of ${v.task}.`);
          else if (v.task !== "wood") log(`${c.name} took the last ${v.task} here. Villagers are moving on.`);
        }
        v.state = "home";
      }
    } else if (walk(v, c.x + v.ox, c.y + gatePath, dt)) {
      if (v.carry) c[v.task] += v.carry;
      v.carry = 0;
      if (v.order?.resource || c.ai) {
        v.site = null;
        v.task = null;
        v.task = v.order?.resource ?? nextTask(c);
      }
      v.state = v.task ? "out" : "idle";
    }
  }

  function updateEconomy(c, dt) {
    const item = c.queue[0];
    if (item) {
      item.left -= dt;
      if (item.left <= 0) {
        c.queue.shift();
        if (item.kind === "villager") addVillager(c);
        else addSoldier(c);
      }
    }

    if (c.research) {
      c.research.left -= dt;
      if (c.research.left <= 0) {
        c.research = null;
        c.age++;
        c.milestones.push({ at: game.t, text: c.age === 1 ? `I advanced to the Feudal Age so I could train ${c.unit.plural}.`
          : `I advanced to the ${AGES[c.age]} to strengthen my ${c.unit.plural}. Each gained 18 HP and 3 damage.` });
        // Reinforce standing walls without sealing a breach during a siege.
        if (c.gateHp) c.gateHp += defenses[c.age].maxGateHp - defenses[c.age - 1].maxGateHp;
        c.soldiers.forEach((s) => Object.assign(s, { maxHp: s.maxHp + 18, hp: s.hp + 18, dmg: s.dmg + 3 }));
        log(`${c.name} reached the ${AGES[c.age]} and built the ${c.buildings[c.age - 1][0]}.`);
      }
    }

    if (game.war) {
      const raid = game.colonies.some(other => hostile(c, other) &&
        other.soldiers.some(s => s.mode !== "heal" && s.hp > 0 && dist(s, c) < 160));
      if (raid) c.shelterUntil = game.t + 3;
      for (const v of c.villagers) {
        if (v.hitAt) c.shelterUntil = Math.max(c.shelterUntil, v.hitAt + 3);
      }
    }
    const crew = c.villagers.filter(v => v.order?.action === "repair");
    if (crew.length < 2 && c.gateHp < defenses[c.age].maxGateHp) {
      crew.push(...c.villagers.filter(v => !v.order).slice(0, 2 - crew.length));
    }
    c.villagers.forEach(v => {
      const { x, y } = v.guide;
      updateVillager(c, v, dt, crew.indexOf(v));
      v.dx = v.guide.x - x;
      v.dy = v.guide.y - y;
    });
  }
  return { addVillager, train, advance, assignWorker, updateEconomy };
}
