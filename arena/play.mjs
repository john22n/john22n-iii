import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { getLlama, LlamaChatSession } from 'node-llama-cpp';
import { createCommander, executeTurn } from '../assets/game/commander.js';
import { orders } from '../assets/game/orders.js';
import { COLONIES } from '../assets/game/rules.js';
import { decide } from './model.mjs';

const colonies = COLONIES.map(c => c.id);

function browser(...args) {
  return execFileSync('agent-browser', ['--session', 'colonies', ...args], {
    encoding: 'utf8',
    env: { ...process.env, AGENT_BROWSER_ARGS: '--enable-experimental-web-platform-features,--enable-blink-features=WebMCP' },
  });
}

function invoke(tool, params = {}) {
  const result = browser('webmcp', 'invoke', tool, '--params', JSON.stringify(params), '--json');
  return JSON.parse(result).data.output;
}

async function play(llama, context) {
  browser('open', new URL('/#skirmish', process.env.SITE_URL || 'http://localhost:3000').href);
  browser('set', 'viewport', '1440', '900', '2');
  browser('wait', '[data-play]:enabled');
  let state = invoke('skirmish_arena');
  if (!state.ok) throw new Error(state.error);
  const commanders = colonies.map(id => {
    const session = new LlamaChatSession({ contextSequence: context.getSequence() });
    return createCommander(id, orders, decide.bind(null, llama, session));
  });
  while (state.phase !== 'finished') {
    if (state.player || state.phase === 'ready') throw new Error('Arena match was replaced.');
    for (const agent of commanders) {
      const { id } = agent;
      state = invoke('skirmish_state', { viewpoint: id, includeSites: true });
      if (state.paused || state.phase === 'finished') break;
      const turn = await agent.plan(state);
      if (!turn) continue;
      console.log(`${state.seconds}s ${id} [${turn.skill ?? turn.choice}] ${turn.move}`);
      if (turn.order.action === 'wait') continue;
      const error = executeTurn(id, turn, order => {
        state = invoke('skirmish_command', { ...order, choice: turn.choice });
        return state.error;
      });
      if (error) console.warn(error);
      else agent.remember(turn, state.seconds);
    }
    await wait(1500);
    state = invoke('skirmish_state');
  }
  const alive = state.colonies.filter(c => c.hp);
  console.log(alive.length === 1 ? `${alive[0].name} wins in ${state.seconds}s.` : `Stalemate after ${state.seconds}s.`);
  if (state.recap) console.log(`${state.recap.title} · ${state.recap.speaker}`);
  for (const step of state.recap?.steps ?? []) console.log(`${Math.floor(step.at)}s ${step.text}`);
  await wait(5000);
}

const llama = await getLlama({ gpu: false });
try {
  const model = await llama.loadModel({ modelPath: process.env.MODEL_PATH || 'qwen.gguf' });
  // Leave CPU time for the browser's real-time simulation.
  const context = await model.createContext({ sequences: colonies.length, contextSize: 1536, threads: 1 });
  try {
    await play(llama, context);
  } finally {
    browser('close');
  }
} finally {
  await llama.dispose();
}
