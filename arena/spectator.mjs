import { existsSync } from 'node:fs';
import { AGES, COLONIES } from '../assets/game/rules.js';
import { choose } from './model.mjs';

const modelPath = process.env.MODEL_PATH || new URL('./qwen.gguf', import.meta.url).pathname;
let runtime;
let busy = false;

async function load() {
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp');
  const llama = await getLlama({ gpu: false, build: 'never' });
  const model = await llama.loadModel({ modelPath });
  const context = await model.createContext({ contextSize: 1536, threads: 1 });
  return { llama, session: new LlamaChatSession({ contextSequence: context.getSequence() }) };
}

// Only accept bounded game reports. The server owns the prompt and only returns
// the index of an offered order, never generated text or executable commands.
export async function spectatorMove(req, res) {
  const { id, age, hp, gateHp, guards, villagers, food, wood, gold, rivals, choices, memory } = req.body ?? {};
  const team = COLONIES.find(c => c.id === id);
  const count = n => Number.isInteger(n) && n >= 0 && n <= 100000;
  if (!team || !AGES.includes(age) || ![hp, gateHp, guards, villagers, food, wood, gold].every(count)
      || !Array.isArray(rivals) || rivals.length > 2 || !rivals.every(r => COLONIES.some(c => c.id === r?.id)
        && count(r.troops) && [r.hp, r.gateHp].every(n => n === null || count(n)))
      || typeof memory !== 'string' || !/^[a-zA-Z0-9 ,.-]{0,300}$/.test(memory)
      || !Array.isArray(choices) || choices.length < 2 || choices.length > 40
      || !choices.every(s => typeof s === 'string' && /^[a-zA-Z0-9 ,.-]{1,48}$/.test(s))) {
    return res.sendStatus(400);
  }
  if (busy) return res.sendStatus(429);
  if (!existsSync(modelPath)) return res.sendStatus(503);
  busy = true;
  try {
    runtime ??= load();
    const { llama, session } = await runtime;
    if (res.destroyed) return;
    const move = await choose(llama, session, choices, [
      `You command ${team.name} as ${team.commander}. ${team.strategy} Destroy the other towns.`,
      `${age}. Town ${hp} HP, gate ${gateHp} HP, ${guards} guards, ${villagers} villagers. Food ${food}, wood ${wood}, gold ${gold}.`,
      `Recent orders: ${memory || 'none'}. First choice is your planner's recommendation.`,
      ...rivals.map(r => `${r.id}: last known HP ${r.hp ?? 'unknown'}, gate ${r.gateHp ?? 'unknown'}, ${r.troops} visible troops.`),
    ].join('\n'));
    res.json({ index: choices.indexOf(move) });
  } catch (error) {
    console.warn('Spectator model unavailable:', error.message);
    res.sendStatus(503);
  } finally {
    busy = false;
  }
}
