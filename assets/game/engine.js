import { AGES, AGE_COST, COLONIES, H, PEACE, SOLDIER, TC_HP, VILLAGER, W, canRecall, clock, defenses, dist, fireBonus, garrison, gatePath, guards, outOfRecruits, plots, repairers, sites } from "./rules.js";
import { clearPath, spaceVillagers } from "./movement.js";
import { createEconomy } from "./economy.js";
import { createCombat } from "./combat.js";
import { createDiplomacy } from "./diplomacy.js";
import { createPlanner } from "./planner.js";

export function createMatch({ player, controller = "computer", random = Math.random, reducedMotion = { matches: false }, onDecision, onLog } = {}) {
  const rand = (min, max) => min + random() * (max - min);
  const deposits = Object.fromEntries(Object.entries(sites).map(([kind, nodes]) =>
    [kind, nodes.map((node, i) => ({ ...node, id: `${kind}-${i}`, remaining: node.capacity }))]));
  const game = {
    deposits,
    cuts: [],
    t: 0,
    started: player !== undefined,
    over: false,
    war: false,
    warStart: 0,
    player,
    recap: null,
    arrows: [],
    fallen: [],
    log: [],
    colonies: COLONIES.map((base) => ({
      ...base,
      spots: [...base.spots],
      serial: 0,
      towerTarget: null,
      milestones: [],
      food: 150,
      wood: 100,
      gold: 50,
      age: 0,
      hp: TC_HP,
      gateHp: defenses[0].maxGateHp,
      alive: true,
      ai: controller === "computer" && base.id !== player,
      ally: null,
      offer: null,
      betrayedBy: [],
      villagers: [],
      soldiers: [],
      queue: [],
      research: null,
      thinkIn: rand(0.5, 1.5),
      shelterUntil: 0,
      arrowIn: 0,
    })),
  };
  const colony = (id) => game.colonies.find((c) => c.id === id);
  const { addSoldier, updateCombat, enemyUnit, guard, recall, dispatch } = createCombat({ game, rand, colony, decision, log, reducedMotion });
  const { addVillager, train, advance, assignWorker, updateEconomy } = createEconomy({ game, rand, decision, log, addSoldier });
  const { canAlly, diplomacy } = createDiplomacy({ game, decision, log });
  const { think, assess, diplomaticMove } = createPlanner({ game, colony, canAlly, decision, execute });

  game.colonies.forEach((c) => {
    const gate = { x: c.x, y: c.y + gatePath };
    // Different routes, same deposits. No reservation while workers travel.
    c.routes = Object.fromEntries(Object.entries(deposits).map(([kind, nodes]) =>
      [kind, [...nodes].sort((a, b) => dist(gate, a) - dist(gate, b))]));
    for (let i = 0; i < 4; i++) addVillager(c);
  });
  if (player) log(`You lead ${colony(player).name}. The peace treaty lasts ${PEACE} seconds.`);
  else if (game.started) log(controller === "computer" ? "Three computer commanders compete for the valley." : "All three colonies are under WebMCP control.");

  function log(message) {
    game.log.unshift(`${clock(game.t)} · ${message}`);
    game.log.length = Math.min(game.log.length, 5);
    onLog?.(game.log);
  }

  function decision(c, order, detail, reason, source = c.ai ? "Built-in" : null, reply) {
    if (!source) return;
    onDecision?.(c, order, detail, reason, source, reply);
  }

  function startWar(reason) {
    game.war = true;
    game.warStart = game.t;
    log(`${reason} War has begun!`);
  }

  function updateColony(c, dt) {
    if (!c.alive || game.over) return;
    updateEconomy(c, dt);
    updateCombat(c, dt);

    if (c.ai && !game.over) {
      c.thinkIn -= dt;
      if (c.thinkIn <= 0) {
        c.thinkIn = 1;
        think(c);
      }
    }
  }

  function removeCasualties(units, team) {
    return units.filter(unit => {
      if (unit.hp > 0) return true;
      if (!reducedMotion.matches) {
        unit.marching = false;
        unit.drawX ??= unit.x;
        unit.drawY ??= unit.y;
        game.fallen.push({ unit, team, at: game.t });
      }
      return false;
    });
  }

  function update(dt) {
    if (!running()) return;
    game.t += dt;
    if (!game.war && game.t >= PEACE) startWar("The peace treaty has ended.");
    game.colonies.forEach((c) => updateColony(c, dt));
    spaceVillagers(game, dt);
    game.fallen = game.fallen.filter(f => !reducedMotion.matches && game.t - f.at < 1.6);
    game.colonies.forEach((c, team) => {
      c.soldiers = removeCasualties(c.soldiers, team);
      c.villagers = removeCasualties(c.villagers, team);
    });
    game.arrows = game.arrows.filter((arrow) => (arrow.life -= dt) > 0);
    if (!game.over && game.war && game.colonies.every(c => !c.alive || (!c.soldiers.length && outOfRecruits(c)))) {
      game.over = true;
      log("Stalemate. No colony can field another army.");
    }
  }

  const running = () => game.started && !game.over;

  function command({ colony: id, action, ...options }, source) {
    const c = colony(id);
    if (!c) return "Unknown colony.";
    if (!running()) return "Start a match first.";
    if (!c.alive) return "This colony has fallen.";
    if (action === "claim" || action === "release") {
      if (id === game.player) return "The player colony already accepts manual and agent orders.";
      c.ai = action === "release";
      c.plan = null;
      if (c.ai) {
        c.villagers.filter(v => v.order).forEach(v => assignWorker(v, null));
        c.soldiers.filter(s => s.post || s.focus).forEach(guard);
        c.towerTarget = null;
      }
      log(`${c.name} is now controlled by ${c.ai ? "the computer" : "WebMCP"}.`);
      return;
    }
    if (c.ai) return "Claim this computer colony before giving orders.";
    return execute(c, action, options, source);
  }

  function execute(c, action, options = {}, source) {
    const { id } = c;
    const { target, units, x, y, resource, site, focus, plot } = options;
    if (units !== undefined && (!Array.isArray(units) || !units.length || new Set(units).size !== units.length)) return "Choose distinct unit IDs.";
    const workers = c.villagers.filter(v => units?.includes(v.id));
    const troops = c.soldiers.filter(s => units?.includes(s.id));
    if (units && workers.length + troops.length !== units.length) return "Choose living units of this colony.";
    if (troops.some(s => s.mode === "heal")) return "Wait for soldiers inside the town center to return to duty.";
    if (["move", "patrol"].includes(action) && (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > W || y < 0 || y > H
        || !clearPath(plots, { x, y }, { x, y }))) return "Choose open ground on the map.";
    switch (action) {
      case "gather":
      case "repair":
      case "shelter":
      case "auto": {
        if (!workers.length || troops.length) return "Select villagers only.";
        const nodes = game.deposits[resource];
        const deposit = Array.isArray(nodes) && nodes.find(n => n.remaining && (!site || n.id === site));
        if (action === "gather" && !deposit) return "Choose an available resource and matching site.";
        if (action === "repair" && workers.length + c.villagers.filter(v => v.order?.action === "repair" && !workers.includes(v)).length > 2) return "Only two villagers can staff the gateposts.";
        const order = action === "gather" ? { action, resource, site: site ? deposit : null } : action === "auto" ? null : { action };
        workers.forEach(v => assignWorker(v, order));
        break;
      }
      case "move":
      case "patrol":
      case "focus": {
        if (!units || (action !== "move" && workers.length)) return "Select soldiers, or use move for villagers.";
        if (action === "focus" && (!game.war || !enemyUnit(c, focus))) return "Choose an exposed hostile unit during war.";
        workers.forEach(v => assignWorker(v, { action, x, y }));
        for (const s of troops) {
          guard(s);
          s.mode = action;
          if (action === "focus") s.focus = focus;
          else s.post = { x, y };
        }
        break;
      }
      case "tower":
        if (focus !== undefined && (!game.war || !enemyUnit(c, focus))) return "Choose an exposed hostile unit during war.";
        c.towerTarget = focus ?? null;
        break;
      case "ally":
      case "withdraw":
      case "betray": {
        const error = diplomacy(c, action, colony(target), source);
        if (error) return error;
        break;
      }
      case "villager":
      case "soldier":
        if (action === "soldier" && !c.age) return "Reach Feudal Age first.";
        if (c.queue.length >= 5) return "Training queue full.";
        if (!train(c, action)) return "Insufficient resources.";
        if (!c.ai && !game.player) log(`${c.name} queued a ${action === "soldier" ? c.unit.name : action}.`);
        break;
      case "age": {
        const original = COLONIES.find(base => base.id === id).spots;
        const slot = plot === undefined ? c.age : c.spots.indexOf(original[plot]);
        if (slot < c.age) return "Choose an open landmark plot.";
        if (!advance(c, source, slot)) return "Already advancing, at maximum age, or short of resources.";
        if (!c.ai) log(`${c.name} is advancing to the ${AGES[c.age + 1]}.`);
        break;
      }
      case "save":
        if (c.age || c.research) return "Already advancing or past the Dark Age.";
        log(`${c.name} is saving food for the Feudal Age.`);
        break;
      case "horn":
        if (game.war) return "Peace has already ended.";
        if (c.ai) decision(c, "Sound the war horn", `${guards(c)} guards`, c.voice.horn);
        else decision(c, "Sound the war horn", `${Math.ceil(PEACE - game.t)}s of peace left`, "Cut short the rivals’ time to prepare for war.", source);
        startWar(`${c.name} sounded the war horn.`);
        break;
      case "attack": {
        if (!game.war) return "The peace treaty is still active.";
        const enemy = colony(target);
        if (!enemy?.alive || enemy === c) return "Choose another surviving colony.";
        if (c.ally === target) return "Betray your ally before attacking them.";
        if (workers.length) return "Only soldiers can attack.";
        const army = units ? troops : c.soldiers.filter((s) => s.mode === "guard");
        if (!army.length) return "No soldiers available at home.";
        const reason = !enemy.gateHp ? "The gate is down. Troops can strike the town directly."
          : enemy.gateHp < defenses[enemy.age].maxGateHp ? `Press the damaged gate before repairs. Only ${enemy.gateHp} HP left.`
          : `Break through the ${enemy.gateHp} HP gate to reach the town.`;
        dispatch(c, army, enemy, c.ai ? options.line : reason, source);
        if (c.ai) log(target === game.player ? `${c.name} is marching on your town center!` : `${c.name} attacks ${enemy.name}.`);
        else log(`${c.name} sends ${army.length} ${army.length === 1 ? c.unit.name : c.unit.plural} to ${enemy.name}.`);
        break;
      }
      case "recall": {
        const army = units ? troops : c.soldiers;
        if (workers.length || !army.some(canRecall)) return "No army to recall.";
        const attacking = army.some(s => s.mode === "attack");
        army.forEach(recall);
        if (c.ai) decision(c, "Recall the army", `${options.incoming} approaching`, c.voice.recall);
        else if (attacking && !c.soldiers.some(s => s.mode === "attack")) {
          decision(c, "Recall the army", "End the offensive", "Regroup at home and heal wounded troops inside the town center.", source);
        }
        if (!c.ai) log(`${c.name} calls troops back to the town center.`);
        break;
      }
      default: return "Unknown command.";
    }
  }

  function matchState(includeSites = false) {
    return {
      phase: !game.started ? "ready" : game.over ? "finished" : game.war ? "war" : "peace",
      player: game.player,
      seconds: Math.floor(game.t),
      peaceRemaining: game.war ? 0 : Math.ceil(PEACE - game.t),
      costs: { villager: VILLAGER, soldier: SOLDIER },
      remaining: Object.fromEntries(Object.entries(game.deposits).map(([kind, nodes]) =>
        [kind, nodes.reduce((sum, node) => sum + node.remaining, 0)])),
      treesStanding: game.deposits.wood.length - game.cuts.length,
      sites: includeSites ? Object.values(game.deposits).flat().filter(n => n.remaining)
        .map(({ id, x, y, remaining }) => ({ id, x, y, remaining })) : undefined,
      colonies: game.colonies.map((c, team) => {
        const { raid, plan } = assess(c);
        return {
          id: c.id, name: c.name, hp: c.hp, gateHp: c.gateHp,
          x: c.x, y: c.y, towerTarget: c.towerTarget, guards: guards(c),
          plots: COLONIES[team].spots.map((spot, plot) => {
            const slot = c.spots.indexOf(spot);
            return { plot, x: c.x + spot[0], y: c.y + spot[1],
              building: slot < c.age ? c.buildings[slot][0] : slot === c.age && c.research ? "building" : null };
          }),
          workers: c.villagers.map(v => ({ id: v.id, hp: v.hp, x: Math.round(v.x), y: Math.round(v.y), state: v.state,
            order: v.order?.action ?? "auto", resource: v.order?.resource, destination: v.order?.site?.id,
            post: v.order?.action === "move" ? { x: v.order.x, y: v.order.y } : undefined,
            task: v.task, site: v.site?.id, carry: v.carry })),
          troops: c.soldiers.map(s => ({ id: s.id, hp: s.hp, maxHp: s.maxHp, x: Math.round(s.x), y: Math.round(s.y),
            mode: s.mode, target: s.targetId, focus: s.focus, post: s.post })),
          commander: c.commander, strategy: c.strategy, raidTarget: raid?.ready ? raid.target.id : null,
          plan,
          ally: c.ally, offer: c.offer, betrayedBy: c.betrayedBy, diplomaticMove: diplomaticMove(c) ?? null,
          raidSize: raid?.required ?? c.raidSize, raidReason: raid?.reason ?? null,
          defending: !!raid?.defend, recall: !!raid?.recall,
          advantage: c.advantage, drawback: c.drawback,
          militaryUnit: c.unit.name, specialty: c.unit.trait,
          ...c.defenses[c.age],
          controller: c.ai ? "computer" : c.id === game.player ? "player" : "agent",
          food: c.food, wood: c.wood, gold: c.gold,
          age: AGES[c.age], nextAgeCost: AGE_COST[c.age + 1] ?? null,
          advancingSeconds: Math.ceil(c.research?.left ?? 0),
          villagers: c.villagers.length, soldiers: c.soldiers.length,
          sheltered: garrison(c), fireRateBonusPercent: fireBonus(c),
          repairing: repairers(c),
          marchingTo: c.soldiers.filter((s) => s.mode === "attack").map((s) => s.targetId),
          queue: c.queue.map((item) => item.kind),
        };
      }),
      events: game.log,
      recap: game.recap,
    };
  }

  return { game, update, command, matchState, canAlly };
}
