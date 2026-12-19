import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from './assets/game/engine.js';
import { winChances } from './assets/game/forecast.js';
import { seededMatch } from './simulate.mjs';

test('spectator odds respond to a siege and redistribute a fallen colony’s share', () => {
  const { game, matchState } = seededMatch(1);
  const before = matchState();
  const [town, rival, third] = game.colonies;
  const initial = winChances(game.colonies);
  assert.equal(initial.reduce((sum, p) => sum + p), 100);
  assert.ok(Math.max(...initial) - Math.min(...initial) <= 1);
  assert.deepEqual(matchState(), before);
  rival.soldiers.push({ x: town.x, y: town.y, targetId: town.id, hp: 90 });
  town.gateHp = 0;
  const siege = winChances(game.colonies);
  assert.ok(siege[0] < siege[2] && siege[2] < siege[1]);
  town.alive = false;
  const final = winChances(game.colonies);
  assert.equal(final[0], 0);
  assert.equal(final[1] + final[2], 100);
  third.alive = false;
  assert.deepEqual(winChances(game.colonies), [0, 100, 0]);
});

test('commanders build distinct economies and protect nearly funded upgrades during a march', () => {
  const match = seededMatch(1);
  const replay = seededMatch(1);
  for (let tick = 0; tick < 500; tick++) match.update(0.05);
  assert.equal(replay.matchState().treesStanding, 217);
  const peace = match.matchState(true);
  assert.equal(peace.phase, 'peace');
  assert.equal(peace.treesStanding, 208);
  assert.deepEqual(peace.remaining, { wood: 2840, food: 8360, gold: 3910 });
  for (let tick = 0; tick < 500; tick++) replay.update(0.05);
  assert.deepEqual(replay.matchState(true), peace);

  for (let tick = 500; tick < 60 * 20; tick++) match.update(0.05);
  assert.deepEqual(match.matchState().colonies.map(c => [c.id, c.villagers]), [['jpm', 10], ['koxa', 7], ['bbs', 6]]);

  for (let tick = 60 * 20; tick < 182 * 20; tick++) match.update(0.05);
  const [jpm, koxa] = match.matchState().colonies;
  assert.equal(jpm.age, 'Castle Age');
  assert.equal(koxa.age, 'Castle Age');
  assert.ok(jpm.marchingTo.length && koxa.marchingTo.length);
  assert.equal(jpm.plan.production, 'age');
  assert.equal(koxa.plan.production, 'soldier');
  for (let tick = 182 * 20; tick < 195 * 20; tick++) match.update(0.05);
  assert.equal(match.matchState().colonies[0].age, 'Imperial Age');

  for (let tick = 195 * 20; tick < 1200 * 20 && !match.game.over; tick++) match.update(0.05);
  const end = match.matchState();
  assert.equal(end.phase, 'finished');
  assert.deepEqual(end.colonies.filter(c => c.hp > 0).map(c => c.id), [end.recap.winner]);
  assert.ok(end.treesStanding < peace.treesStanding);
  for (let tick = 500; tick < 1200 * 20 && !replay.game.over; tick++) replay.update(0.05);
  assert.deepEqual(replay.matchState(), end);
});

test('claim and release transfer control without spending on rejected orders', () => {
  const { command, matchState } = createMatch({ player: 'jpm' });
  const order = { colony: 'koxa', action: 'villager' };
  assert.match(command(order), /Claim/);
  assert.equal(command({ ...order, action: 'claim' }), undefined);
  const before = matchState().colonies[1];
  assert.equal(before.controller, 'agent');
  assert.equal(before.food, 150);
  assert.equal(before.plan.production, 'villager');
  assert.equal(command(order, 'Model'), undefined);
  assert.equal(command({ ...order, action: 'shelter', units: [before.workers[0].id] }), undefined);
  assert.equal(command({ ...order, action: 'release' }), undefined);
  const after = matchState().colonies[1];
  assert.equal(after.controller, 'computer');
  assert.equal(after.workers[0].order, 'auto');
  assert.equal(after.food, 100);
  assert.deepEqual(after.queue, ['villager']);
});

test('arena commanders must break a pact before attacking and cannot renew it', () => {
  const { command, matchState } = createMatch({ player: null, controller: 'agent' });
  const pair = { colony: 'bbs', target: 'jpm' };
  assert.equal(command({ ...pair, action: 'ally' }), undefined);
  assert.equal(matchState().colonies[0].ally, null);
  assert.equal(command({ colony: 'jpm', action: 'ally', target: 'bbs' }), undefined);
  assert.equal(command({ colony: 'koxa', action: 'horn' }), undefined);
  assert.match(command({ ...pair, action: 'attack' }), /Betray/);
  assert.equal(command({ ...pair, action: 'betray' }), undefined);
  assert.match(command({ ...pair, action: 'ally' }), /cannot form/);
  assert.deepEqual(matchState().colonies[0].betrayedBy, ['bbs']);
});
