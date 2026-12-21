import { AGES, TRUCE, UNIT_TYPES, costText, hostile } from './rules.js';
import { LOT } from './diplomacy.js';
import { orders, orderLabel } from './orders.js';

// Only these jobs can spend supplies without a player's approval.
const jobs = new Map([
  ['villager', 'workers'], ['soldier', 'army'], ['age', 'research'],
  ['repair', 'defense'], ['archery', 'defense'], ['mine', 'defense'], ['tower', 'defense'],
]);

export function council(state, delegated) {
  const team = state.colonies.find(c => c.id === state.player);
  const rivals = state.colonies.filter(c => hostile(team, c));
  const managesAges = delegated.has('research');
  const choices = orders(state, team, false, rivals, managesAges);
  const advice = [];
  let automatic;
  function propose(action, title, reason, cost, matches) {
    const order = choices.get(orderLabel(choices, action, matches));
    if (!order) return;
    const move = { order: { ...order, colony: team.id }, title, reason, cost: cost && costText(cost) };
    const job = jobs.get(order.action);
    if (job && delegated.has(job)) automatic ??= move;
    else advice.push(move);
  }

  propose('tower', 'Focus tower fire', 'Target the weakest enemy inside our defenses.');
  propose('repair', 'Repair the gate', `Our gate has ${team.gateHp} HP. Send workers to mend it.`);
  propose('recall', 'Recall our troops', 'Bring the army home to defend the town.', null, o => !o.units);
  propose('recall', 'Recall wounded troops', 'Let injured soldiers heal inside the town center.', null,
    o => o.units?.every(id => team.troops.some(s => s.id === id && s.hp < s.maxHp / 2)));
  const pact = team.diplomaticMove;
  if (pact) {
    const other = state.colonies.find(c => c.id === pact.target);
    const incoming = other.offer === team.id;
    const labels = {
      ally: [incoming ? 'Accept alliance' : 'Propose alliance', 'Join forces against the third village.'],
      truce: [incoming ? 'Accept truce' : 'Propose truce', `Gain ${TRUCE} seconds to build up our village.`],
      decline: ['Decline offer', 'Keep our current commitments and supplies.'],
      betray: ['Break pact', 'End the pact to open a new front. Our partner will remember the betrayal.'],
      trade: ['Offer trade', `Give ${LOT} ${pact.give} for ${LOT} ${pact.want}.`],
      acceptTrade: ['Accept trade', `Give ${LOT} ${other.want} for ${LOT} ${other.give}.`],
    };
    const [label, reason] = labels[pact.action];
    propose(pact.action, `${label} · ${other.name}`, reason);
  }
  const target = rivals.find(c => c.id === team.raidTarget);
  if (target) propose('attack', `Attack ${target.name}`, team.raidReason, null, o => o.target === target.id);
  if (team.nextAgeCost) propose('age', `Reach the ${AGES[AGES.indexOf(team.age) + 1]}`, 'Strengthen our gate and town defenses.', team.nextAgeCost);

  const { plan } = team;
  if (!managesAges || plan.production !== 'age' || team.defending) {
    const unit = UNIT_TYPES[plan.type];
    const recruit = () => propose('soldier', `Train ${unit?.name ?? team.militaryUnit}`, unit?.trait ?? team.specialty, state.costs.soldier, o => o.type === plan.type);
    if (plan.production === 'soldier' || team.defending) recruit();
    propose('villager', 'Train a villager', `We have ${team.villagers} villagers. Another worker can gather more supplies.`, state.costs.villager);
    if (plan.production !== 'soldier' && !team.defending) recruit();
    if (!team.posts.length) propose('archery', 'Build an archery post', 'Cover the approach with ranged fire.', state.costs.archery);
    if (!team.mines.length) propose('mine', 'Lay a mine', 'Protect the approach to our gate from raiders.', state.costs.mine);
  }
  const title = team.advancingSeconds ? `Advancing · ${team.advancingSeconds}s` : team.queue.length ? 'Training in progress' : 'Hold supplies';
  return { automatic, advice, fallback: { title, reason: plan.reason } };
}
