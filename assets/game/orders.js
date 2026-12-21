import { priorities } from './workforce.js';
import { COLONIES, H, W } from './rules.js';
import { hasMineReserves } from './mines.js';

// Model-facing phrases may change without changing the action they represent.
export function orderLabel(options, action, matches = () => true) {
  for (const [label, order] of options) if (order.action === action && matches(order)) return label;
}

// Bind short model choices to the unit IDs and coordinates in this snapshot.
export function orders(state, team, saving, rivals, managesAges = true) {
  const choices = new Map();
  const add = (label, action = label, params = {}) => choices.set(label, { action, ...params });
  const guards = team.troops.filter(s => s.mode === 'guard').sort((a, b) => b.hp - a.hp);
  const workers = team.workers.filter(v => v.order === 'auto' && !v.workSite);
  const assigned = team.workers.filter(v => v.order !== 'auto' && !v.emergency && !v.workSite);
  const ids = units => units.map(u => u.id);
  const afford = cost => Object.entries(cost).every(([key, amount]) => team[key] >= amount);
  const early = team.age === 'Dark Age';
  if (team.mineSite && (!managesAges || team.plan.production !== 'age') && hasMineReserves(team)) add('lay mine', 'mine', team.mineSite);
  if (team.postSite && workers.length && afford(state.costs.archery)) {
    add('archery post', 'archery', team.postSite);
  }
  if (team.nextAgeCost && !team.advancingSeconds && afford(team.nextAgeCost)) {
    for (const p of team.plots.filter(p => !p.building)) add(`age ${p.plot}`, 'age', { plot: p.plot });
    // Until Feudal Age the commander cannot recruit a single defender.
    if (early && managesAges && !team.defending) return choices;
  }
  if (!team.queue.length) {
    if (team.villagers < (early ? 6 : 10) && afford(state.costs.villager) && !(early && saving)) {
      add('villager');
      if (early && !team.advancingSeconds && !afford(team.nextAgeCost)) add('save');
    }
    if (!early && team.soldiers < 16 && afford(state.costs.soldier)) {
      for (const type of ['unique', 'infantry', 'spear', 'archer', 'cavalry', 'scout', 'siege']) add(`train ${type}`, 'soldier', { type });
    }
  }
  for (const post of team.posts) {
    const crew = assigned.filter(v => v.postId === post.id);
    if (crew.length) add(`empty ${post.id}`, 'auto', { units: ids(crew) });
    if (!post.freeSlots || !workers.length) continue;
    const distance = v => Math.hypot(v.x - post.x, v.y - post.y);
    const nearest = [...workers].sort((a, b) => distance(a) - distance(b))[0];
    add(`reinforce ${post.id}`, 'garrison', { postId: post.id, units: [nearest.id] });
  }
  if (team.defending) {
    const exposed = team.workers.filter(v => !['sheltered', 'retreat'].includes(v.state) && v.order !== 'shelter');
    if (exposed.length) add('shelter', 'shelter', { units: ids(exposed) });
  } else {
    const done = assigned.filter(v => v.order === 'shelter' || (v.order === 'repair' && team.gateHp === team.maxGateHp)
      || (v.resource && team[v.resource] >= 200));
    if (done.length) add('auto', 'auto', { units: ids(done) });
    if (workers.length && team.gateHp < team.maxGateHp && !assigned.some(v => v.order === 'repair')) {
      add('repair', 'repair', { units: ids(workers.slice(0, 2)) });
    }
    if (workers.length > 2) for (const [name, allocation] of Object.entries(priorities)) {
      if (Object.keys(allocation).some(k => allocation[k] !== team.allocation[k])) add(name, 'allocate', { allocation });
    }
    if (workers.length > 2 && !assigned.some(v => v.resource)) {
      for (const resource of ['food', 'wood', 'gold']) {
        const worker = workers.find(v => v.task !== resource && !v.carry);
        if (worker && team[resource] < 100 && state.remaining[resource]) add(`gather ${resource}`, 'gather', { resource, units: [worker.id] });
      }
    }
  }
  const posted = team.troops.filter(s => s.mode === 'move' || s.mode === 'patrol');
  const deployed = team.troops.filter(s => ['move', 'patrol', 'attack', 'focus'].includes(s.mode));
  const wounded = deployed.filter(s => s.hp < s.maxHp / 2);
  if (team.recall || (team.defending && deployed.length)) add('recall');
  else if (wounded.length) add('retreat to heal', 'recall', { units: ids(wounded) });
  else if (posted.length) add('regroup', 'recall', { units: ids(posted) });
  const bank = team.x < W / 2 || (team.x === W / 2 && rivals[0]?.x < team.x) ? 3 : 4;
  const site = state.sites.find(s => s.id === `${team.food < 100 ? 'food' : 'gold'}-${bank}`)
    ?? state.sites.find(s => s.id === `food-${bank}` || s.id === `gold-${bank}`);
  if (site && guards.length >= 2 && !posted.length && !team.defending) {
    add('stage', 'move', { units: [guards[0].id], x: site.x, y: site.y });
  }
  if (state.phase === 'war') {
    const scout = guards.find(s => s.type === 'scout');
    if (scout) for (const rival of rivals) {
      if (!rival.inSight) add(`scout ${rival.id}`, 'move', { units: [scout.id], x: rival.x, y: rival.y + (rival.y > H / 2 ? -125 : 170) });
    }
    const nearby = rivals.flatMap(c => c.troops).filter(s => s.mode !== 'heal' && Math.hypot(s.x - team.x, s.y - team.y) <= team.towerRange)
      .sort((a, b) => a.hp - b.hp)[0];
    if (nearby && team.towerTarget !== nearby.id) add('tower', 'tower', { focus: nearby.id });
    if (nearby && guards.length) add('focus', 'focus', { focus: nearby.id, units: [guards[0].id] });
    if (guards.length >= 3 && !team.defending && !team.troops.some(s => s.mode === 'patrol')) {
      if (site) add('patrol', 'patrol', { units: [guards.at(-1).id], x: site.x, y: site.y });
      for (const bridge of state.bridges) {
        add(`guard bridge ${bridge.x},${bridge.y}`, 'patrol', { units: [guards.at(-1).id], x: bridge.x, y: bridge.y });
      }
    }
    const army = [...guards, ...posted];
    if (army.length && !team.defending) for (const rival of rivals) {
      add(`attack ${rival.id}`, 'attack', { target: rival.id, units: ids(army) });
      for (const post of rival.posts) add(`destroy ${post.id}`, 'focus', { focus: post.id, units: ids(army) });
      if (guards.length > 2) add(`raid ${rival.id}`, 'attack', { target: rival.id, units: ids([...guards.slice(0, -1), ...posted]) });
    }
  }
  const move = team.diplomaticMove;
  if (move && COLONIES.some(c => c.id === move.target)) {
    const terms = move.give ? ` ${move.give} for ${move.want}` : '';
    add(`${move.action} ${move.target}${terms}`, move.action, move);
  }
  if (team.offer) add('withdraw', 'withdraw', { target: team.offer });
  if (choices.size && !team.recall && !team.raidTarget && !early && !team.defending) add('wait');
  return choices;
}
