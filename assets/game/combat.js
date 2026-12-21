import { ARCHERY, TC_HP, UNIT_TYPES, arrowFade, arrowFlight, buildingScale, canGarrison, canRecall, dist, fireBonus, gateOffset, hostile, outOfRecruits } from "./rules.js";
import { assignWorker } from "./economy.js";
import { step, moveTo, updatePostPaths } from "./movement.js";
import { visible } from "./vision.js";

const counters = {
  infantry: ["archer", "siege"], spear: ["cavalry"], cavalry: ["infantry", "archer"],
  archer: ["spear"], scout: ["worker"],
};

function unitDamage(role, enemy, damage) {
  if (role === "siege") return Math.ceil(damage / 3);
  const target = enemy.unit?.role ?? (enemy.state ? "worker" : enemy.type);
  if (counters[role]?.includes(target)) return role === "cavalry" ? Math.ceil(damage * 1.5) : damage * 2;
  return role === "scout" ? Math.ceil(damage / 2) : damage;
}

export function createCombat({ game, rand, colony, decision, log, reducedMotion, onSound }) {
  function addSoldier(c, type = "unique") {
    c.lastRecruitAt = game.t;
    const unit = type === "unique" ? c.unit : UNIT_TYPES[type];
    const hp = unit.hp + 18 * c.age;
    const angle = rand(0, Math.PI);
    c.soldiers.push({
      id: `${c.id}-${++c.serial}`,
      type, unit, speed: unit.speed ?? c.marchSpeed,
      x: c.x,
      y: c.y + gateOffset,
      hp,
      maxHp: hp,
      morale: 75,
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

  function protectedWorker(v) {
    return v.state === "sheltered" || game.t < v.escapeUntil;
  }

  function nearestEnemy(c, from, range, role) {
    let best = null;
    let bestScore = Infinity;
    for (const other of game.colonies) {
      if (!hostile(c, other)) continue;
      for (const unit of other.soldiers) {
        if (unit.hp <= 0 || unit.mode === "heal") continue;
        const d = dist(from, unit);
        const score = d - (counters[role]?.includes(unit.unit?.role ?? other.unit.role) ? 25 : 0);
        if (d < range && score < bestScore && visible(c, unit)) [best, bestScore] = [unit, score];
      }
      // Scouts slip past guards to raid nearby workers.
      for (const unit of other.villagers) {
        if (unit.hp <= 0 || protectedWorker(unit)) continue;
        const d = dist(from, unit);
        const score = d + (role === "scout" ? -50 : 25);
        if (d < range && score < bestScore && visible(c, unit)) [best, bestScore] = [unit, score];
      }
    }
    return best;
  }

  function dispatch(c, army, target, reason, source) {
    // Keep the order with its soldiers, even after it scrolls out of the live feed.
    const guards = target.soldiers.filter(s => s.mode === "guard" && s.hp > 0 && visible(c, s)).length;
    const town = visible(c, target) ? target : c.intel?.towns[target.id];
    const raid = { at: game.t, size: army.length, guards, gate: town?.gateHp, hp: town?.hp,
      reinforcing: c.soldiers.some(s => s.targetId === target.id && !army.includes(s)) };
    if (c.ally && army.length >= 3) colony(c.ally).allyMarchedAt = game.t;
    if (!raid.reinforcing && !army.some(s => s.targetId === target.id)) {
      onSound?.("horn", c);
      decision(c, `Attack ${target.name}`, `${army.length} sent · ${guards} guards spotted`, reason, source);
    }
    for (const s of army) Object.assign(s, { mode: "attack", targetId: target.id, post: null, focus: null, raid });
  }

  function battleRecap(attacker, target, raid, won, unit) {
    const force = raid.size === 1 ? `one ${unit.name}` : `${raid.size} troops`;
    const opening = raid.gate == null ? `I knew where ${target.name} stood but had not seen its defenses.`
      : !raid.gate ? `${target.name}’s gate was down. With ${raid.hp} HP left, the town center was exposed.`
      : !raid.guards ? `I spotted no guards at ${target.name}’s gate.`
      : `${target.name} had ${raid.guards} ${raid.guards === 1 ? "guard" : "guards"} and a gate with ${raid.gate} HP.`;
    const order = raid.reinforcing ? `I sent ${force} to reinforce my troops rather than let the siege stall.`
      : raid.gate === 0 ? `I sent ${force} straight for the town center.`
      : `I sent ${force} to break through before the defenders could regroup.`;
    const steps = attacker.milestones.filter(m => m.at < game.t).slice(-2);
    steps.push({ at: raid.at, text: `${opening} ${order}` });
    if (target.breach?.by === attacker.id) {
      const breach = target.breach.unit !== attacker.unit ? `My ${target.breach.unit.name} broke down ${target.name}’s gate.`
        : attacker.id === "koxa" ? `I relied on my Knights’ heavy blows to break down ${target.name}’s gate.`
        : attacker.id === "jpm" ? `My Samurai broke through ${target.name}’s gate with rapid strikes.`
        : `Sieges are tough on my Minutemen. Once we broke through ${target.name}’s gate, we could hit the town directly.`;
      steps.push({ at: target.breach.at, text: breach });
    }
    steps.sort((a, b) => a.at - b.at);
    const finisher = `My ${unit.name}`;
    steps.push({ at: game.t, text: `${finisher} destroyed ${target.name}’s town center.${won ? " Mine was the last one standing." : ""}` });
    return { winner: won ? attacker.id : null, title: won ? "How I won" : "How I took your town",
      speaker: `${attacker.commander} · ${attacker.name}`, steps };
  }

  function canRally(c) {
    const defenders = c.soldiers.filter(s => s.hp > 0 && s.mode !== "heal" && s.mode !== "retreat" && dist(s, c) <= 150);
    if (!defenders.length) return fireBonus(c) && c.posts.some(canGarrison);
    const morale = defenders.reduce((sum, s) => sum + s.morale, 0) / defenders.length;
    const organized = defenders.some(s => s.mode === "guard" && s.type === "unique");
    return morale >= (organized ? 50 : 75);
  }

  function damageTownCenter(target, damage, attacker, raid, unit) {
    if (game.over || !hostile(attacker, target)) return;
    target.lastStrike = game.t;
    target.raidedAt[attacker.id] = game.t;
    target.gateHit = target.gateHp > 0;
    if (target.gateHit) {
      target.gateHp = Math.max(0, target.gateHp - damage);
      if (!target.gateHp) {
        onSound?.("boom", target);
        target.breach = { x: target.x, y: target.y + gateOffset, at: game.t, by: attacker.id, unit };
        log(`${attacker.name} breached the gates of ${target.name}.`);
      }
      return;
    }
    target.hp -= damage;
    if (target.hp > 0 && target.hp <= TC_HP * .25 && !target.standUntil && canRally(target)) {
      target.standUntil = game.t + 12;
      for (const s of target.soldiers) {
        s.morale = 100;
        if (s.mode === "heal") continue;
        if (dist(s, target) <= 150) guard(s);
        else recall(s);
      }
      log(`${target.name} rallies for a last stand!`);
      decision(target, "Last stand", "12 seconds of resolve", "Hold the keep! Fire as fast as you can.");
    }
    if (target.hp > 0) return;

    onSound?.("boom", target);
    Object.assign(target, { alive: false, hp: 0, villagers: [], soldiers: [], queue: [], research: null });
    for (const post of target.posts) if (post.hp) damagePost(post, post.hp, attacker);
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
      for (const team of game.colonies) {
        team.ally = null;
        if (team === target || team.truce === target.id) team.truce = null;
        if (team === target || team.offer?.target === target.id || team.offer?.action === "ally") team.offer = null;
      }
    }
    const player = colony(game.player);
    if (survivors.length > 1 && target !== player) return;
    game.over = true;
    game.recap = battleRecap(attacker, target, raid, survivors.length === 1, unit);
  }

  function escortRequest(c) {
    if (game.t < c.shelterUntil) return;
    for (const v of c.villagers) {
      if (!v.site?.remaining || (v.state !== "out" && v.state !== "gather")) continue;
      if (c.contested.has(v.site) || c.threats.some(t => t.mobile && dist(t, v.site) < 155)) return v;
    }
  }

  function damagePost(post, damage, attacker) {
    post.hp = Math.max(0, post.hp - damage);
    if (!post.hp) onSound?.("boom", post);
    if (canGarrison(post)) return;
    const owner = colony(post.owner);
    for (const v of owner.villagers) {
      if (v.order?.post === post) {
        if (v.state === "sheltered") v.escapeUntil = game.t + 1.5;
        assignWorker(v, { action: "shelter", emergency: true });
        v.state = "retreat";
        v.safeAt = game.t + 3;
      } else if (!post.hp && v.work === post) assignWorker(v, null);
    }
    if (post.hp) return;
    updatePostPaths(game, post);
    owner.raidedAt[attacker.id] = game.t;
    post.destroyedAt = game.t;
    log(`${attacker.name} destroyed ${owner.name}’s ${post.tier.name.toLowerCase()}.`);
  }

  function enemyUnit(c, id, includePosts = false) {
    if (!id) return;
    for (const other of game.colonies) {
      if (!hostile(c, other)) continue;
      if (includePosts) {
        const post = other.posts.find(p => p.id === id && p.hp);
        if (post && visible(c, post)) return post;
      }
      const unit = other.soldiers.find(u => u.id === id) ?? other.villagers.find(u => u.id === id);
      if (unit?.hp > 0 && !protectedWorker(unit) && unit.mode !== "heal" && visible(c, unit)) return unit;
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

  function checkMorale(c) {
    const enemies = game.colonies.filter(other => hostile(c, other)).flatMap(other =>
      other.soldiers.filter(s => s.hp > 0 && s.mode !== "heal" && s.mode !== "retreat" && visible(c, s)));
    for (const s of c.soldiers) {
      if (s.hp <= 0 || s.mode === "heal" || s.mode === "retreat") continue;
      const nearby = enemies.filter(e => dist(e, s) <= 95).length;
      const support = nearby && c.soldiers.filter(a => a.hp > 0 && a.mode !== "heal" && a.mode !== "retreat" && dist(a, s) <= 95).length;
      const pressure = Math.max(0, nearby - support);
      const change = pressure ? -Math.min(24, 8 * pressure) : nearby ? 2 : 8;
      s.morale = Math.max(0, Math.min(100, (s.morale ?? 75) + change));
      if (s.morale > 25 || !pressure || s.hp > s.maxHp * .6 || dist(c, s) < 100 || outOfRecruits(c)) continue;
      recall(s);
      if (game.t >= (c.nextRout ?? 0)) {
        c.nextRout = game.t + 15;
        log(`${c.name}’s outnumbered troops are falling back.`);
      }
    }
  }

  function strike(c, enemy, damage) {
    enemy.hp -= damage;
    if (enemy.hp > 0 || !enemy.mode) return;
    for (const s of c.soldiers) {
      if (dist(s, enemy) <= 95) s.morale = Math.min(100, (s.morale ?? 75) + 25);
    }
  }

  function updateSoldier(c, s, dt, patrol) {
    if (s.hp <= 0) return;
    const unit = s.unit ?? c.unit;
    const speed = s.speed ?? c.marchSpeed;
    s.cooldown -= dt;
    s.marching = false;
    if (s.mode === "retreat") {
      if (!step(game, s, c.x, c.y + gateOffset, speed, dt, 0)) return;
      s.morale = 75;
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
        if (moveTo(s, c.x, c.y + gateOffset, speed, dt, 0)) guard(s);
        return;
      }
      if (!moveTo(s, c.x, c.y, speed, dt, 0) || game.t - s.hitAt < 3) return;
      s.healIn -= dt;
      if (s.healIn <= 0) {
        s.healIn += .5;
        s.hp = Math.min(s.maxHp, s.hp + 3);
      }
      return;
    }
    if (s.mode === "move") {
      if (step(game, s, s.post?.x ?? s.gx, s.post?.y ?? s.gy, speed, dt)) s.facing = 0;
      return;
    }

    if (s.mode === "patrol") patrol = s.post;
    let enemy = enemyUnit(c, s.focus, true);
    if (s.mode === "focus" && !enemy) guard(s);
    const town = s.mode === "attack" ? colony(s.targetId) : null;
    const siege = unit.role === "siege";
    if (!siege) enemy ??= nearestEnemy(c, s, town ? Math.max(80, unit.reach) : 140, unit.role);
    if (!enemy) {
      let nearest = Infinity;
      for (const other of game.colonies) {
        if (!hostile(c, other)) continue;
        for (const post of other.posts) {
          const distance = dist(s, post);
          if (post.hp && distance <= post.tier.range && distance <= nearest && visible(c, post)) {
            enemy = post;
            nearest = distance;
          }
        }
      }
    }
    // Rams on a town assault keep pushing through defenders.
    if (siege && !town?.alive) enemy ??= nearestEnemy(c, s, 140, unit.role);
    if (s.mode === "patrol" && enemy && dist(enemy, patrol) > 100) enemy = null;
    if (s.mode === "guard" && enemy && dist(enemy, c) > 170 && (!patrol || dist(enemy, patrol) > 85)) enemy = null;
    if (enemy || town?.alive) {
      const x = enemy ? enemy.x : town.x;
      const y = enemy ? enemy.y : town.y + gateOffset;
      let reach = unit.reach;
      if (enemy?.owner) reach = Math.max(20, reach);
      if (!enemy && reach <= 15) reach = town.gateHp ? 15 : 5;
      if (!step(game, s, x, y, speed, dt, reach)) return;
      s.facing = Math.atan2(x - s.x, y - s.y);
      if (s.cooldown > 0) return;
      const shot = unit.reach > 15 && Math.hypot(x - s.x, y - s.y) > 15;
      const musket = shot && unit === c.unit;
      s.cooldown = musket ? 1.2 : unit.interval;
      if (game.t < c.standUntil && dist(s, c) <= 150) s.cooldown *= .8;
      s.impact = { x, y, at: game.t, shot };
      if (!shot && !siege && enemy?.mode) onSound?.("clash", s);
      if (shot && !reducedMotion.matches) {
        game.arrows.push({ x1: s.x, y1: s.y, height: 17, x2: x, y2: y, life: 0.12, shot: true });
      }
      // Unique troops retain their gate-only bonus. Standard classes specialize against all structures.
      const structureDamage = s.dmg + (unit !== c.unit || (!enemy && town.gateHp) ? unit.gateBonus : 0);
      if (enemy) {
        if (enemy.owner) damagePost(enemy, structureDamage, c);
        else strike(c, enemy, unitDamage(unit.role, enemy, s.dmg + (musket ? 5 : 0)));
        enemy.hitAt = game.t;
      } else damageTownCenter(town, structureDamage, c, s.raid, unit);
      return;
    }

    if (s.mode === "attack") guard(s);
    if (s.mode === "guard" && s.hp < s.maxHp && game.t - s.hitAt >= 3) {
      recall(s);
      return;
    }
    if (step(game, s, patrol?.x ?? s.gx, patrol?.y ?? s.gy, speed, dt, patrol && !s.post ? 28 : 3)) s.facing = 0;
  }


  function fireArrows(c, dt, post) {
    const origin = post ?? c;
    const rally = !post && game.t < c.standUntil && fireBonus(c) ? 1.25 : 1;
    origin.arrowIn -= dt * (1 + fireBonus(c, post) / 100) * rally;
    if (origin.arrowIn > 0) return;
    const { towerDamage, towerRange } = c.defenses[c.age];
    const range = post ? post.tier.range : towerRange;
    const focus = enemyUnit(c, c.towerTarget);
    if (!focus) c.towerTarget = null;
    const enemy = focus && dist(origin, focus) <= range ? focus : nearestEnemy(c, origin, range);
    if (!enemy) {
      origin.arrowIn = 0;
      return;
    }
    origin.arrowIn += post ? ARCHERY.interval : 1.1;
    const damage = post ? post.tier.damage : towerDamage;
    strike(c, enemy, enemy.type === "siege" ? Math.ceil(damage / 4) : damage);
    enemy.hitAt = game.t;
    const x1 = post ? origin.x : c.x + (enemy.x < c.x ? -83 : 83) * buildingScale;
    const y1 = post ? origin.y : c.y + (enemy.y < c.y ? -28 * buildingScale : gateOffset);
    game.arrows.push({ x1, y1, height: post ? 37 : (29 + c.age * 5) * buildingScale,
      target: enemy, life: reducedMotion.matches ? .2 : arrowFlight + arrowFade });
  }

  function updateCombat(c, dt) {
    if (game.t >= (c.nextMorale ?? 0) && game.t >= c.standUntil) {
      c.nextMorale = game.t + 1;
      if (c.soldiers.length) checkMorale(c);
    }
    // One guard contests the harvest. Raids and home defense take priority.
    const worker = escortRequest(c);
    const guards = worker && c.soldiers.filter(s => s.mode === "guard" && s.hp > 0 && s.type !== "siege");
    const escort = worker && (guards.find(s => s.id === c.escort?.soldier) ?? guards.sort((a, b) => dist(a, worker) - dist(b, worker))[0]);
    c.escort = worker ? { worker: worker.id, site: worker.site.id, soldier: escort?.id } : null;
    c.soldiers.forEach(s => updateSoldier(c, s, dt, s === escort ? worker : null));
    fireArrows(c, dt);
    for (const post of c.posts) if (post.hp && !post.buildLeft) fireArrows(c, dt, post);
  }
  return { addSoldier, updateCombat, enemyUnit, guard, recall, dispatch };
}
