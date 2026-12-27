import { leaderSkill } from './commander.js';
import { orders } from './orders.js';
import { hostile } from './rules.js';

// The agent receives only this colony's view. The host keeps its own token
// and runs every order through the same checks as a local player.
export function externalSeat(match, colony, request) {
  let credentials, result, pending, closed = false, next = 0;
  let status = 'Connecting…';
  const headers = () => ({ Authorization: `Bearer ${credentials.host}`, 'Content-Type': 'application/json' });

  async function exchange() {
    const controller = pending = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
    try {
      if (!credentials) {
        const response = await request('/api/arena/seats', { method: 'POST', signal });
        if (!response.ok) throw new Error();
        credentials = await response.json();
        result = null;
      }
      if (signal.aborted) return;
      const state = match.matchState(true, colony);
      const team = state.colonies.find(c => c.id === colony);
      const rivals = state.colonies.filter(c => hostile(team, c));
      const options = team.hp > 0 ? orders(state, team, false, rivals) : new Map();
      state.suggestions = Object.fromEntries(options);
      state.leaderSkill = team.hp > 0 ? leaderSkill(team, rivals, options) ?? null : null;
      const response = await request('/api/arena/host', {
        method: 'POST', headers: headers(), signal, body: JSON.stringify({ state, result }),
      });
      if (response.status === 401) {
        credentials = null;
        status = 'Invite expired · reconnecting';
        return;
      }
      if (!response.ok) throw new Error();
      const { pending: command } = await response.json();
      if (signal.aborted || match.game.over) return;
      if (command && command.id !== result?.id) {
        const { order, id } = command;
        const error = ['ready', 'wait'].includes(order.action) ? null : match.command({ ...order, colony }, 'External agent');
        result = { id, ok: !error, error };
        if (!error) ready = true;
      }
      status = ready ? 'In command' : 'Waiting for orders';
    } catch {
      if (!controller.signal.aborted) {
        status = 'Offline · retrying';
        next = performance.now() + 5000;
      }
    } finally {
      if (pending === controller) pending = null;
    }
  }

  let ready = false;
  return {
    get ready() { return ready; },
    get status() { return status; },
    get invitation() {
      if (!credentials) return;
      return `Control ${colony} in Age of Experience. Keep your town standing and destroy both rivals. Use ${location.origin}/api/arena/agent with Authorization: Bearer ${credentials.agent}\nGET your scouting report. POST application/json {"action":"ready"} to join. When state.leaderSkill is present, consider its order first. Send one order from state.suggestions at a time, e.g. {"action":"villager"}. Poll once a second for the matching result.id and fresh state. Stop on 401. Keep the token private.`;
    },
    update() {
      const now = performance.now();
      if (closed || pending || now < next) return;
      next = now + 1000;
      return exchange();
    },
    pause() { pending?.abort(); },
    close() {
      if (closed) return;
      closed = true;
      pending?.abort();
      if (credentials) request('/api/arena/host', { method: 'DELETE', headers: headers(), keepalive: true }).catch(() => {});
    },
  };
}
