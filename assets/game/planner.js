import { AGES, AGE_COST, ARCHERY, H, SOLDIER, VILLAGER, W, canGarrison, defenses, dist, guards, hostile, openPostSite, outOfRecruits } from "./rules.js";
import { createForeignPolicy } from "./foreign-policy.js";
import { report, visible } from "./vision.js";
import { buildPoint, dangerousTrip, workforce } from "./workforce.js";
import { defensiveMine, hasMineReserves } from "./mines.js";

export function createPlanner({ game, colony, canNegotiate, decision, execute }) {
  const rivalsOf = c => game.colonies.filter(other => hostile(c, other)).map(other => report(c, other));
  function lowSupplies(c) {
    return c.age >= 2 && c.routes.food[0].remaining <= SOLDIER.food * 2 && c.routes.gold[0].remaining <= SOLDIER.gold * 2;
  }

  const { diplomaticMove, grievance } = createForeignPolicy({ game, colony, canNegotiate, incoming, siege });

  function incoming(c) {
    const warningRange = c.id === "bbs" ? 320 : 240;
    return game.colonies.reduce((total, other) => total + (hostile(c, other)
      ? other.soldiers.filter(s => s.hp > 0 && visible(c, s) && (s.targetId === c.id && dist(s, c) < warningRange
        || s.mode !== "heal" && dist(s, c) <= c.defenses[c.age].towerRange)).length : 0), 0);
  }

  function siege(c, target) {
    const defenders = guards(target);
    const support = game.colonies.filter(team => team === c || team.id === c.ally)
      .reduce((n, team) => n + team.soldiers.filter(s => s.targetId === target.id && s.hp > 0 && (team === c || visible(c, s))).length, 0);
    // Estimate how long a single attacker would spend under tower fire.
    const damage = 6 + 3 * c.age;
    const exposure = (target.gateHp / (damage + c.unit.gateBonus) + target.hp / damage) * c.unit.interval;
    const tower = target.defenses[target.age].towerDamage * (1 + target.villagers.length * target.fireRatePerVillager / 100) / 1.1
      + target.posts.reduce((sum, p) => sum + (p.hp && !p.buildLeft && dist(p, target) <= p.tier.range ? p.tier.damage / ARCHERY.interval : 0), 0);
    // Twice the force halves siege time and doubles the health available to absorb fire.
    const force = Math.sqrt(exposure * tower / (c.unit.hp + 18 * c.age)) + defenders * .65 - support * .75;
    const preference = c.id === "jpm" ? -Math.min(target.soldiers.length, 10) * .05
      : c.id === "koxa" ? target.gateHp / 500 : defenders ? 0 : -.5;
    // A lone attacker can lose the entire march to tower fire before landing a hit.
    const required = Math.max(!support && target.gateHp ? c.raidSize : 1, Math.ceil(force));
    const reason = (target.inSight ? `${target.name}: ${target.hp} town HP, ${target.gateHp} gate HP and ${defenders} guards in sight.` : `${target.name} is beyond our sight. Estimate from the last map.`)
      + (support ? ` Reinforce the siege. Troops already committed: ${support}.` : ` Send at least ${required} to withstand tower fire.`);
    // An unscouted town isn't necessarily undefended. Prefer a known opening.
    const uncertainty = target.intelAt == null && !target.inSight ? 1.5 : 0;
    return { target, required, reason, score: force + preference + uncertainty + dist(c, target) / 1200 - grievance(c, target.id) };
  }

  function raidPlan(c) {
    if (game.over || !game.started || !c.alive) return;
    const enemies = rivalsOf(c);
    if (!enemies.length) return;
    const threats = incoming(c);
    if (game.t < c.standUntil) return { defend: true, reason: "Hold the town until our last stand ends." };
    const finishing = enemies.find(other => other.hp + other.gateHp < 200
      && c.soldiers.some(s => s.hp > 0 && s.targetId === other.id && dist(s, other) < 100));
    if (threats && (!finishing || !c.gateHp || c.hp < 200)) {
      const recall = threats > guards(c) && c.soldiers.some(s => s.mode === "attack");
      return { defend: true, recall, reason: `Incoming troops: ${threats}. Guards at home: ${guards(c)}. Protect ${c.gateHp ? "the gate" : "the exposed town"}.` };
    }
    const options = enemies.map(other => siege(c, other)).sort((a, b) => a.score - b.score);
    // Keep assembling for the same town unless a better opening justifies changing course.
    const prior = options.find(option => option.target.id === c.plan?.target);
    const best = options[0];
    const available = guards(c);
    const opening = best.required <= available && prior?.required > available;
    let choice = best;
    if (prior && prior.score < best.score + .75 && !opening) choice = prior;
    // Scout an unknown border before assuming the nearest town is the weakest.
    if (!c.scouted && options.every(o => o.target.intelAt == null && !o.target.inSight && !grievance(c, o.target.id))) {
      choice = options.find(o => o.target.id === c.openingNeighbor) ?? best;
    }
    if (finishing) choice = options.find(option => option.target === finishing);
    let { target, required, reason } = choice;
    const exposed = target.inSight && !guards(target);
    if (exposed && (target.age < c.age || target.soldiers.some(s => s.mode === "attack"))) required = Math.min(required, 3);
    if (c.ally) {
      const allyUnderAttack = game.t - colony(c.ally).raidedAt[target.id] < 15;
      required = allyUnderAttack ? 2 : Math.max(2, required - 1);
      if (allyUnderAttack) reason = `Strike ${target.name} while its troops are attacking ${colony(c.ally).name}.`;
    }
    required = Math.min(9, required);
    if (lowSupplies(c) && available >= 3 && c.soldiers.some(s => s.mode === "guard" && s.type === "siege")) {
      // Wait for a fourth escort only while the town can still supply one promptly.
      const stalled = game.t - c.lastRecruitAt >= 30 && !c.queue.some(item => item.kind === "soldier");
      required = Math.min(required, stalled ? 3 : 4);
      reason = "Our local supplies are nearly gone. Send the rams with their escort before we lose the chance.";
    }
    if (outOfRecruits(c)) {
      required = 1;
      reason = "We can’t train reinforcements. Commit the remaining guards to one last raid.";
    }
    return { target, required, reason, ready: available >= required };
  }

  function strategy(c, raid) {
    const target = raid?.target;
    if (game.t < c.standUntil && raid?.defend) return ["Last stand", raid.reason];
    if (outOfRecruits(c)) return ["Final offensive", "I can’t replace my troops. Commit everyone left."];
    if (raid?.defend) return ["Turtle", raid.reason];
    if (raid?.ready && lowSupplies(c)) return ["Final offensive", raid.reason];
    if (c.ally) return ["Coalition", "Our ally can split their defense. March with a smaller force."];
    if (target && grievance(c, target.id)) return ["Retaliation", c.betrayedBy.includes(target.id)
      ? `${target.name} broke our pact. Now we answer.` : `${target.name} struck our defenses. I’ll take the fight to them.`];
    if (!c.age || !target) return ["Economic boom", "Put workers and research ahead of a new offensive."];
    if (target.inSight && !guards(target) && target.soldiers.some(s => s.mode === "attack")) return ["Counterattack", "Their guards have marched out. Strike before they return."];
    if (target.inSight && target.age < c.age && !guards(target)) return ["Rush", "Their defenses are a full age behind. Strike with a small force."];
    if (target.villagers.some(v => dist(v, target) > 165 && v.task === "gold")) return ["Resource denial", "Send a raider to interrupt exposed gold miners."];
    if (target.soldiers.length > c.soldiers.length && target.villagers.some(v => dist(v, target) > 165)) return ["Guerrilla warfare", "Avoid the larger army and hit isolated workers."];
    if (c.intel.deposits.gold.every(n => !n.remaining) || target.gateHp === 0) return ["Attrition", "Rotate wounded troops home instead of losing them."];
    if (target.intelAt == null && !target.inSight) return ["Reconnaissance", "Scout the enemy approach before committing the army."];
    return ["Siege", "Bring a ram to open the gate and send an escort with it."];
  }

  function recruit(c, tactic, scarce) {
    const count = type => c.soldiers.filter(s => s.type === type).length;
    // Reserve at least one escort before spending the last supplies on rams.
    const rams = count("siege");
    const defending = tactic === "Turtle" || tactic === "Last stand";
    if (c.id === "jpm") {
      const cavalry = [...c.intel.troops.values()].filter(t => t.role === "cavalry" && hostile(c, colony(t.owner))).length;
      if (count("spear") < Math.min(3, cavalry)) return "spear";
      if (!defending && c.age >= 2 && guards(c) >= 3 && rams < 2) return "siege";
    }
    if (scarce && !defending && rams < 2 && guards(c) > rams) return "siege";
    if (tactic === "Reconnaissance" && !count("scout") && !c.scouted) return "scout";
    if (guards(c) >= 2 && !rams && !defending) return "siege";
    const counter = { cavalry: "spear", spear: "archer", archer: "cavalry", infantry: "cavalry", siege: "infantry", scout: "infantry" };
    const need = {};
    for (const contact of c.intel.troops.values()) {
      if (!hostile(c, colony(contact.owner))) continue;
      const type = counter[contact.role];
      if (!type) continue;
      need[type] = (need[type] ?? 0) + 1;
    }
    const best = Object.keys(need).sort((a, b) => need[b] - count(b) - need[a] + count(a))[0];
    if (best && need[best] > count(best)) return best === c.unit.role ? "unique" : best;
    if (c.unit.role === "infantry" && count("unique") && !count("spear")) return "spear";
    return "unique";
  }

  function campaign(c, raid) {
    if (!game.started || game.over || !c.alive) return null;
    const target = raid?.target?.id ?? null;
    const available = guards(c);
    const cost = AGE_COST[c.age + 1];
    const scarce = lowSupplies(c);
    const canAdvance = cost && !c.research && c.villagers.length >= 5 + c.age
      && Object.entries(cost).every(([key, amount]) => c[key] >= amount || c.routes[key].some(site => site.remaining));
    const recruiting = c.age > 0 && !outOfRecruits(c) && c.soldiers.length < 12;
    // A squad can march while the town finishes saving for its upgrade.
    const nearlyFunded = canAdvance && c.plan?.production === "age" && c.soldiers.length >= 3
      && Object.entries(cost).every(([key, amount]) => c[key] + (SOLDIER[key] ?? 0) >= amount);
    const safeToSave = !scarce && !raid?.ready && available >= 3;
    const upgrade = canAdvance && (!c.age || (!raid?.defend && (nearlyFunded || safeToSave)));
    const expand = !raid?.defend && !c.research && c.villagers.length < (scarce ? 5 : c.openingWorkers);
    let production = null;
    if (upgrade) production = "age";
    else if (expand) production = "villager";
    else if (recruiting && (raid?.defend || c.villagers.length >= 5 || !game.deposits.food.some(site => site.remaining))) production = "soldier";
    else if (!scarce && !c.research && c.villagers.length < 6 + c.age * 2) production = "villager";

    const budget = production === "age" ? cost : production === "soldier" ? SOLDIER : production === "villager" ? VILLAGER : {};
    const resource = Object.keys(budget).filter(key => c[key] < budget[key] && c.routes[key].some(site => site.remaining))
      .sort((a, b) => c[a] / budget[a] - c[b] / budget[b])[0] ?? null;
    const objective = raid?.recall ? "recall" : raid?.defend ? "defend" : raid?.ready ? "attack"
      : upgrade || c.research ? "advance" : production === "villager" ? "expand" : target || recruiting ? "muster" : "hold";
    const reason = raid?.defend || raid?.ready ? raid.reason
      : objective === "advance" ? `Strengthen the town in the ${AGES[c.age + 1]}.`
      : objective === "muster" ? `Gather ${raid?.required ?? c.raidSize} guards${target ? ` for ${raid.target.name}` : " during the truce"}. ${available} ready.`
      : objective === "expand" ? "Grow the workforce to supply the army." : "Keep the garrison ready.";
    const [tactic, rationale] = strategy(c, raid);
    return { objective, target, production, resource, allocation: workforce(c, resource), reason, tactic, rationale, type: recruit(c, tactic, scarce) };
  }

  function assess(c, betrayal) {
    const raid = betrayal
      ? { ready: true, target: report(c, colony(betrayal)), required: guards(c), reason: "Strike before our former ally’s guards return." }
      : raidPlan(c);
    return { raid, plan: campaign(c, raid) };
  }

  function postSite(c) {
    const threat = rivalsOf(c).find(other => other.soldiers.some(s => s.targetId === c.id));
    // Keep a second line of shelter away from the main approach.
    const fallback = c.posts.length && !c.posts.some(p => p.hp && dist(p, { x: W / 2, y: H / 2 }) > dist(c, { x: W / 2, y: H / 2 }));
    const angle = Math.atan2((threat?.y ?? H / 2) - c.y, (threat?.x ?? W / 2) - c.x) + (fallback ? Math.PI : 0);
    for (const radius of [125, 160, 100, 180]) {
      for (const turn of [0, .4, -.4, .8, -.8, 1.2, -1.2, 1.6, -1.6]) {
        const point = { x: Math.round(c.x + radius * Math.cos(angle + turn)), y: Math.round(c.y + radius * Math.sin(angle + turn)) };
        if (openPostSite(game, point)) return point;
      }
    }
    // A new forest can block the preferred approaches. Check the rest of the perimeter.
    for (let i = 0; i < 32; i++) {
      const turn = angle + i * Math.PI / 16;
      const point = { x: Math.round(c.x + 175 * Math.cos(turn)), y: Math.round(c.y + 175 * Math.sin(turn)) };
      if (openPostSite(game, point)) return point;
    }
    return null;
  }

  function think(c) {
    const move = diplomaticMove(c);
    if (move) execute(c, move.action, move);
    const rivals = rivalsOf(c);
    const attackers = rivals.flatMap(other => other.soldiers).filter(s => s.mode !== "heal" && s.hp > 0 && dist(s, c) <= c.defenses[c.age].towerRange);
    execute(c, "tower", { focus: attackers.sort((a, b) => a.hp - b.hp)[0]?.id });
    const { raid, plan } = assess(c, move?.action === "betray" ? move.target : null);
    if (plan.production !== "age" && hasMineReserves(c) && (raid?.defend || !c.mines.length)) {
      const site = defensiveMine(game, c);
      if (site) execute(c, "mine", site);
    }
    if (plan.tactic !== "Last stand" && plan.tactic !== c.plan?.tactic && game.t >= (c.nextBrief ?? 0)) {
      decision(c, plan.tactic, raid?.target?.name ?? "Home front", plan.rationale);
      c.nextBrief = game.t + 12;
    }
    c.plan = plan;
    const scout = c.soldiers.find(s => s.type === "scout" && s.mode === "guard");
    if (scout && raid?.target && !raid.ready && !c.scouted && !outOfRecruits(c)) {
      const { x, y } = raid.target;
      const scale = 190 / dist(c, raid.target);
      const point = { x: x + (c.x - x) * scale, y: y + (c.y - y) * scale + (y === c.y ? 50 : 0) };
      if (!execute(c, "move", { units: [scout.id], ...point })) c.scouted = game.t;
    }
    const lookout = c.soldiers.find(s => s.type === "scout" && s.mode === "move");
    if (lookout && (game.t - c.scouted > 14 || raid?.defend || outOfRecruits(c))) execute(c, "recall", { units: [lookout.id] });
    if (plan.tactic === "Attrition") {
      const wounded = c.soldiers.filter(s => s.mode === "attack" && s.hp < s.maxHp * .3);
      if (wounded.length) execute(c, "recall", { units: wounded.map(s => s.id) });
    }
    if (!raid?.ready && ["Resource denial", "Guerrilla warfare"].includes(plan.tactic)) {
      const worker = raid.target.villagers.find(v => dist(v, raid.target) > 165 && (plan.tactic !== "Resource denial" || v.task === "gold"));
      const raider = c.soldiers.find(s => s.mode === "guard" && s.type !== "siege");
      if (raider && guards(c) >= 2 && !c.soldiers.some(s => s.mode === "focus")) execute(c, "focus", { units: [raider.id], focus: worker.id });
    }
    const fortified = c.posts.some(p => p.hp);
    const reserveWood = fortified && c.age < 3 ? AGE_COST[3].wood
      : plan.production === "age" ? AGE_COST[c.age + 1].wood ?? 0 : 0;
    const earlyWatch = c.id === "bbs" && !fortified && c.soldiers.length >= 1;
    if (c.age && !c.posts.some(p => p.hp && p.buildLeft) && c.wood >= reserveWood + ARCHERY.cost.wood && (earlyWatch || raid?.defend || c.soldiers.length >= 3)) {
      const site = postSite(c);
      if (site) execute(c, "archery", site);
    }
    for (const post of c.posts) {
      if (!canGarrison(post)) continue;
      const crew = c.villagers.filter(v => v.order?.post === post);
      const threatened = rivals.some(r => r.soldiers.some(s => s.hp > 0 && s.mode !== "heal" && dist(s, post) <= post.tier.range));
      if (threatened) {
        const nearby = c.villagers.filter(v => !v.order && !v.work && v.hp > 0 && v.state !== "sheltered"
          && dist(v, post) < dist(v, c) && !dangerousTrip(game, c, v, buildPoint(c, post), true))
          .sort((a, b) => dist(a, post) - dist(b, post)).slice(0, ARCHERY.capacity - crew.length);
        if (nearby.length) execute(c, "garrison", { postId: post.id, units: nearby.map(v => v.id) });
      } else if (crew.some(v => !v.order.emergency)) execute(c, "auto", { units: crew.filter(v => !v.order.emergency).map(v => v.id) });
    }
    if (raid?.recall) {
      execute(c, "recall", { units: c.soldiers.filter(s => s.mode === "attack").map(s => s.id), incoming: incoming(c) });
    } else if (raid?.defend && !c.defending) {
      decision(c, "Hold the gate", `${incoming(c)} approaching`, c.voice.hold);
    }
    c.defending = !!raid?.defend;
    if (raid?.ready) {
      const { target } = raid;
      const idle = c.soldiers.filter(s => s.mode === "guard" && s.hp > 0).sort((a, b) => b.hp - a.hp);
      const damaged = target.gateHp < defenses[target.age].maxGateHp;
      const exposed = target.inSight && !guards(target);
      const reserve = c.id === "koxa" && damaged ? 0 : c.id === "bbs" && exposed ? 2 : 1;
      if (rivals.length > 1 && !lowSupplies(c) && !outOfRecruits(c)) idle.splice(Math.max(raid.required, idle.length - reserve));
      const line = plan.tactic === "Final offensive" ? raid.reason
        : c.ally && game.t - colony(c.ally).raidedAt[target.id] < 15 ? raid.reason
        : plan.tactic === "Retaliation" ? plan.rationale
        : !target.gateHp ? c.voice.breach
        : c.id === "koxa" && damaged ? "Their gate is splintering. Every knight forward before they mend it!"
        : c.id === "bbs" && exposed ? "Their guards are away. We can be at the gate before they get back."
        : c.id === "jpm" && idle.length < guards(c) ? "I’ll keep a guard at home. The rest can march together."
        : c.voice.attack;
      execute(c, "attack", { target: target.id, units: idle.map(s => s.id), line });
    }

    const { production } = c.plan;
    if (production && (production === "age" || !c.queue.length)) execute(c, production, { type: plan.type });
  }

  return { think, assess, diplomaticMove, postSite };
}
