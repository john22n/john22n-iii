import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { getLlama, LlamaChatSession } from 'node-llama-cpp';

const colonies = ['jpm', 'koxa', 'bbs'];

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

// Bind short model choices to the unit IDs and coordinates in this snapshot.
function orders(state, team, saving) {
  const choices = new Map();
  const add = (label, action = label, params = {}) => choices.set(label, { action, ...params });
  const rivals = state.colonies.filter(c => c.id !== team.id && c.hp && c.id !== team.ally);
  const guards = team.troops.filter(s => s.mode === 'guard').sort((a, b) => b.hp - a.hp);
  const workers = team.workers.filter(v => v.order === 'auto');
  const assigned = team.workers.filter(v => v.order !== 'auto');
  const ids = units => units.map(u => u.id);
  const afford = cost => Object.entries(cost).every(([key, amount]) => team[key] >= amount);
  const early = team.age === 'Dark Age';
  if (team.nextAgeCost && !team.advancingSeconds && afford(team.nextAgeCost)) {
    for (const p of team.plots.filter(p => !p.building)) add(`age ${p.plot}`, 'age', { plot: p.plot });
  }
  if (!team.queue.length) {
    if (team.villagers < (early ? 6 : 10) && afford(state.costs.villager) && !(early && saving)) {
      add('villager');
      if (early && !team.advancingSeconds && !afford(team.nextAgeCost)) add('save');
    }
    if (!early && team.soldiers < 16 && afford(state.costs.soldier)) add('soldier');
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
    if (workers.length > 2 && !assigned.some(v => v.resource)) {
      for (const resource of ['food', 'wood', 'gold']) {
        const worker = workers.find(v => v.task !== resource && !v.carry);
        if (worker && team[resource] < 100 && state.remaining[resource]) add(`gather ${resource}`, 'gather', { resource, units: [worker.id] });
      }
    }
  }
  if (state.phase === 'peace' && guards.length >= 3) add('horn');
  const posted = team.troops.filter(s => s.mode === 'move' || s.mode === 'patrol');
  const deployed = team.troops.filter(s => ['move', 'patrol', 'attack', 'focus'].includes(s.mode));
  const wounded = deployed.filter(s => s.hp < s.maxHp / 2);
  if (team.recall || (team.defending && deployed.length)) add('recall');
  else if (wounded.length) add('retreat to heal', 'recall', { units: ids(wounded) });
  else if (posted.length) add('regroup', 'recall', { units: ids(posted) });
  if (state.phase === 'peace' && guards.length >= 2 && !posted.length) {
    add('stage', 'move', { units: [guards[0].id], x: 480, y: 250 });
  }
  if (state.phase === 'war') {
    const nearby = rivals.flatMap(c => c.troops).filter(s => s.mode !== 'heal' && Math.hypot(s.x - team.x, s.y - team.y) <= team.towerRange)
      .sort((a, b) => a.hp - b.hp)[0];
    if (nearby && team.towerTarget !== nearby.id) add('tower', 'tower', { focus: nearby.id });
    if (nearby && guards.length) add('focus', 'focus', { focus: nearby.id, units: [guards[0].id] });
    if (guards.length >= 3 && !team.defending && !team.troops.some(s => s.mode === 'patrol')) {
      add('patrol', 'patrol', { units: [guards.at(-1).id], x: 480, y: team.food < 100 ? 220 : 280 });
    }
    const army = [...guards, ...posted];
    if (army.length && !team.defending) for (const rival of rivals) {
      add(`attack ${rival.id}`, 'attack', { target: rival.id, units: ids(army) });
      if (guards.length > 2) add(`raid ${rival.id}`, 'attack', { target: rival.id, units: ids([...guards.slice(0, -1), ...posted]) });
    }
  }
  const move = team.diplomaticMove;
  if (move && colonies.includes(move.target) && ['ally', 'betray'].includes(move.action)) {
    add(`${move.action} ${move.target}`, move.action, { target: move.target });
  }
  if (team.offer) add('withdraw', 'withdraw', { target: team.offer });
  if (choices.size && !team.recall && !team.raidTarget && !early && !team.defending) add('wait');
  return choices;
}

async function decide(llama, session, state, team, choices) {
  const rivals = state.colonies.filter(c => c.id !== team.id && c.hp && c.id !== team.ally)
    .map(c => `${c.id}: ${c.hp} town HP, ${c.gateHp} gate HP, ${c.guards} guards`).join('; ');
  session.resetChatHistory();
  const grammar = await llama.createGrammar({ grammar: `root ::= ${choices.map(s => JSON.stringify(s)).join(' | ')}` });
  const move = await session.prompt([
    'Destroy rival towns and protect yours. Age chooses a landmark plot and unlocks soldiers in Feudal Age. Attack sends guards and posted troops; raid leaves one guard. Stage moves a soldier to the center. Patrol protects central supplies. Regroup brings posted troops home. Tower and focus target the weakest nearby attacker. Auto returns assigned workers to normal duties.',
    `${team.commander}: ${team.strategy}`,
    `${state.phase}, ${team.age}, ${team.hp} town HP, ${team.gateHp} gate HP, ${team.villagers} villagers, ${team.guards} guards, ${team.food} food, ${team.gold} gold, ${team.wood} wood.`,
    `Left to gather: ${state.remaining.food} food, ${state.remaining.gold} gold, ${state.remaining.wood} wood.`,
    `Plan: ${team.plan.objective}. ${team.plan.reason} Next: ${team.plan.production ?? 'hold'}. Short on: ${team.plan.resource ?? 'nothing'}.`,
    `Rivals: ${rivals}. Choose one order: ${choices.join(', ')}.`,
  ].join('\n'), { grammar, maxTokens: 12, temperature: 0.7 });
  if (!choices.includes(move)) throw new Error(`Invalid model order: ${move}`);
  return move;
}

async function play(llama, session) {
  browser('open', new URL('/#skirmish', process.env.SITE_URL || 'http://localhost:3000').href);
  browser('set', 'viewport', '1440', '900', '2');
  browser('wait', '[data-play]:enabled');
  let state = invoke('skirmish_arena');
  if (!state.ok) throw new Error(state.error);
  const saving = new Set();
  while (state.phase !== 'finished') {
    if (state.player || state.phase === 'ready') throw new Error('Arena match was replaced.');
    for (const id of colonies) {
      if (state.paused || state.phase === 'finished') break;
      const team = state.colonies.find(c => c.id === id);
      if (!team.hp || team.controller !== 'agent') continue;
      const options = orders(state, team, saving.has(id));
      const choices = [...options.keys()];
      if (!choices.length) continue;
      const move = choices.length === 1 ? choices[0] : await decide(llama, session, state, team, choices);
      console.log(`${state.seconds}s ${id} [${choices.length > 1 ? 'model' : 'only option'}] ${move}`);
      if (move === 'wait') continue;
      const choice = choices.length > 1 ? 'model' : 'forced';
      state = invoke('skirmish_command', { colony: id, ...options.get(move), choice });
      if (!state.ok) console.warn(state.error);
      else if (move === 'save') saving.add(id);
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
  const context = await model.createContext({ contextSize: 1024, threads: 1 });
  try {
    await play(llama, new LlamaChatSession({ contextSequence: context.getSequence() }));
  } finally {
    browser('close');
  }
} finally {
  await llama.dispose();
}
