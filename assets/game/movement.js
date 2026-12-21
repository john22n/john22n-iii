import { H, W, dist } from "./rules.js";

export function updatePostPaths(game, post) {
  const { x, y } = post;
  const footprint = { left: x - 17, right: x + 17, top: y - 15, bottom: y + 15, postId: post.id };
  for (const key of ['plots', 'troopPlots']) {
    game[key] = post.hp ? [...game[key], footprint] : game[key].filter(p => p.postId !== post.id);
  }
}

// Moves a unit toward a point and reports whether it is within reach.
export function step(game, unit, x, y, speed, dt, reach = 3) {
  if (dist(unit, { x, y }) <= reach) return true;
  const plots = game.troopPlots;
  // A tower's center is blocked. Approach its near face, not its interior.
  const target = plots.find(p => p.postId && x > p.left && x < p.right && y > p.top && y < p.bottom);
  if (target) {
    if (Math.abs(unit.x - x) > Math.abs(unit.y - y)) x = unit.x < x ? target.left : target.right;
    else y = unit.y < y ? target.top : target.bottom;
    reach = 0;
  }
  return followRoute(plots, unit, x, y, speed, dt, reach);
}

function followRoute(plots, unit, x, y, speed, dt, reach) {
  unit.path = planRoute(plots, unit, x, y);
  unit.pathPlots = plots;
  const next = unit.path.at(-1);
  if (!next) return false;
  const last = unit.path.length === 1;
  if (!moveTo(unit.guide ?? unit, next.x, next.y, speed, dt, last ? reach : 0)) return false;
  unit.path.pop();
  return last;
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

function route(obstacles, start, goal) {
  // A newly placed tower can cover a passing unit. Exit through the closest
  // edge before following the rest of the route around the structure.
  const tower = obstacles.find(p => p.postId && start.x > p.left && start.x < p.right && start.y > p.top && start.y < p.bottom);
  if (tower) {
    const exit = [{ x: tower.left, y: start.y }, { x: tower.right, y: start.y },
      { x: start.x, y: tower.top }, { x: start.x, y: tower.bottom }]
      .sort((a, b) => dist(a, start) - dist(b, start))[0];
    return [...planRoute(obstacles, exit, goal.x, goal.y), exit];
  }
  const pending = obstacles.flatMap(({ left, right, top, bottom }) =>
    [left, right].flatMap(x => [top, bottom].map(y => ({ x, y, cost: Infinity }))))
    .filter(p => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H);
  pending.push(goal);
  let current = { x: start.x, y: start.y, cost: 0 };
  while (current !== goal) {
    for (const next of pending) {
      const cost = current.cost + dist(current, next);
      if (cost < next.cost && clearPath(obstacles, current, next)) {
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

// Replacing the footprint list invalidates cached detours and ongoing trips.
const detours = new WeakMap();
export function planRoute(plots, v, x, y) {
  if (v.pathPlots === plots && v.path?.length && v.path[0].x === x && v.path[0].y === y) return v.path;
  const start = v.guide ?? v;
  if (clearPath(plots, start, { x, y })) return [{ x, y }];
  if (!detours.has(plots)) detours.set(plots, new Map());
  const cache = detours.get(plots);
  const key = `${start.x},${start.y}:${x},${y}`;
  if (!cache.has(key)) {
    if (cache.size >= 4096) cache.clear();
    cache.set(key, route(plots, start, { x, y, cost: Infinity }));
  }
  return cache.get(key).slice();
}

export function walk({ plots }, v, x, y, dt, speed = 55) {
  // Keep progress along the route independent of sidesteps in a crowd.
  const guide = v.guide;
  const reached = followRoute(plots, v, x, y, speed, dt, 0);
  v.left = guide.left;
  v.stride = guide.stride;
  return reached;
}

const workerSpace = 15;

function sidestep(plots, v, dx, dy) {
  const x = v.x + dx, y = v.y + dy;
  if (Math.hypot(x - v.guide.x, y - v.guide.y) > 24) return;
  if (clearPath(plots, v, { x, y }) && clearPath(plots, v.guide, { x, y })) {
    v.x = x;
    v.y = y;
  }
}

export function spaceVillagers(game, dt) {
  const { plots } = game;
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
        sidestep(plots, a, nx * push - ny * turn, ny * push + nx * turn);
        sidestep(plots, b, -nx * push + ny * turn, -ny * push - nx * turn);
      }
    }
    if (!crowded) break;
  }
}
