import { createCommander, executeTurn } from './commander.js';
import { externalSeat } from './external.js';
import { orders, orderLabel } from './orders.js';
import { COLONIES } from './rules.js';

function recommendation(team, options) {
  const { production, type } = team.plan;
  const pick = (action, matches) => orderLabel(options, action, matches);
  return (team.recall && pick('recall')) || pick('attack', o => o.target === team.raidTarget)
    || pick(team.diplomaticMove?.action) || pick('auto', o => o.units.every(id => !team.workers.find(v => v.id === id)?.postId))
    || ((team.defending || !team.mines.length) && pick('mine'))
    || pick(production, o => production !== 'soldier' || o.type === type)
    || pick('recall', o => o.units?.every(id => team.troops.some(s => s.id === id && s.hp < s.maxHp / 2)))
    || pick('repair') || pick('age') || (team.age === 'Dark Age' && pick('save')) || pick('wait');
}

export function createSpectator(match, request = fetch, lineup = {}) {
  const { game } = match;
  const seats = new Map(COLONIES.map(c => [c.id, {
    model: lineup[c.id] ?? 'Planner', lastRequest: -1, retry: 0, moves: 0,
  }]));
  const external = [];
  const agents = [];
  for (const [id, seat] of seats) {
    if (seat.model === 'External agent') {
      seat.remote = externalSeat(match, id, request);
      external.push(seat.remote);
    } else if (seat.model !== 'Built-in') agents.push(createCommander(id, orders, decide));
  }
  let nextRound = 0, nextRequest = 0, first = 0;
  let pending, round;
  const tactics = new Map();

  async function decide(state, team, choices, memory, rivals, options) {
    const preferred = recommendation(team, options);
    const seat = seats.get(team.id);
    if (seat.model === 'Planner' || performance.now() < seat.retry) return preferred;
    if (preferred) choices.unshift(...choices.splice(choices.indexOf(preferred), 1));
    if (!pending && performance.now() >= nextRequest) {
      seat.lastRequest = performance.now();
      nextRequest = seat.lastRequest + 4000;
      const controller = pending = new AbortController();
      const current = round;
      const { id, age, hp, gateHp, guards, villagers, food, wood, gold } = team;
      const report = { model: seat.model, id, age, hp, gateHp, guards, villagers, food, wood, gold, choices, memory,
        rivals: rivals.map(c => ({ id: c.id, hp: c.hp, gateHp: c.gateHp, troops: c.troops.length })) };
      try {
        const response = await request('/api/spectator/move', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        const index = response.ok && (await response.json()).index;
        if (controller.signal.aborted) return;
        if (Number.isInteger(index) && choices[index]) {
          if (current !== round || game.t >= current.until) return;
          current.model = id;
          seat.retry = 0;
          return choices[index];
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // Offline, slow or unavailable model: keep playing from this team's plan.
      } finally {
        if (pending === controller) pending = null;
      }
      seat.retry = performance.now() + 30000;
    }
    return preferred;
  }

  async function update() {
    if (game.over) return;
    for (const remote of external) remote.update();
    if (!agents.length || external.some(remote => !remote.ready)) return;
    if (game.t >= nextRound) {
      nextRound = game.t + 2;
      round = { until: nextRound, queue: [...agents.slice(first), ...agents.slice(0, first)] };
      // Avoid starving a village when the request interval lines up with the turn order.
      round.queue.sort((a, b) => seats.get(a.id).lastRequest - seats.get(b.id).lastRequest);
      first = (first + 1) % agents.length;
    }
    // Claim the turn before awaiting. The next frame can run the remaining
    // commanders even while this one waits for inference.
    const current = round;
    while (current?.queue.length) {
      const agent = current.queue.shift();
      const { id } = agent;
      const state = match.matchState(true, id);
      const team = state.colonies.find(c => c.id === id);
      if (!team.hp || team.controller !== 'agent') continue;
      tactics.set(id, team.plan.tactic);
      const turn = await agent.plan(state);
      if (current !== round || game.t >= current.until || game.over) return;
      if (!turn || turn.order.action === 'wait') continue;
      const seat = seats.get(id);
      const label = turn.skill ?? (turn.choice === 'forced' ? 'Only option' : current.model === id ? seat.model : 'Planner');
      const error = executeTurn(id, turn, order => match.command(order, label));
      if (!error) {
        if (current.model === id) seat.moves++;
        agent.remember(turn, Math.floor(game.t));
      }
    }
  }

  function pause() {
    for (const remote of external) remote.pause();
    round = null;
    pending?.abort();
    pending = null;
  }
  return {
    update, tactics, seats, pause,
    get waiting() { return external.some(remote => !remote.ready); },
    close() {
      pause();
      for (const remote of external) remote.close();
    },
  };
}
