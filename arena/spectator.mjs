import { existsSync } from 'node:fs';
import { AGES, COLONIES } from '../assets/game/rules.js';
import { choose } from './model.mjs';

const local = new Map([
  ['Qwen', process.env.MODEL_PATH || new URL('./qwen.gguf', import.meta.url).pathname],
  ['SmolLM2', new URL('./smollm2.gguf', import.meta.url).pathname],
]);
const endpoint = process.env.ARENA_CHAT_URL;
const models = new Map();
if (endpoint && process.env.ARENA_MODELS) {
  for (const [name, model] of Object.entries(JSON.parse(process.env.ARENA_MODELS))) {
    if (!/^[\w .-]{1,32}$/.test(name) || local.has(name) || ['Planner', 'Built-in', 'External agent'].includes(name)
        || typeof model !== 'string' || !model) throw new Error('Invalid ARENA_MODELS entry');
    models.set(name, model);
  }
}
export const spectatorModels = [...local.keys()].filter(name => existsSync(local.get(name))).concat([...models.keys()]);
const runtimes = new Map();
let busy = false;
let nextRemote = 0;

async function load(modelPath) {
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp');
  const llama = await getLlama({ gpu: false, build: 'never' });
  const model = await llama.loadModel({ modelPath });
  const context = await model.createContext({ contextSize: 1536, threads: 1 });
  return { llama, session: new LlamaChatSession({ contextSequence: context.getSequence() }) };
}

// Only accept bounded game reports. The server owns the prompt and only returns
// the index of an offered order, never generated text or executable commands.
export async function spectatorMove(req, res) {
  const { model = 'Qwen', id, age, hp, gateHp, guards, villagers, food, wood, gold, rivals, choices, memory } = req.body ?? {};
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
  const brief = [
    `You command ${team.name} as ${team.commander}. ${team.strategy} Destroy the other towns.`,
    `${age}. Town ${hp} HP, gate ${gateHp} HP, ${guards} guards, ${villagers} villagers. Food ${food}, wood ${wood}, gold ${gold}.`,
    `Recent orders: ${memory || 'none'}. First choice is your planner's recommendation.`,
    ...rivals.map(r => `${r.id}: last known HP ${r.hp ?? 'unknown'}, gate ${r.gateHp ?? 'unknown'}, ${r.troops} visible troops.`),
  ].join('\n');
  if (!local.has(model)) {
    if (!models.has(model)) return res.sendStatus(400);
    // One shared budget across visitors, in addition to the per-IP limit.
    if (Date.now() < nextRemote) return res.sendStatus(429);
    nextRemote = Date.now() + 3500;
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.ARENA_API_KEY) headers.Authorization = `Bearer ${process.env.ARENA_API_KEY}`;
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ model: models.get(model), max_tokens: 16, messages: [
          { role: 'system', content: 'Choose one legal order. Return only its zero-based integer index.' },
          { role: 'user', content: `${brief}\n${choices.map((choice, i) => `${i}: ${choice}`).join('\n')}` },
        ] }),
      });
      if (!response.ok) return res.sendStatus(503);
      const result = (await response.json()).choices?.[0]?.message?.content?.trim();
      if (!/^\d{1,2}$/.test(result) || Number(result) >= choices.length) return res.sendStatus(502);
      return res.json({ index: Number(result) });
    } catch {
      return res.sendStatus(503);
    }
  }
  if (busy) return res.sendStatus(429);
  const modelPath = local.get(model);
  if (!existsSync(modelPath)) return res.sendStatus(503);
  busy = true;
  try {
    if (!runtimes.has(model)) runtimes.set(model, await load(modelPath));
    const { llama, session } = runtimes.get(model);
    if (res.destroyed) return;
    const move = await choose(llama, session, choices, brief);
    res.json({ index: choices.indexOf(move) });
  } catch (error) {
    console.warn('Spectator model unavailable:', error.message);
    res.sendStatus(503);
  } finally {
    busy = false;
  }
}
