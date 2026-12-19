import { AGES, AGE_COST, PEACE, SOLDIER, VILLAGER, defenses, dist, guards, hostile, outOfRecruits } from "./rules.js";

export function createPlanner({ game, colony, canAlly, decision, execute }) {
  function diplomaticMove(c) {
    if (!c.alive || game.over || !game.colonies.every(team => team.alive)) return;
    if (c.ally) {
      const partner = colony(c.ally);
      if (game.war && game.t - c.alliedAt >= 30 && game.t >= c.shelterUntil && guards(c) >= 3
          && !incoming(c) && siege(c, partner).required <= guards(c)
          && !guards(partner) && partner.soldiers.some(s => s.mode === "attack")) {
        return { action: "betray", target: partner.id };
      }
      return;
    }
    const offer = game.colonies.find(team => team.offer === c.id);
    if (offer) return { action: "ally", target: offer.id };
    if (!game.war || game.t - game.warStart < 12 || c.offer) return;
    const [weak, middle, leader] = [...game.colonies].sort((a, b) => a.soldiers.length - b.soldiers.length);
    if (c !== leader && leader.soldiers.length >= middle.soldiers.length + 2 && canAlly(weak, middle)) {
      return { action: "ally", target: c === weak ? middle.id : weak.id };
    }
  }

  function incoming(c) {
    return game.colonies.reduce((total, other) => total + (hostile(c, other)
      ? other.soldiers.filter(s => s.hp > 0 && (s.targetId === c.id && dist(s, c) < 240
        || s.mode !== "heal" && dist(s, c) <= c.defenses[c.age].towerRange)).length : 0), 0);
  }

  function siege(c, target) {
    const defenders = guards(target);
    const support = game.colonies.filter(team => team === c || team.id === c.ally)
      .reduce((n, team) => n + team.soldiers.filter(s => s.targetId === target.id && s.hp > 0).length, 0);
    // Estimate how long a single attacker would spend under tower fire.
    const damage = 6 + 3 * c.age;
    const exposure = (target.gateHp / (damage + c.unit.gateBonus) + target.hp / damage) * c.unit.interval;
    const tower = target.defenses[target.age].towerDamage * (1 + target.villagers.length * target.fireRatePerVillager / 100) / 1.1;
    // Twice the force halves siege time and doubles the health available to absorb fire.
    const force = Math.sqrt(exposure * tower / (c.unit.hp + 18 * c.age)) + defenders * .65 - support * .75;
    const preference = c.id === "jpm" ? -Math.min(target.soldiers.length, 10) * .05
      : c.id === "koxa" ? target.gateHp / 500 : defenders ? 0 : -.5;
    // A lone attacker can lose the entire march to tower fire before landing a hit.
    const required = Math.max(!support && target.gateHp ? 2 : 1, Math.ceil(force));
    const reason = `${target.name}: ${target.hp} town HP, ${target.gateHp} gate HP and ${defenders} ${defenders === 1 ? "guard" : "guards"}.`
      + (support ? ` Reinforce the siege. Troops already committed: ${support}.` : ` Send at least ${required} to withstand tower fire.`);
    return { target, required, reason, score: force + preference + dist(c, target) / 1200 };
  }

  function raidPlan(c) {
    if (!game.war || game.over || !c.alive) return;
    const enemies = game.colonies.filter(other => hostile(c, other));
    const threats = incoming(c);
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
    if (finishing) choice = options.find(option => option.target === finishing);
    let { target, required, reason } = choice;
    if (outOfRecruits(c)) {
      required = 1;
      reason = "We can’t train reinforcements. Commit the remaining guards to one last raid.";
    }
    return { target, required, reason, ready: available >= required };
  }

  function campaign(c, raid) {
    if (!game.started || game.over || !c.alive) return null;
    const target = raid?.target?.id ?? null;
    const available = guards(c);
    const needed = raid?.required ?? c.raidSize;
    const cost = AGE_COST[c.age + 1];
    const canAdvance = cost && !c.research && c.villagers.length >= 5 + c.age
      && Object.entries(cost).every(([key, amount]) => c[key] >= amount || c.routes[key].some(site => site.remaining));
    const short = needed - available;
    const recruiting = c.age > 0 && !outOfRecruits(c) && c.soldiers.length < (game.war ? 12 : c.raidSize)
      && (game.war || c.id === "koxa" || game.t > PEACE * .5);
    const prioritizeAge = c.id === "jpm" || (c.age === 1 && c.plan?.production === "age");
    const closeToRaid = recruiting && target && short > 0 && short <= 2 && !prioritizeAge;
    // A squad can march while the town finishes saving for its upgrade.
    const nearlyFunded = canAdvance && c.plan?.production === "age" && c.soldiers.length >= 3
      && Object.entries(cost).every(([key, amount]) => c[key] + (SOLDIER[key] ?? 0) >= amount);
    const safeToSave = !raid?.ready && !closeToRaid && available >= 3;
    const upgrade = canAdvance && (!c.age || (!raid?.defend && (nearlyFunded || safeToSave)));
    const expand = !game.war && !c.research && c.villagers.length < c.openingWorkers;
    let production = null;
    if (upgrade) production = "age";
    else if (expand) production = "villager";
    else if (recruiting && (raid?.defend || c.villagers.length >= 5 || !game.deposits.food.some(site => site.remaining))) production = "soldier";
    else if (!c.research && c.villagers.length < 6 + c.age * 2) production = "villager";

    const budget = production === "age" ? cost : production === "soldier" ? SOLDIER : production === "villager" ? VILLAGER : {};
    const resource = Object.keys(budget).filter(key => c[key] < budget[key] && c.routes[key].some(site => site.remaining))
      .sort((a, b) => c[a] / budget[a] - c[b] / budget[b])[0] ?? null;
    const objective = raid?.recall ? "recall" : raid?.defend ? "defend" : raid?.ready ? "attack"
      : upgrade || c.research ? "advance" : production === "villager" ? "expand" : target || recruiting ? "muster" : "hold";
    const reason = raid?.defend || raid?.ready ? raid.reason
      : objective === "advance" ? `Strengthen the town in the ${AGES[c.age + 1]}.`
      : objective === "muster" ? `Gather ${needed} guards${target ? ` for ${raid.target.name}` : " before war"}. ${available} ready.`
      : objective === "expand" ? "Grow the workforce to supply the army." : "Keep the garrison ready.";
    return { objective, target, production, resource, reason };
  }

  function assess(c, betrayal) {
    const raid = betrayal
      ? { ready: true, target: colony(betrayal), required: 1, reason: "Strike before our former ally’s guards return." }
      : raidPlan(c);
    return { raid, plan: campaign(c, raid) };
  }

  function think(c) {
    const rivals = game.colonies.filter(other => hostile(c, other));
    if (!game.war && guards(c) >= c.raidSize && rivals.every(other => guards(other) + 2 <= guards(c))) {
      execute(c, "horn");
    }
    if (game.war) {
      const attackers = rivals.flatMap(other => other.soldiers).filter(s => s.mode !== "heal" && s.hp > 0 && dist(s, c) <= c.defenses[c.age].towerRange);
      execute(c, "tower", { focus: attackers.sort((a, b) => a.hp - b.hp)[0]?.id });
    }
    const move = diplomaticMove(c);
    if (move) execute(c, move.action, move);
    const { raid, plan } = assess(c, move?.action === "betray" ? move.target : null);
    c.plan = plan;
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
      const exposed = !guards(target);
      const reserve = c.id === "koxa" && damaged ? 0 : c.id === "bbs" && exposed ? 2 : 1;
      const lastStand = outOfRecruits(c);
      if (rivals.length > 1 && !lastStand) idle.splice(Math.max(raid.required, idle.length - reserve));
      const line = lastStand ? "We can’t replace these troops. This is our last chance."
        : !target.gateHp ? c.voice.breach
        : c.id === "koxa" && damaged ? "Their gate is splintering. Every knight forward before they mend it!"
        : c.id === "bbs" && exposed ? "Their guards are away. We can be at the gate before they get back."
        : c.id === "jpm" && idle.length < guards(c) ? "I’ll keep a guard at home. The rest can march together."
        : c.voice.attack;
      execute(c, "attack", { target: target.id, units: idle.map(s => s.id), line });
    }

    const { production } = c.plan;
    if (production && (production === "age" || !c.queue.length)) execute(c, production);
  }

  return { think, assess, diplomaticMove };
}
