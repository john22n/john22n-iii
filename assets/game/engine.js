import { AGES, AGE_COST, ARCHERY, COLONIES, H, SOLDIER, TC_HP, UNIT_TYPES, VILLAGER, W, afford, canGarrison, canRecall, clock, costText, createMap, defenses, depleted, dist, fireBonus, freeSlots, garrison, gatePath, guards, openPostSite, pay, repairers } from "./rules.js";
import { clearPath, spaceVillagers, updatePostPaths } from "./movement.js";
import { assignWorker, createEconomy } from "./economy.js";
import { createCombat } from "./combat.js";
import { createDiplomacy } from "./diplomacy.js";
import { createPlanner } from "./planner.js";
import { observe, perspective, visible } from "./vision.js";
import { workforce } from "./workforce.js";
import { MINE, defensiveMine, mineSite, updateMines } from "./mines.js";

export function createMatch({ player, controller = "computer", lineup, random = Math.random, previousLayout, reducedMotion = { matches: false }, onDecision, onLog, onSound } = {}) {
  const rand = (min, max) => min + random() * (max - min);
  const game = {
    ...createMap(random, previousLayout),
    cuts: [],
    t: 0,
    started: player !== undefined,
    over: false,
    player,
    recap: null,
    arrows: [],
    blasts: [],
    wagons: [],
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
      ai: controller === "spectator" ? lineup?.[base.id] === "Built-in" : controller === "computer" && base.id !== player,
      ally: null,
      truce: null,
      nextOffer: 0,
      nextTrade: 0,
      offer: null,
      betrayedBy: [],
      raidedAt: {},
      tradedAt: {},
      standUntil: 0,
      villagers: [],
      soldiers: [],
      queue: [],
      research: null,
      thinkIn: rand(0.5, 1.5),
      shelterUntil: 0,
      nextSurvey: 0,
      knownTowers: new Map(),
      allocation: null,
      arrowIn: 0,
      posts: [],
      mines: [], nextMine: 0,
    })),
  };
  const colony = (id) => game.colonies.find((c) => c.id === id);
  const { addSoldier, updateCombat, enemyUnit, guard, recall, dispatch } = createCombat({ game, rand, colony, decision, log, reducedMotion, onSound });
  const { addVillager, train, advance, updateEconomy } = createEconomy({ game, rand, decision, log, addSoldier });
  const { canNegotiate, diplomacy, updateDiplomacy } = createDiplomacy({ game, decision, log, colony, guard });
  const { think, assess, diplomaticMove, postSite } = createPlanner({ game, colony, canNegotiate, decision, execute });

  game.colonies.forEach((c) => {
    const gate = { x: c.x, y: c.y + gatePath };
    // Different routes, same deposits. No reservation while workers travel.
    c.routes = Object.fromEntries(Object.entries(game.deposits).map(([kind, nodes]) =>
      [kind, [...nodes].sort((a, b) => dist(gate, a) - dist(gate, b))]));
    for (let i = 0; i < 4; i++) addVillager(c);
  });
  // Resolve equally unknown borders once, without consuming randomness on state reads.
  for (const c of game.colonies) {
    const neighbors = game.colonies.filter(other => other !== c);
    c.openingNeighbor = neighbors[Math.floor(random() * neighbors.length)].id;
  }
  observe(game);
  if (player) log(`You lead ${colony(player).name}. Rivals can attack unless you agree to a pact.`);
  else if (controller === "spectator") log("Ieyasu, Henry V and Washington take command of their colonies.");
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
    if (game.t >= (game.nextObservation ?? 0)) {
      observe(game);
      game.nextObservation = game.t + .25;
    }
    updateDiplomacy(dt);
    game.colonies.forEach((c) => updateColony(c, dt));
    spaceVillagers(game, dt);
    updateMines(game, log, onSound);
    game.fallen = game.fallen.filter(f => !reducedMotion.matches && game.t - f.at < 1.6);
    game.colonies.forEach((c, team) => {
      c.soldiers = removeCasualties(c.soldiers, team);
      c.villagers = removeCasualties(c.villagers, team);
    });
    game.arrows = game.arrows.filter((arrow) => (arrow.life -= dt) > 0);
    if (!game.over && !game.wagons.length && game.colonies.every(c => !c.alive || (!c.soldiers.length && depleted(c)))) {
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
        c.allocation = null;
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
        || !clearPath(game.plots, { x, y }, { x, y }))) return "Choose open ground on the map.";
    switch (action) {
      case "allocate": {
        const shares = options.allocation;
        if (shares !== undefined) {
          const values = [shares?.food, shares?.wood, shares?.gold];
          if (values.some(n => !Number.isInteger(n) || n < 0) || values.reduce((a, b) => a + b) !== 100)
            return "Food, wood and gold must be whole percentages totaling 100.";
        }
        c.allocation = shares ? { food: shares.food, wood: shares.wood, gold: shares.gold } : null;
        for (const v of c.villagers) if (!v.order && !v.work && !v.carry) assignWorker(v, null);
        break;
      }
      case "gather":
      case "repair":
      case "shelter":
      case "garrison":
      case "auto": {
        if (!workers.length || troops.length) return "Select villagers only.";
        if (action === "garrison") {
          const post = c.posts.find(p => canGarrison(p) && (options.postId === undefined || p.id === options.postId));
          if (!post) return "You need a completed archery post above 15% health.";
          const joining = workers.filter(v => v.order?.post !== post);
          if (joining.length > freeSlots(c, post)) return `The post holds ${ARCHERY.capacity} villagers.`;
          joining.forEach(v => assignWorker(v, { action, post }));
          break;
        }
        if (action === "repair" && options.postId !== undefined) {
          const tower = c.posts.find(p => p.id === options.postId && p.hp && !p.buildLeft && p.hp < p.tier.maxHp);
          if (!tower || workers.length !== 1) return "Choose one villager and a damaged, completed tower.";
          for (const v of c.villagers) if (v.work === tower) assignWorker(v, null);
          assignWorker(workers[0], { action });
          workers[0].work = tower;
          break;
        }
        let order = action === "auto" ? null : { action };
        if (action === "gather") {
          const known = c.intel.deposits[resource];
          const index = Array.isArray(known) ? known.findIndex(n => n.remaining && (!site || n.id === site)) : -1;
          if (index < 0) return "Choose an available resource and matching site.";
          order = { action, resource, site: site ? game.deposits[resource][index] : null, siteIndex: index };
        }
        if (action === "repair") {
          if (workers.length + c.villagers.filter(v => v.order?.action === "repair" && !v.work && !workers.includes(v)).length > 2) return "Only two villagers can staff the gateposts.";
          order.temporary = source === "Advisor";
        }
        workers.forEach(v => assignWorker(v, order && { ...order }));
        break;
      }
      case "move":
      case "patrol":
      case "focus": {
        if (!units || (action !== "move" && workers.length)) return "Select soldiers, or use move for villagers.";
        if (action === "focus" && !enemyUnit(c, focus, true)) return "Choose an exposed hostile unit or archery post.";
        workers.forEach(v => assignWorker(v, { action, x, y }));
        for (const s of troops) {
          guard(s);
          s.mode = action;
          if (action === "focus") s.focus = focus;
          else s.post = { x, y };
        }
        break;
      }
      case "mine": {
        if (!c.age) return "Reach Feudal Age first.";
        if (!mineSite(game, c, { x, y })) return "Choose visible open ground away from your other mines.";
        if (!afford(c, MINE.cost)) return `A mine costs ${costText(MINE.cost)}.`;
        pay(c, MINE.cost);
        c.mines.push({ x, y, armedAt: game.t + MINE.delay });
        c.nextMine = game.t + 25;
        break;
      }
      case "archery": {
        if (!c.age) return "Reach Feudal Age first.";
        if (!c.villagers.some(v => v.hp > 0)) return "Train a villager to build the tower.";
        if (!visible(c, { x, y })) return "Choose open land in sight of your colony.";
        if (!openPostSite(game, { x, y })) return "Choose open land away from buildings and resources.";
        if (!afford(c, ARCHERY.cost)) return `An archery post costs ${costText(ARCHERY.cost)}.`;
        pay(c, ARCHERY.cost);
        const tier = ARCHERY.tiers[c.age];
        c.posts.push({ id: `${id}-post-${c.posts.length + 1}`, owner: id, x, y, tier, hp: tier.maxHp, buildLeft: ARCHERY.seconds, arrowIn: 0 });
        updatePostPaths(game, c.posts.at(-1));
        log(`${c.name} started construction: ${tier.name}.`);
        decision(c, `Build ${tier.name.toLowerCase()}`, costText(ARCHERY.cost), "I’ll cover this approach before the enemy reaches town.", source);
        break;
      }
      case "tower":
        if (focus !== undefined && !enemyUnit(c, focus)) return "Choose an exposed hostile unit.";
        c.towerTarget = focus ?? null;
        break;
      case "ally":
      case "trade":
      case "acceptTrade":
      case "truce":
      case "decline":
      case "withdraw":
      case "betray": {
        const error = diplomacy(c, action, colony(target), source, options);
        if (error) return error;
        break;
      }
      case "villager":
      case "soldier": {
        const type = action === "soldier" ? options.type ?? "unique" : undefined;
        if (action === "soldier" && type !== "unique" && (typeof type !== "string" || !Object.hasOwn(UNIT_TYPES, type))) return "Unknown military class.";
        if (action === "soldier" && !c.age) return "Reach Feudal Age first.";
        if (c.queue.length >= 5) return "Training queue full.";
        if (!train(c, action, type)) return "Insufficient resources.";
        if (!c.ai && !game.player) log(`${c.name} queued a ${type ? (UNIT_TYPES[type] ?? c.unit).name : action}.`);
        break;
      }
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
      case "attack": {
        const enemy = colony(target);
        if (!enemy?.alive || enemy === c) return "Choose another surviving colony.";
        if (c.ally === target) return "Betray your ally before attacking them.";
        if (c.truce === target) return "Wait for the truce to end or betray your partner first.";
        if (workers.length) return "Only soldiers can attack.";
        const army = units ? troops : c.soldiers.filter((s) => s.mode === "guard");
        if (!army.length) return "No soldiers available at home.";
        const reason = !visible(c, enemy) ? "March to the enemy capital and scout its defenses." : !enemy.gateHp ? "The gate is down. Troops can strike the town directly."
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
        if (c.ai && options.incoming) decision(c, "Recall the army", `${options.incoming} approaching`, c.voice.recall);
        else if (attacking && !c.soldiers.some(s => s.mode === "attack")) {
          decision(c, "Recall the army", "End the offensive", "Regroup at home and heal wounded troops inside the town center.", source);
        }
        if (!c.ai) log(`${c.name} calls troops back to the town center.`);
        break;
      }
      default: return "Unknown command.";
    }
  }

  function matchState(includeSites = false, viewpoint) {
    const viewer = colony(viewpoint);
    const view = perspective(game, viewer);
    return {
      viewpoint: viewer?.id, tracks: viewer?.tracks,
      phase: !game.started ? "ready" : game.over ? "finished" : "war",
      player: game.player,
      seconds: Math.floor(game.t),
      rivers: game.rivers, bridges: game.bridges,
      costs: { villager: VILLAGER, soldier: SOLDIER, archery: ARCHERY.cost, mine: MINE.cost },
      remaining: Object.fromEntries(Object.entries(view.deposits).map(([kind, nodes]) =>
        [kind, nodes.reduce((sum, node) => sum + node.remaining, 0)])),
      treesStanding: view.deposits.wood.filter(n => n.remaining).length,
      sites: includeSites ? Object.values(view.deposits).flat().filter(n => n.remaining)
        .map(({ id, x, y, remaining }) => ({ id, x, y, remaining })) : undefined,
      colonies: view.colonies.map((c, team) => {
        if (view.viewer && c !== viewer) return {
          id: c.id, name: c.name, x: c.x, y: c.y, alive: c.alive, inSight: c.inSight, intelAt: c.intelAt,
          hp: !c.alive || c.inSight || c.intelAt != null ? c.hp : null, gateHp: c.inSight || c.intelAt != null ? c.gateHp : null,
          guards: guards(c), offer: c.offer?.target, offerType: c.offer?.action, give: c.offer?.give, want: c.offer?.want,
          troops: c.soldiers.map(({ id, x, y, hp, type, mode }) => ({ id, x, y, hp, type, mode })),
          workers: c.villagers.map(({ id, x, y, hp }) => ({ id, x, y, hp })),
          posts: c.posts.filter(p => p.hp).map(({ id, hp, x, y, tier }) => ({ id, hp, x, y, ...tier })),
        };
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
            order: v.order?.action ?? "auto", postId: v.order?.post?.id, workSite: v.work?.id, emergency: !!v.order?.emergency,
            resource: v.order?.resource, destination: v.order?.site?.id,
            post: v.order?.action === "move" ? { x: v.order.x, y: v.order.y } : undefined,
            task: v.task, site: v.site?.id, carry: v.carry })),
          troops: c.soldiers.map(s => ({ id: s.id, type: s.type, hp: s.hp, maxHp: s.maxHp, x: Math.round(s.x), y: Math.round(s.y),
            morale: s.morale, mode: s.mode, target: s.targetId, focus: s.focus, post: s.post })),
          lastStandSeconds: c.alive ? Math.max(0, Math.ceil(c.standUntil - game.t)) : 0,
          raidedAt: { ...c.raidedAt }, tradedAt: { ...c.tradedAt },
          commander: c.commander, strategy: c.strategy, raidTarget: raid?.ready ? raid.target.id : null,
          plan, allocation: c.plan?.allocation ?? workforce(c), escort: c.escort,
          ally: c.ally, truce: c.truce, truceRemaining: c.truce ? Math.ceil(c.until - game.t) : 0,
          offer: c.offer?.target ?? null, offerType: c.offer?.action ?? null, offerRemaining: c.offer ? Math.ceil(c.offer.until - game.t) : 0,
          give: c.offer?.give, want: c.offer?.want,
          betrayedBy: c.betrayedBy, diplomaticMove: diplomaticMove(c) ?? null,
          raidSize: raid?.required ?? c.raidSize, raidReason: raid?.reason ?? null,
          defending: !!raid?.defend, recall: !!raid?.recall,
          advantage: c.advantage, drawback: c.drawback,
          militaryUnit: c.unit.name, specialty: c.unit.trait,
          ...c.defenses[c.age],
          posts: c.posts.filter(p => p.hp).map(p => ({ id: p.id, x: p.x, y: p.y, hp: p.hp, ...p.tier,
            sheltered: garrison(c, p), capacity: ARCHERY.capacity, freeSlots: freeSlots(c, p), fireRateBonusPercent: fireBonus(c, p),
            buildingSeconds: Math.ceil(p.buildLeft), worker: c.villagers.find(v => v.work === p)?.id })),
          postSite: c.alive && c.age ? postSite(c) : null,
          mineSite: defensiveMine(game, c),
          mines: c.mines.map(({ x, y, armedAt }) => ({ x, y, armingSeconds: Math.max(0, Math.ceil(armedAt - game.t)) })),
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
      wagons: view.wagons.map(({ from, to, resource, guide }) => ({ from: from.id, to: to.id, resource,
        x: Math.round(guide.x), y: Math.round(guide.y) })),
      events: view.viewer ? game.log.filter(line => line.includes(viewer.name)) : game.log,
      recap: game.recap,
    };
  }

  return { game, update, command, matchState, canNegotiate };
}
