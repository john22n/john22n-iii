import { COLONIES, TC_HP, defenses } from "./rules.js";

export const SCOUT_RANGE = 230;
const within = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;

export function sightSources(c) {
  const sources = [{ x: c.x, y: c.y, radius: 185 }];
  for (const p of c.posts) if (p.hp && !p.buildLeft) sources.push({ x: p.x, y: p.y, radius: 175 });
  for (const s of c.soldiers) if (s.hp > 0 && s.mode !== "heal") sources.push({ x: s.x, y: s.y, radius: s.type === "scout" ? SCOUT_RANGE : 140 });
  for (const v of c.villagers) if (v.hp > 0 && v.state !== "sheltered") sources.push({ x: v.x, y: v.y, radius: 76 });
  return sources;
}

export function visible(c, point) {
  if (!c.alive || point.state === "sheltered" || point.mode === "heal") return false;
  const concealed = point.cover;
  if (within(c, point, concealed ? 55 : 185)) return true;
  for (const p of c.posts) if (p.hp && !p.buildLeft && within(p, point, concealed ? 55 : 175)) return true;
  for (const s of c.soldiers) {
    if (s.hp <= 0 || s.mode === "heal") continue;
    const scout = s.type === "scout";
    if (within(s, point, concealed ? (scout ? 120 : 55) : (scout ? SCOUT_RANGE : 140))) return true;
  }
  return c.villagers.some(v => v.hp > 0 && v.state !== "sheltered" && within(v, point, concealed ? 55 : 76));
}

// Capitals and resource locations are on the starting map. Only sightings update their condition.
export function observe(game) {
  const trees = game.deposits.wood.filter(t => t.remaining);
  for (const c of game.colonies) {
    for (const s of c.soldiers) s.cover = trees.some(tree => within(tree, s, 23));
  }
  for (const c of game.colonies) {
    if (!c.alive) continue;
    const intel = c.intel ??= { towns: {}, troops: new Map(), deposits: {} };
    for (const other of game.colonies) {
      if (other === c || !other.alive) continue;
      if (visible(c, other)) {
        const { age, hp, gateHp, spots } = other;
        intel.towns[other.id] = { age, hp, gateHp, spots: [...spots], intelAt: game.t };
      }
      for (const s of other.soldiers) if (s.hp > 0 && visible(c, s)) {
        intel.troops.set(s.id, { id: s.id, owner: other.id, color: other.color, type: s.type, role: s.unit?.role ?? other.unit.role, x: s.x, y: s.y, at: game.t });
      }
    }
    c.tracks = [];
    for (const [id, track] of intel.troops) {
      if (track.at === game.t) continue;
      if (game.t - track.at > 25 || visible(c, track)) intel.troops.delete(id);
      else c.tracks.push(track);
    }
    for (const [kind, nodes] of Object.entries(game.deposits)) {
      const known = intel.deposits[kind] ??= nodes.map(n => ({ ...n, remaining: n.capacity }));
      nodes.forEach((n, i) => {
        if (n.remaining !== known[i].remaining && visible(c, n)) known[i] = { ...n };
      });
    }
  }
}

export function report(viewer, other) {
  if (viewer === other) return viewer;
  const base = COLONIES.find(c => c.id === other.id);
  const { alive, ally, truce, betrayedBy, offer } = other;
  const town = viewer.intel.towns[other.id];
  const inSight = visible(viewer, other);
  return {
    ...base, alive, ally, truce, betrayedBy, offer: offer?.target === viewer.id ? offer : null,
    inSight, intelAt: town?.intelAt ?? null,
    age: inSight ? other.age : town?.age ?? 0, spots: inSight ? other.spots : town?.spots ?? base.spots,
    hp: !alive ? 0 : inSight ? other.hp : town?.hp ?? TC_HP,
    gateHp: !alive ? 0 : inSight ? other.gateHp : town?.gateHp ?? defenses[0].maxGateHp,
    lastStrike: inSight ? other.lastStrike : undefined, gateHit: inSight && other.gateHit,
    posts: other.posts.filter(p => visible(viewer, p)),
    soldiers: other.soldiers.filter(s => s.hp > 0 && visible(viewer, s)),
    villagers: other.villagers.filter(v => v.hp > 0 && visible(viewer, v)),
  };
}

export function perspective(game, viewer) {
  if (!viewer || !game.started || game.over) return game;
  return { ...game, viewer, colonies: game.colonies.map(c => report(viewer, c)), deposits: viewer.intel.deposits,
    cuts: game.cuts.filter(t => visible(viewer, t)), fallen: game.fallen.filter(f => visible(viewer, f.unit)),
    blasts: game.blasts.filter(b => visible(viewer, b)),
    arrows: game.arrows.filter(a => visible(viewer, { x: a.x1, y: a.y1 })),
    wagons: game.wagons.filter(w => w.from === viewer || w.to === viewer || visible(viewer, w.guide)) };
}
