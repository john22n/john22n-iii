import { SOLDIER, W, WEIGHT, dist, freeSlots, gatePath, hostile } from "./rules.js";
import { planRoute } from "./movement.js";
import { visible } from "./vision.js";

export const priorities = {
  Growth: { food: 60, wood: 25, gold: 15 },
  Fortify: { food: 30, wood: 55, gold: 15 },
  Recruit: { food: 50, wood: 10, gold: 40 },
};

export function workforce(c, priority) {
  if (c.allocation) return c.allocation;
  const weights = c.age && (c.soldiers.length || c.plan?.production === "soldier")
    ? { food: c.food < SOLDIER.food ? 4 : 2, gold: c.gold < SOLDIER.gold ? 3 : 1, wood: c.age < 3 && c.wood < 200 ? 1 : .1 }
    : { ...WEIGHT };
  if (priority) weights[priority] *= 3;
  const total = weights.food + weights.wood + weights.gold;
  const food = Math.round(100 * weights.food / total), wood = Math.round(100 * weights.wood / total);
  return { food, wood, gold: 100 - food - wood };
}

// Keep discovered towers on the danger map until a worker or scout verifies their loss.
export function survey(game, c) {
  const threats = [];
  const contested = new Set();
  for (const other of game.colonies) {
    if (!hostile(c, other)) continue;
    const age = c.intel.towns[other.id]?.age ?? 0;
    threats.push({ x: other.x, y: other.y, radius: other.defenses[age].towerRange });
    for (const p of other.posts) {
      if (visible(c, p)) {
        if (p.hp && !p.buildLeft) c.knownTowers.set(p.id, { x: p.x, y: p.y, radius: p.tier.range });
        else c.knownTowers.delete(p.id);
      }
      const known = c.knownTowers.get(p.id);
      if (known) threats.push(known);
    }
    for (const s of other.soldiers) if (s.hp > 0 && visible(c, s)) {
      threats.push({ x: s.x, y: s.y, radius: Math.max(72, (s.unit ?? other.unit).reach + 12), mobile: true });
    }
    for (const v of other.villagers) if (v.site && visible(c, v)) contested.add(v.site);
  }
  c.threats = threats;
  c.contested = contested;
  // A prolonged blockade can prompt a sortie, but never ends the match.
  const gate = { x: c.x, y: c.y + gatePath };
  const blocked = c.ai && ["food", "gold"].some(kind => c[kind] < SOLDIER[kind]
    && !c.villagers.some(v => v.task === kind && v.carry)
    && !chooseSite(game, c, gate, kind));
  c.blockedSince = blocked ? c.blockedSince ?? game.t : null;
  c.blockaded = blocked && game.t - c.blockedSince >= 30;
}

export function unsafe(c, point, margin = 0) {
  return c.threats.some(t => dist(point, t) < t.radius + margin);
}

function dangerousSegment(c, start, end, evacuating) {
  const dx = end.x - start.x, dy = end.y - start.y;
  return c.threats.some(t => {
    const f = Math.max(0, Math.min(1, ((t.x - start.x) * dx + (t.y - start.y) * dy) / (dx*dx + dy*dy || 1)));
    // Fleeing workers may start in range if each step takes them farther away.
    if (evacuating && f === 0) return false;
    return (start.x + f*dx - t.x) ** 2 + (start.y + f*dy - t.y) ** 2 < t.radius ** 2;
  });
}

export function dangerousTrip(game, c, v, end, evacuating = false) {
  const path = planRoute(game.plots, v, end.x, end.y);
  let start = v.guide ?? v;
  for (let i = path.length - 1; i >= 0; i--) {
    if (dangerousSegment(c, start, path[i], evacuating)) return true;
    start = path[i];
  }
  return !path.length;
}

export function harvestPoint(v, site, kind) {
  const { x, y } = site;
  if (kind === "food") return { x: x + v.ox, y: y + v.oy };
  return { x: x + (x < 32 ? 20 : x > W - 32 || v.ox < 0 ? -20 : 20), y: y + 5 + v.oy * .4 };
}

export function buildPoint(c, tower) {
  return { x: tower.x + (tower.x < c.x ? 17 : -17), y: tower.y + 8 };
}

export function chooseSite(game, c, v, kind) {
  const gate = { x: c.x + (v.ox ?? 0), y: c.y + gatePath };
  let best, score = Infinity;
  for (const site of c.routes[kind]) {
    if (!site.remaining) continue;
    const home = dist(gate, site);
    if (home > score) break;
    const travel = home + dist(v, site);
    if (travel >= score || unsafe(c, site, 20)) continue;
    const point = v.guide ? harvestPoint(v, site, kind) : site;
    if (dangerousTrip(game, c, v, point) || dangerousTrip(game, c, point, gate)) continue;
    const demand = c.villagers.filter(w => w !== v && w.site === site && w.state !== "home").length;
    const cost = travel + (c.contested.has(site) ? 60 : 0) + (site.remaining <= demand * 10 ? 80 : 0);
    if (cost < score) { best = site; score = cost; }
  }
  return best;
}

export function refuge(game, c, v, evacuating = false) {
  const gate = { x: c.x, y: c.y + gatePath };
  let nearest = evacuating ? Infinity : dist(gate, v), choice;
  for (const post of c.posts) {
    if (!freeSlots(c, post) || dist(v, post) >= nearest) continue;
    if (evacuating && unsafe(c, post, 20) || dangerousTrip(game, c, v, buildPoint(c, post), true)) continue;
    nearest = dist(v, post);
    choice = post;
  }
  return choice;
}
