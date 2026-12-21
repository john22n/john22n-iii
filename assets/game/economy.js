import { AGES, AGE_COST, ARCHERY, SOLDIER, TC_HP, VILLAGER, afford, buildingScale, costText, defenses, dist, gatePath, pay } from "./rules.js";
import { clearPath, walk } from "./movement.js";
import { buildPoint, chooseSite, dangerousTrip, harvestPoint, refuge, survey, unsafe, workforce } from "./workforce.js";

export function assignWorker(v, order) {
  v.order = order;
  v.work = null;
  v.site = null;
  if (v.carry) v.state = "home";
  else {
    v.task = null;
    v.state = "out";
  }
}

export function createEconomy({ game, rand, decision, log, addSoldier }) {
  function nextTask(c, skip = []) {
    const counts = { food: 0, wood: 0, gold: 0 };
    for (const v of c.villagers) if (v.task && !v.work && !v.order) counts[v.task]++;
    const weights = c.plan?.allocation ?? workforce(c);
    const available = Object.keys(counts).filter(key => !skip.includes(key) && c.routes[key].some(node => node.remaining));
    const total = Object.values(counts).reduce((a, b) => a + b, 1);
    const deficit = key => total * weights[key] - 100 * counts[key];
    return available.sort((a, b) => deficit(b) - deficit(a))[0];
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

  function train(c, kind, type = "unique") {
    const cost = kind === "villager" ? VILLAGER : SOLDIER;
    if (c.queue.length >= 5 || !afford(c, cost) || (kind === "soldier" && c.age < 1)) return false;
    pay(c, cost);
    c.queue.push(kind === "villager" ? { kind, left: 3 } : { kind, type, left: 4 });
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

  function updateVillager(c, v, dt, postIndex) {
    if (v.hp <= 0) return;
    const post = v.order?.post;
    if (post || v.order?.action === "shelter") {
      if (v.state === "sheltered") return;
      const door = post ? buildPoint(c, post) : { x: c.x, y: c.y + gatePath };
      v.state = walk(game, v, door.x, door.y, dt, 70) ? "sheltered" : "retreat";
      if (v.state === "sheltered") {
        v.x = v.guide.x;
        v.y = v.guide.y;
      }
      return;
    }
    if (v.work) {
      const tower = v.work;
      if (v.state !== "build" && v.state !== "mend") {
        v.state = "approach";
        const point = buildPoint(c, tower);
        if (!walk(game, v, point.x, point.y, dt)) return;
        v.left = tower.x < c.x;
        v.timer = .65;
        v.state = tower.buildLeft ? "build" : "mend";
      }
      v.timer -= dt;
      if (tower.buildLeft) {
        tower.buildLeft = Math.max(0, tower.buildLeft - dt);
        if (!tower.buildLeft) assignWorker(v, null);
        else if (v.timer <= 0) v.timer += .65;
        return;
      }
      if (v.timer <= 0) {
        v.timer += .65;
        tower.hp = Math.min(tower.tier.maxHp, tower.hp + c.repairHp);
        if (tower.hp === tower.tier.maxHp) assignWorker(v, null);
      }
      return;
    }
    // One worker per gatepost leaves the rest of the colony free to gather.
    const { maxGateHp } = defenses[c.age];
    if (c.gateHp < maxGateHp && postIndex >= 0) {
      const post = c.x + (postIndex ? 18 : -18) * buildingScale;
      if (v.state !== "repair") {
        v.state = "approach";
        if (!walk(game, v, post, c.y + gatePath, dt)) return;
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
    if (v.state === "idle" && (v.order?.action === "move" || game.t < v.retryAt)) return;
    if (v.order?.action === "move" && !v.carry) {
      v.task = null;
      v.state = walk(game, v, v.order.x, v.order.y, dt) ? "idle" : "out";
      return;
    }
    // Follow a specific scouting order until the colony can see the deposit.
    if (v.order?.site && !c.intel.deposits[v.order.resource][v.order.siteIndex].remaining) v.order.site = null;
    if (v.state !== "home" && !v.site?.remaining) {
      if (v.order?.resource && !v.order.site && !c.intel.deposits[v.order.resource].some(node => node.remaining)) v.order = null;
      v.task = v.order?.resource ?? v.task ?? nextTask(c);
      const skipped = [];
      v.site = v.order?.site ?? null;
      while (v.task && !v.site) {
        v.site = chooseSite(game, c, v, v.task);
        if (v.site || v.order?.resource) break;
        skipped.push(v.task);
        v.task = null;
        v.task = nextTask(c, skipped);
      }
      if (!v.site) {
        v.state = "idle";
        v.retryAt = game.t + 1;
        return;
      }
      v.state = "out";
    }
    if (v.state === "out") {
      const point = harvestPoint(v, v.site, v.task);
      // A tower can cover the working spot without covering the deposit.
      const { x, y } = v.order?.resource && !clearPath(game.plots, point, point) ? v.site : point;
      if (walk(game, v, x, y, dt)) {
        v.left = v.x > v.site.x;
        v.state = "gather";
        v.timer = 1.6;
      } else if (!v.path.length && v.order?.resource) {
        v.order.site = v.site = null;
      }
    } else if (v.state === "gather") {
      if (!v.site.remaining) return;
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
    } else if (walk(game, v, c.x + v.ox, c.y + gatePath, dt)) {
      if (v.carry) c[v.task] += v.carry;
      v.carry = 0;
      v.site = null;
      v.task = null;
      v.task = v.order?.resource ?? nextTask(c);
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
        else addSoldier(c, item.type);
      }
    }

    if (c.research) {
      c.research.left -= dt;
      if (c.research.left <= 0) {
        c.research = null;
        c.age++;
        c.milestones.push({ at: game.t, text: c.age === 1 ? `I advanced to the Feudal Age so I could train ${c.unit.plural}.`
          : `I advanced to the ${AGES[c.age]} to strengthen my troops. Each gained 18 HP and 3 damage.` });
        // Reinforce standing walls without sealing a breach during a siege.
        if (c.gateHp) c.gateHp += defenses[c.age].maxGateHp - defenses[c.age - 1].maxGateHp;
        for (const post of c.posts) {
          if (!post.hp) continue;
          const tier = ARCHERY.tiers[c.age];
          post.hp += tier.maxHp - post.tier.maxHp;
          post.tier = tier;
        }
        c.soldiers.forEach((s) => Object.assign(s, { maxHp: s.maxHp + 18, hp: s.hp + 18, dmg: s.dmg + 3 }));
        log(`${c.name} reached the ${AGES[c.age]} and built the ${c.buildings[c.age - 1][0]}.`);
      }
    }

    if (game.t >= c.nextSurvey) {
      survey(game, c);
      c.nextSurvey = game.t + .25;
    }
    const raid = c.threats.some(t => t.mobile && dist(t, c) < 160);
    if (raid) c.shelterUntil = game.t + 3;
    const evacuating = c.hp <= TC_HP * .4 && game.t < c.lastStrike + 3;
    let leaving = 0;
    for (const v of c.villagers) {
      if (v.hp <= 0) continue;
      if (v.order?.temporary && c.gateHp === defenses[c.age].maxGateHp) assignWorker(v, null);
      if (!v.order || v.order.emergency) {
        if (v.order?.post && v.state !== "sheltered" && dangerousTrip(game, c, v, buildPoint(c, v.order.post), true)) {
          assignWorker(v, { action: "shelter", emergency: true });
          v.safeAt = game.t + 3;
        }
        if (evacuating && !v.order?.post && !(game.t < v.escapeUntil)) {
          const post = refuge(game, c, v, true);
          if (post) {
            assignWorker(v, { action: "garrison", post, emergency: true });
            leaving++;
          }
        }
        if (evacuating && v.order?.post) v.safeAt = game.t + 3;
        else if (unsafe(c, v) || game.t < v.hitAt + 3 || raid && dist(c, v) < 185) {
          v.safeAt = unsafe(c, v) || raid ? game.t + 3 : v.hitAt + 3;
          if (!v.order) {
            const post = refuge(game, c, v);
            assignWorker(v, { action: post ? "garrison" : "shelter", post, emergency: true });
          }
        } else if (v.order && v.state === "sheltered" && game.t >= v.safeAt) assignWorker(v, null);
        if (!v.order && v.site && !v.carry && (unsafe(c, v.site, 20) || dangerousTrip(game, c, v, harvestPoint(v, v.site, v.task)))) assignWorker(v, null);
      }
      if (v.work && (!v.work.hp || unsafe(c, v.work, 20) || dangerousTrip(game, c, v, buildPoint(c, v.work)) ||
          !v.work.buildLeft && (v.work.hp === v.work.tier.maxHp || game.t < v.work.hitAt + 3))) assignWorker(v, null);
    }
    if (leaving && !c.evacuated) {
      c.evacuated = true;
      log(`${c.name} is evacuating civilians to its towers.`);
      decision(c, "Evacuate the town", "Tower refuge", "The keep is burning. Take the clear routes to our towers!");
    }
    if (!evacuating) c.evacuated = false;
    const crew = c.villagers.filter(v => v.order?.action === "repair" && !v.work);
    if (crew.length < 2 && c.gateHp < defenses[c.age].maxGateHp) {
      crew.push(...c.villagers.filter(v => !v.order && !v.work).slice(0, 2 - crew.length));
    }
    for (const p of c.posts) {
      if (!p.hp || (!p.buildLeft && (p.hp >= p.tier.maxHp || game.t < p.hitAt + 3)) || unsafe(c, p, 20)) continue;
      if (c.villagers.some(v => v.work === p && v.hp > 0)) continue;
      const worker = c.villagers.filter(v => v.hp > 0 && !v.order && !v.work && !crew.includes(v) && !dangerousTrip(game, c, v, buildPoint(c, p)))
        .sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (worker) {
        assignWorker(worker, null);
        worker.work = p;
      }
    }
    c.villagers.forEach(v => {
      const { x, y } = v.guide;
      updateVillager(c, v, dt, crew.indexOf(v));
      v.dx = v.guide.x - x;
      v.dy = v.guide.y - y;
    });
  }
  return { addVillager, train, advance, updateEconomy };
}
