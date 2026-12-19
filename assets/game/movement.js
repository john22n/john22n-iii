import { buildingScale, dist, gateOffset, plots, wallWidth } from "./rules.js";

// Moves a unit toward a point and reports whether it is within reach.
export function step(game, unit, x, y, speed, dt, reach = 3) {
  // Units travel between the gates and the fields. Round the next corner
  // whenever a wall separates the unit from its destination.
  let detour = false;
  for (const c of game.colonies) {
    if (!c.alive) continue;
    const left = c.x - wallWidth / 2, right = c.x + wallWidth / 2;
    const top = c.y - 28 * buildingScale, bottom = c.y + gateOffset;
    if (Math.max(unit.x, x) <= left || Math.min(unit.x, x) >= right ||
        Math.max(unit.y, y) <= top || Math.min(unit.y, y) >= bottom) continue;
    const sideX = unit.x <= left ? left : unit.x >= right ? right : null;
    const sideY = unit.y <= top ? top : unit.y >= bottom ? bottom : null;
    if (sideX !== null && (sideY === null || y <= top || y >= bottom)) {
      x = sideX;
      y = y <= top || (y < bottom && unit.y + y < top + bottom) ? top : bottom;
    } else {
      x = x <= left || (x < right && unit.x + x < 2 * c.x) ? left : right;
      y = sideY;
    }
    detour = true;
    reach = 0;
    break;
  }
  return moveTo(unit, x, y, speed, dt, reach) && !detour;
}

export function moveTo(unit, x, y, speed, dt, reach) {
  const dx = x - unit.x;
  const dy = y - unit.y;
  const d = Math.hypot(dx, dy);
  if (d <= reach) return true;
  const move = Math.min(d - reach, speed * dt);
  unit.left = dx < 0;
  if (unit.maxHp) {
    unit.facing = Math.atan2(dx, dy);
    unit.marching = true;
  }
  unit.stride = (unit.stride || 0) + move;
  unit.x += (dx / d) * move;
  unit.y += (dy / d) * move;
  if (move === d) Object.assign(unit, { x, y });
  return reach ? d - move <= reach + 0.01 : move === d;
}

// A segment crosses a footprint only when its horizontal and vertical
// intervals overlap inside the rectangle. Walking along an edge is safe.
export function clearPath(obstacles, a, b) {
  return !obstacles.some(({ left, right, top, bottom }) => {
    if (Math.max(a.x, b.x) <= left || Math.min(a.x, b.x) >= right ||
        Math.max(a.y, b.y) <= top || Math.min(a.y, b.y) >= bottom) return false;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (!dx || !dy) return true;
    const x1 = (left - a.x) / dx, x2 = (right - a.x) / dx;
    const y1 = (top - a.y) / dy, y2 = (bottom - a.y) / dy;
    return Math.max(Math.min(x1, x2), Math.min(y1, y2)) < Math.min(Math.max(x1, x2), Math.max(y1, y2));
  });
}

function workerRoute(start, goal) {
  if (clearPath(plots, start, goal)) return [goal];
  // Distant harvests can cross another town's walls and upgrade plots.
  const pending = plots.flatMap(({ left, right, top, bottom }) =>
    [left, right].flatMap(x => [top, bottom].map(y => ({ x, y, cost: Infinity }))));
  pending.push(goal);
  let current = { x: start.x, y: start.y, cost: 0 };
  while (current !== goal) {
    for (const next of pending) {
      const cost = current.cost + dist(current, next);
      if (cost < next.cost && clearPath(plots, current, next)) {
        next.cost = cost;
        next.previous = current;
      }
    }
    pending.sort((a, b) => b.cost - a.cost);
    current = pending.pop();
  }
  const path = [];
  for (let p = goal; p.previous; p = p.previous) path.push(p);
  return path;
}

export function walk(v, x, y, dt, speed = 55) {
  // Keep progress along the route independent of sidesteps in a crowd.
  const guide = v.guide;
  if (v.path?.[0]?.x !== x || v.path[0].y !== y) {
    v.path = workerRoute(guide, { x, y, cost: Infinity });
  }
  const next = v.path.at(-1);
  const reached = moveTo(guide, next.x, next.y, speed, dt, 0);
  v.left = guide.left;
  v.stride = guide.stride;
  if (!reached) return false;
  v.path.pop();
  return !v.path.length;
}

const workerSpace = 15;

function sidestep(v, dx, dy) {
  const x = v.x + dx, y = v.y + dy;
  if (Math.hypot(x - v.guide.x, y - v.guide.y) > 24) return;
  if (clearPath(plots, v, { x, y }) && clearPath(plots, v.guide, { x, y })) {
    v.x = x;
    v.y = y;
  }
}

export function spaceVillagers(game, dt) {
  const workers = game.colonies.flatMap(c => c.villagers.filter(v => v.hp > 0 && v.state !== "sheltered"));
  for (const v of workers) {
    const dx = v.guide.x - v.x, dy = v.guide.y - v.y;
    // Retrace the offset to the previous waypoint before rounding a corner.
    if (!clearPath(plots, v, v.guide)) {
      v.x = v.guide.x - v.dx;
      v.y = v.guide.y - v.dy;
      continue;
    }
    const follow = Math.min(1, 80 * dt / (Math.hypot(dx, dy) || 1));
    v.x += dx * follow;
    v.y += dy * follow;
  }
  for (let pass = 0; pass < 3; pass++) {
    let crowded = false;
    for (let i = 0; i < workers.length; i++) {
      const a = workers[i];
      for (let j = 0; j < i; j++) {
        const b = workers[j], dx = a.x - b.x, dy = a.y - b.y;
        if (dx * dx + dy * dy >= workerSpace * workerSpace) continue;
        crowded = true;
        const d = Math.hypot(dx, dy);
        const nx = d ? dx / d : 1, ny = d ? dy / d : 0;
        const push = (workerSpace - d) / 2;
        // A head-on pair needs a sideways component to pass, even on a straight road.
        const closing = (a.dx - b.dx) * nx + (a.dy - b.dy) * ny < 0;
        const turn = !pass && closing ? 35 * dt : 0;
        sidestep(a, nx * push - ny * turn, ny * push + nx * turn);
        sidestep(b, -nx * push + ny * turn, -ny * push - nx * turn);
      }
    }
    if (!crowded) break;
  }
}
