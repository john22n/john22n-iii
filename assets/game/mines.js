import { H, W, afford, dist, gateOffset, hostile } from './rules.js';
import { clearPath } from './movement.js';
import { visible } from './vision.js';

export const MINE = { cost: { wood: 20, gold: 10 }, delay: 3, trigger: 36, radius: 36, damage: 36 };

export const hasMineReserves = team => team.wood >= 60 && team.gold >= 50;

export function mineSite(game, c, point) {
  const { x, y } = point;
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= W && y >= 0 && y <= H
    && visible(c, point) && clearPath(game.plots, point, point)
    && !c.mines.some(m => dist(m, point) < MINE.radius)
    && !game.colonies.some(team => team.posts.some(p => p.hp && dist(p, point) < 20))
    && !Object.values(game.deposits).some(nodes => nodes.some(n => n.remaining && dist(n, point) < 10));
}

// Cover the gate from the direction of a spotted raid, otherwise the nearest crossing.
export function defensiveMine(game, c) {
  if (!c.alive || !c.age || c.mines.length >= 2 || game.t < c.nextMine || !afford(c, MINE.cost)) return null;
  const gate = { x: c.x, y: c.y + gateOffset };
  const incoming = game.colonies.filter(other => hostile(c, other)).flatMap(other => other.soldiers)
    .find(s => s.targetId === c.id && visible(c, s));
  const target = incoming ?? game.bridges.reduce((a, b) => dist(a, gate) < dist(b, gate) ? a : b);
  const angle = Math.atan2(target.y - gate.y, target.x - gate.x);
  for (const turn of [0, .5, -.5, 1, -1, 1.5, -1.5, Math.PI]) {
    for (const radius of [65, 108]) {
      const point = { x: Math.round(gate.x + radius * Math.cos(angle + turn)), y: Math.round(gate.y + radius * Math.sin(angle + turn)) };
      if (mineSite(game, c, point)) return point;
    }
  }
  return null;
}

export function updateMines(game, log, onSound) {
  game.blasts = game.blasts.filter(b => game.t - b.at < .85);
  for (const owner of game.colonies) {
    if (!owner.mines.length) continue;
    if (!owner.alive) { owner.mines.length = 0; continue; }
    const enemies = game.colonies.filter(c => hostile(owner, c)).flatMap(c => [...c.soldiers, ...c.villagers])
      .filter(u => u.mode !== 'heal' && u.state !== 'sheltered');
    owner.mines = owner.mines.filter(m => {
      if (game.t < m.armedAt || !enemies.some(u => u.hp > 0 && dist(u, m) <= MINE.trigger)) return true;
      for (const u of enemies) if (u.hp > 0 && dist(u, m) <= MINE.radius) u.hp -= MINE.damage;
      game.blasts.push({ x: m.x, y: m.y, at: game.t });
      onSound?.('boom', m);
      log(`${owner.name}’s mine exploded.`);
      return false;
    });
  }
}
