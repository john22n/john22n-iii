import { arrowFade, arrowFlight, buildingScale, canRecall, dist, fireBonus, gateOffset, guards, hostile } from "./rules.js";
import { step, moveTo } from "./movement.js";

export function createCombat({ game, rand, colony, decision, log, reducedMotion }) {
  function addSoldier(c) {
    const hp = c.unit.hp + 18 * c.age;
    const angle = rand(0, Math.PI);
    c.soldiers.push({
      id: `${c.id}-${++c.serial}`,
      x: c.x,
      y: c.y + gateOffset,
      hp,
      maxHp: hp,
      dmg: 6 + 3 * c.age,
      cooldown: 0,
      facing: 0,
      hitAt: -Infinity,
      mode: "guard",
      targetId: null,
      gx: c.x + Math.cos(angle) * 58,
      gy: c.y + gateOffset + Math.sin(angle) * 32,
    });
  }

  function nearestEnemy(c, from, range) {
    let best = null;
    let bestDistance = range;
    for (const other of game.colonies) {
      if (!hostile(c, other)) continue;
      for (const unit of other.soldiers) {
        if (unit.hp <= 0 || unit.mode === "heal") continue;
        const d = dist(from, unit);
        if (d < bestDistance) [best, bestDistance] = [unit, d];
      }
      // Villagers count as farther away so soldiers fight soldiers first.
      for (const unit of other.villagers) {
        if (unit.hp <= 0 || unit.state === "sheltered") continue;
        const d = dist(from, unit) + 25;
        if (d < bestDistance) [best, bestDistance] = [unit, d];
      }
    }
    return best;
  }

  function dispatch(c, army, target, reason, source) {
    // Keep the order with its soldiers, even after it scrolls out of the live feed.
    const raid = { at: game.t, size: army.length, guards: guards(target), gate: target.gateHp, hp: target.hp,
      reinforcing: c.soldiers.some(s => s.targetId === target.id && !army.includes(s)) };
    if (!raid.reinforcing && !army.some(s => s.targetId === target.id)) {
      decision(c, `Attack ${target.name}`, `${army.length} sent · ${raid.guards} defending`, reason, source);
    }
    for (const s of army) Object.assign(s, { mode: "attack", targetId: target.id, post: null, focus: null, raid });
  }

  function battleRecap(attacker, target, raid, won) {
    const force = raid.size === 1 ? `one ${attacker.unit.name}` : `${raid.size} ${attacker.unit.plural}`;
    const opening = !raid.gate ? `${target.name}’s gate was down. With ${raid.hp} HP left, the town center was exposed.`
      : !raid.guards ? `I saw my chance when ${target.name} left the gate unguarded.`
      : `${target.name} had ${raid.guards} ${raid.guards === 1 ? "guard" : "guards"} and a gate with ${raid.gate} HP.`;
    const order = raid.reinforcing ? `I sent ${force} to reinforce my troops rather than let the siege stall.`
      : !raid.gate ? `I sent ${force} straight for the town center.`
      : `I sent ${force} to break through before the defenders could regroup.`;
    const steps = attacker.milestones.filter(m => m.at < game.t).slice(-2);
    steps.push({ at: raid.at, text: `${opening} ${order}` });
    if (target.breach?.by === attacker.id) {
      const breach = attacker.id === "koxa" ? `I relied on my Knights’ heavy blows to break down ${target.name}’s gate.`
        : attacker.id === "jpm" ? `My Samurai broke through ${target.name}’s gate with rapid strikes.`
        : `Sieges are tough on my Minutemen. Once we broke through ${target.name}’s gate, we could hit the town directly.`;
      steps.push({ at: target.breach.at, text: breach });
    }
    steps.sort((a, b) => a.at - b.at);
    const finisher = raid.size === 1 ? `My ${attacker.unit.name}` : `One of my ${attacker.unit.plural}`;
    steps.push({ at: game.t, text: `${finisher} destroyed ${target.name}’s town center.${won ? " Mine was the last one standing." : ""}` });
    return { winner: won ? attacker.id : null, title: won ? "How I won" : "How I took your town",
      speaker: `${attacker.commander} · ${attacker.name}`, steps };
  }

  function damageTownCenter(target, damage, attacker, raid) {
    if (game.over || !hostile(attacker, target)) return;
    target.lastStrike = game.t;
    target.gateHit = target.gateHp > 0;
    if (target.gateHit) {
      target.gateHp = Math.max(0, target.gateHp - damage);
      if (!target.gateHp) {
        target.breach = { x: target.x, y: target.y + gateOffset, at: game.t, by: attacker.id };
        log(`${attacker.name} breached the gates of ${target.name}.`);
      }
      return;
    }
    target.hp -= damage;
    if (target.hp > 0) return;

    Object.assign(target, { alive: false, hp: 0, villagers: [], soldiers: [], queue: [], research: null });
    log(`${attacker.name} destroyed the ${target.name} town center.`);

    const survivors = game.colonies.filter((c) => c.alive);
    if (survivors.length === 2) {
      if (survivors[0].ally === survivors[1].id) {
        for (const team of survivors) {
          const victor = team === attacker ? "I" : `My ally, ${attacker.name},`;
          team.milestones.push({ at: game.t, text: `${victor} defeated ${target.name}. With our common enemy gone, my ally became my last rival.` });
        }
        log("The common enemy has fallen. The two allies are now rivals.");
      } else attacker.milestones.push({ at: game.t, text: `I eliminated ${target.name}. I could now turn my full attention to the last rival.` });
      for (const team of game.colonies) team.ally = team.offer = null;
    }
    const player = colony(game.player);
    if (survivors.length > 1 && target !== player) return;
    game.over = true;
    game.recap = battleRecap(attacker, target, raid, survivors.length === 1);
  }

  function contestedSite(c) {
    if (!game.war || game.t < c.shelterUntil) return;
    for (const v of c.villagers) {
      if (!v.site?.remaining || (v.state !== "out" && v.state !== "gather")) continue;
      if (game.colonies.some(other => hostile(c, other) && other.villagers.some(worker =>
        worker.site === v.site && (worker.state === "out" || worker.state === "gather")))) return v.site;
    }
  }

  function enemyUnit(c, id) {
    if (!id) return;
    for (const other of game.colonies) {
      if (!hostile(c, other)) continue;
      const unit = other.soldiers.find(u => u.id === id) ?? other.villagers.find(u => u.id === id);
      if (unit?.hp > 0 && unit.state !== "sheltered" && unit.mode !== "heal") return unit;
    }
  }

  function guard(s) {
    Object.assign(s, { mode: "guard", targetId: null, focus: null, post: null });
  }


  function recall(s) {
    if (!canRecall(s)) return;
    guard(s);
    s.mode = "retreat";
  }

  function updateSoldier(c, s, dt, patrol) {
    if (s.hp <= 0) return;
    s.cooldown -= dt;
    s.marching = false;
    if (s.mode === "retreat") {
      if (!step(game, s, c.x, c.y + gateOffset, c.marchSpeed, dt, 0)) return;
      if (s.hp === s.maxHp) guard(s);
      else {
        s.mode = "heal";
        s.healIn = .5;
      }
      return;
    }
    if (s.mode === "heal") {
      // Only the sheltered trip from the gate to the keep bypasses wall routing.
      if (s.hp === s.maxHp) {
        if (moveTo(s, c.x, c.y + gateOffset, c.marchSpeed, dt, 0)) guard(s);
        return;
      }
      if (!moveTo(s, c.x, c.y, c.marchSpeed, dt, 0) || game.t - s.hitAt < 3) return;
      s.healIn -= dt;
      if (s.healIn <= 0) {
        s.healIn += .5;
        s.hp = Math.min(s.maxHp, s.hp + 3);
      }
      return;
    }
    if (s.mode === "move" || !game.war) {
      if (step(game, s, s.post?.x ?? s.gx, s.post?.y ?? s.gy, c.marchSpeed, dt)) s.facing = 0;
      return;
    }

    if (s.mode === "patrol") patrol = s.post;
    let enemy = enemyUnit(c, s.focus);
    if (s.mode === "focus" && !enemy) guard(s);
    enemy ??= nearestEnemy(c, s, s.mode === "attack" ? 80 : 140);
    if (s.mode === "patrol" && enemy && dist(enemy, patrol) > 100) enemy = null;
    if (s.mode === "guard" && enemy && dist(enemy, c) > 170 && (!patrol || dist(enemy, patrol) > 85)) enemy = null;
    const town = s.mode === "attack" ? colony(s.targetId) : null;
    if (enemy || town?.alive) {
      const x = enemy ? enemy.x : town.x;
      const y = enemy ? enemy.y : town.y + gateOffset;
      const reach = enemy ? c.unit.reach : town.gateHp ? 15 : 5;
      if (!step(game, s, x, y, c.marchSpeed, dt, reach)) return;
      s.facing = Math.atan2(x - s.x, y - s.y);
      if (s.cooldown > 0) return;
      const shot = reach > 15 && dist(s, enemy) > 15;
      s.cooldown = shot ? 1.6 : c.unit.interval;
      s.impact = { x, y, at: game.t, shot };
      if (enemy) {
        enemy.hp -= s.dmg + (shot ? 5 : 0);
        enemy.hitAt = game.t;
        if (shot && !reducedMotion.matches) {
          game.arrows.push({ x1: s.x, y1: s.y, height: 17, x2: x, y2: y, life: 0.12, shot: true });
        }
      } else damageTownCenter(town, s.dmg + (town.gateHp ? c.unit.gateBonus : 0), c, s.raid);
      return;
    }

    if (s.mode === "attack") guard(s);
    if (s.mode === "guard" && s.hp < s.maxHp && game.t - s.hitAt >= 3) {
      recall(s);
      return;
    }
    if (step(game, s, patrol?.x ?? s.gx, patrol?.y ?? s.gy, c.marchSpeed, dt, patrol && !s.post ? 28 : 3)) s.facing = 0;
  }


  // Each sheltered worker helps reload the next shot, even midway through a volley.
  function fireArrows(c, dt) {
    c.arrowIn -= dt * (1 + fireBonus(c) / 100);
    if (c.arrowIn > 0) return;
    const { towerDamage, towerRange } = c.defenses[c.age];
    const focus = enemyUnit(c, c.towerTarget);
    if (!focus) c.towerTarget = null;
    const enemy = focus && dist(c, focus) <= towerRange ? focus : nearestEnemy(c, c, towerRange);
    if (!enemy) {
      c.arrowIn = 0;
      return;
    }
    c.arrowIn += 1.1;
    enemy.hp -= towerDamage;
    enemy.hitAt = game.t;
    const x1 = c.x + (enemy.x < c.x ? -83 : 83) * buildingScale;
    const y1 = c.y + (enemy.y < c.y ? -28 * buildingScale : gateOffset);
    game.arrows.push({ x1, y1, height: (29 + c.age * 5) * buildingScale,
      target: enemy, life: reducedMotion.matches ? .2 : arrowFlight + arrowFade });
  }

  function updateCombat(c, dt) {
    // One guard contests the harvest. Raids and home defense take priority.
    const escort = c.soldiers.find(s => s.mode === "guard" && s.hp > 0);
    const patrol = escort && contestedSite(c);
    c.soldiers.forEach(s => updateSoldier(c, s, dt, s === escort ? patrol : null));
    if (game.war) fireArrows(c, dt);
  }
  return { addSoldier, updateCombat, enemyUnit, guard, recall, dispatch };
}
