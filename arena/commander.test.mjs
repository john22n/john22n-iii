import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../assets/game/engine.js';
import { createCommander, executeTurn } from '../assets/game/commander.js';
import { createSpectator } from '../assets/game/spectator.js';

test('quick battles run three commanders without model requests', async () => {
  const match = createMatch({ player: null, controller: 'spectator' });
  const requests = [];
  const spectator = createSpectator(match, url => requests.push(url));
  await spectator.update();
  assert.deepEqual(requests, []);
  assert.deepEqual(match.matchState().colonies.map(c => c.queue), [['villager'], ['villager'], ['villager']]);
});

test('spectators start three agents with private scouting, skills and a shared model', async () => {
  const match = createMatch({ player: null, controller: 'spectator' });
  const orders = [];
  let report;
  const spectator = createSpectator({ ...match, command: (order, source) => {
    orders.push([order.colony, source]);
    return match.command(order, source);
  } }, async (_, options) => {
    report = JSON.parse(options.body);
    return Response.json({ index: report.choices.indexOf('villager') });
  }, { jpm: 'Remote', koxa: 'Remote', bbs: 'Remote' });
  await spectator.update();
  assert.equal(report.id, 'koxa');
  assert.ok(report.rivals.every(r => r.hp === null));
  assert.deepEqual(orders, [['jpm', 'Estate growth'], ['koxa', 'Remote'], ['bbs', 'Planner']]);
});

test('only the selected model receives orders in a mixed lineup', async () => {
  const lineup = { jpm: 'Built-in', koxa: 'Planner', bbs: 'SmolLM2' };
  const match = createMatch({ player: null, controller: 'spectator', lineup });
  const reports = [];
  const spectator = createSpectator(match, async (_, options) => {
    const report = JSON.parse(options.body);
    reports.push([report.id, report.model]);
    return Response.json({ index: report.choices.indexOf('villager') });
  }, lineup);
  await spectator.update();
  assert.deepEqual(reports, [['bbs', 'SmolLM2']]);
  assert.equal(match.matchState().colonies[0].controller, 'computer');
  assert.equal(spectator.seats.get('bbs').moves, 1);
  assert.equal(spectator.seats.get('koxa').moves, 0);
});

test('spectator agents find a complementary swap and dispatch both wagons without built-in opponents', async () => {
  const match = createMatch({ player: null, controller: 'spectator' });
  const [home, neighbor] = match.game.colonies;
  Object.assign(home, { age: 1, gateHp: 220, food: 40, gold: 100, wood: 0 });
  Object.assign(neighbor, { age: 1, food: 180, gold: 0, wood: 0 });
  const agents = createSpectator(match, async () => ({ ok: false }));
  await agents.update();
  assert.deepEqual(match.game.wagons.map(w => [w.from.id, w.to.id, w.resource]), [
    ['jpm', 'koxa', 'gold'], ['koxa', 'jpm', 'food'],
  ]);
});

test('a slow inference cannot block other teams or apply an order from an expired round', async () => {
  const match = createMatch({ player: null, controller: 'spectator', random: () => .5 });
  const started = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const sent = [];
  const spectator = createSpectator({ ...match, command(order, source) {
    sent.push([order.colony, source]);
    return match.command(order, source);
  } }, (_, options) => {
    started.resolve(JSON.parse(options.body));
    return reply.promise;
  }, { koxa: 'Remote' });
  const first = spectator.update();
  const report = await started.promise;
  assert.equal(report.id, 'koxa');
  match.update(.05);
  await spectator.update();
  assert.deepEqual(sent, [['jpm', 'Estate growth'], ['bbs', 'Planner']]);
  for (let i = 0; i < 40; i++) match.update(.05);
  await spectator.update();
  assert.ok(sent.some(([id, source]) => id === 'koxa' && source === 'Planner'));
  const count = sent.length;
  reply.resolve(Response.json({ index: report.choices.indexOf('save') }));
  await first;
  assert.equal(sent.length, count);
});

test('autonomous betrayal commits guards only after the pact breaks', () => {
  const { game, command } = createMatch({ player: null, controller: 'agent' });
  const [home, rival] = game.colonies;
  home.soldiers.push(...['one', 'two'].map(id => ({ id, mode: 'guard', hp: 60 })));
  const turn = { order: { action: 'betray', target: rival.id } };
  assert.match(executeTurn(home.id, turn, command), /No pact/);
  assert.ok(home.soldiers.every(s => s.mode === 'guard'));
  home.ally = rival.id;
  rival.ally = home.id;
  assert.equal(executeTurn(home.id, turn, command), undefined);
  assert.ok(home.soldiers.every(s => s.targetId === rival.id));
});

test('a paused spectator ignores a late model reply', async () => {
  const match = createMatch({ player: null, controller: 'spectator' });
  const orders = [];
  const spectator = createSpectator({ ...match, command: order => { orders.push(order.colony); } }, async () => {
    spectator.pause();
    return Response.json({ index: 0 });
  }, { koxa: 'Remote' });
  await spectator.update();
  assert.deepEqual(orders, ['jpm']);
});

test('commanders keep their accepted orders and savings private for one match', async () => {
  const { matchState } = createMatch({ player: null, controller: 'agent' });
  const observations = [];
  const orders = (state, team, saving) => new Map([[saving ? 'Growth' : 'save', { action: saving ? 'allocate' : 'save' }], ['Recruit', {}]]);
  const decide = (state, team, choices, history) => {
    observations.push([team.id, choices[0], history]);
    return choices[0];
  };
  const henry = createCommander('koxa', orders, decide);
  const george = createCommander('bbs', orders, decide);
  const koxa = matchState(true, 'koxa');
  const bbs = matchState(true, 'bbs');
  await assert.rejects(henry.plan(bbs), /scouting report/);
  henry.remember(await henry.plan(koxa), 12);
  await george.plan(bbs);
  await henry.plan(koxa);
  await createCommander('koxa', orders, decide).plan(koxa);
  assert.deepEqual(observations, [
    ['koxa', 'save', ''], ['bbs', 'save', ''], ['koxa', 'Growth', '12s save'], ['koxa', 'save', ''],
  ]);
});

test('only an accepted allocation starts the commander’s workforce cooldown', async () => {
  const { matchState } = createMatch({ player: null, controller: 'agent' });
  const state = matchState(true, 'koxa');
  const orders = () => new Map([['Growth', { action: 'allocate' }], ['villager', { action: 'villager' }]]);
  const henry = createCommander('koxa', orders, () => 'Growth');
  await henry.plan(state);
  const accepted = await henry.plan(state);
  assert.equal(accepted.move, 'Growth');
  henry.remember(accepted, 10);
  state.seconds = 69;
  assert.equal((await henry.plan(state)).move, 'villager');
  state.seconds = 70;
  assert.equal((await henry.plan(state)).move, 'Growth');
});

test('the same opening gives each commander a different tactical priority', async () => {
  const { matchState } = createMatch({ player: null, controller: 'agent' });
  const orders = () => new Map([['mend', { action: 'repair' }], ['ram', { action: 'soldier', type: 'siege' }], ['fire', { action: 'tower' }]]);
  for (const [id, expected] of [['jpm', 'mend'], ['koxa', 'ram'], ['bbs', 'fire']]) {
    const state = matchState(true, id);
    state.colonies.find(c => c.id === id).guards = 2;
    const turn = await createCommander(id, orders, assert.fail).plan(state);
    assert.equal(turn.choice, 'skill');
    assert.equal(turn.move, expected);
  }
});

test('Henry only charges a confirmed breach and respects a truce', async () => {
  const { matchState } = createMatch({ player: null, controller: 'agent' });
  const state = matchState(true, 'koxa');
  const [rival, home] = state.colonies;
  const orders = () => new Map([['attack jpm', { action: 'attack', target: 'jpm' }], ['wait', {}]]);
  const henry = createCommander('koxa', orders, () => 'wait');
  home.guards = 2;
  rival.gateHp = 0;
  assert.equal((await henry.plan(state)).move, 'wait');
  rival.inSight = true;
  assert.deepEqual((await henry.plan(state)).order, { action: 'attack', target: 'jpm' });
  home.truce = rival.id;
  assert.equal((await henry.plan(state)).move, 'wait');
});

test('leader skills distinguish a home defense, an escorted siege and a wounded detachment', async () => {
  const { matchState } = createMatch({ player: null, controller: 'agent' });
  const orders = () => new Map([
    ['return', { action: 'recall' }], ['heal', { action: 'recall', units: [1] }],
    ['push', { action: 'attack', target: 'jpm', units: [1, 2, 3] }], ['wait', { action: 'wait' }],
  ]);
  for (const [id, move] of [['jpm', 'return'], ['koxa', 'push'], ['bbs', 'heal']]) {
    const state = matchState(true, id);
    const team = state.colonies.find(c => c.id === id);
    team.troops = [1, 2, 3].map(id => ({ id, mode: 'guard', type: id === 3 ? 'siege' : 'infantry', hp: 25, maxHp: 50 }));
    const leader = createCommander(id, orders, () => 'wait');
    const rival = state.colonies[0];
    if (id === 'koxa') Object.assign(rival, { inSight: true, gateHp: 91 });
    assert.equal((await leader.plan(state)).move, 'wait');
    if (id === 'jpm') team.defending = true;
    if (id === 'koxa') rival.gateHp = 90;
    if (id === 'bbs') team.troops[0].hp--;
    assert.equal((await leader.plan(state)).move, move);
  }
});
