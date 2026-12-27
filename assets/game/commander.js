import { hostile } from './rules.js';
import { orderLabel } from './orders.js';

// Skills pick from the same legal orders as the model. Only the acting team's
// scouting report can trigger them, never the spectator's full map.
const skills = {
  jpm(team, rivals, options) {
    const recall = orderLabel(options, 'recall', o => !o.units);
    if (team.defending && recall) return ['Rally the retainers', recall];
    const repair = orderLabel(options, 'repair');
    if (repair && !team.repairing) return ['Gate engineers', repair];
    if (team.defending || team.raidTarget) return;
    const worker = orderLabel(options, 'villager');
    if (team.villagers < 5 && worker) return ['Estate growth', worker];
    const spear = orderLabel(options, 'soldier', o => o.type === 'spear');
    if (team.plan.type === 'spear' && spear &&
        rivals.some(c => c.troops.some(s => s.type === 'cavalry' || (s.type === 'unique' && c.id === 'koxa')))) {
      return ['Spear screen', spear];
    }
  },
  koxa(team, rivals, options) {
    if (team.defending) return;
    const breach = orderLabel(options, 'attack', o => rivals.some(c => c.id === o.target && c.inSight && c.gateHp === 0));
    if (breach && team.guards >= 2) return ['Breach charge', breach];
    const push = orderLabel(options, 'attack', o => rivals.some(c => c.id === o.target && c.inSight && c.gateHp > 0 && c.gateHp <= 90)
      && team.troops.some(s => s.type === 'siege' && o.units?.includes(s.id))
      && team.troops.filter(s => s.type !== 'siege' && s.mode === 'guard' && o.units?.includes(s.id)).length >= 2);
    if (push) return ['Press the siege', push];
    const ram = orderLabel(options, 'soldier', o => o.type === 'siege');
    if (team.guards >= 2 && !team.troops.some(s => s.type === 'siege') && ram) {
      return ['Escorted ram', ram];
    }
  },
  bbs(team, rivals, options) {
    const volley = orderLabel(options, 'tower');
    if (volley) return ['Concentrated volley', volley];
    const retreat = orderLabel(options, 'recall', o => o.units?.length && o.units.every(id =>
      team.troops.some(s => s.id === id && s.hp < s.maxHp / 2)));
    if (retreat) return ['Fighting withdrawal', retreat];
    const reinforce = orderLabel(options, 'garrison', o => team.posts.some(p => p.id === o.postId &&
      rivals.some(c => c.troops.some(s => Math.hypot(s.x - p.x, s.y - p.y) <= p.range))));
    if (reinforce && team.workers.filter(v => v.order === 'auto' && !v.workSite).length > 2) return ['Muster militia', reinforce];
    const raid = orderLabel(options, 'attack', o => o.units.some(id => team.troops.some(s => s.id === id && s.mode === 'guard')) &&
      team.troops.some(s => s.mode === 'guard' && !o.units.includes(s.id)) && rivals.some(c => c.id === o.target && c.inSight && !c.guards));
    if (raid) return ['Flanking raid', raid];
  },
};

export function leaderSkill(team, rivals, options) {
  const [skill, move] = skills[team.id](team, rivals, options) ?? [];
  if (skill) return { skill, move, order: options.get(move), choice: 'skill' };
}

export function createCommander(id, orders, decide) {
  let saving = false;
  let nextAllocation = 0;
  const history = [];
  return {
    id,
    async plan(state) {
      if (state.viewpoint !== id) throw new Error(`Expected ${id}'s scouting report`);
      const team = state.colonies.find(c => c.id === id);
      if (!team.hp || team.controller !== 'agent') return;
      const rivals = state.colonies.filter(c => hostile(team, c));
      const options = orders(state, team, saving, rivals);
      // Allow workers to finish their trips before changing the whole economy again.
      if (state.seconds < nextAllocation) {
        for (const [label, order] of options) if (order.action === 'allocate') options.delete(label);
      }
      if (!options.size) return;
      const preferred = leaderSkill(team, rivals, options);
      if (preferred) return preferred;
      const choices = [...options.keys()];
      if (choices.length === 1) return { move: choices[0], order: options.get(choices[0]), choice: 'forced' };
      const move = await decide(state, team, choices, history.join(', '), rivals, options);
      if (move == null) return;
      return { move, order: options.get(move), choice: 'model' };
    },
    remember(turn, seconds) {
      if (turn.order.action === 'save') saving = true;
      if (turn.order.action === 'allocate') nextAllocation = seconds + 60;
      history.push(`${seconds}s ${turn.move}`);
      if (history.length > 5) history.shift();
    },
  };
}

// Only autonomous commanders couple betrayal with a march. A human can break a pact alone.
export function executeTurn(id, turn, send) {
  if (turn.order.action === 'wait') return;
  const error = send({ colony: id, ...turn.order });
  if (error || turn.order.action !== 'betray') return error;
  return send({ colony: id, action: 'attack', target: turn.order.target });
}
