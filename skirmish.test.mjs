import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from './assets/game/engine.js';
import { winChances } from './assets/game/forecast.js';
import { seededMatch } from './simulate.mjs';
import { gateOffset, gatePath } from './assets/game/rules.js';
import { dangerousTrip } from './assets/game/workforce.js';
import { council } from './assets/game/advisor.js';

test('the council only executes delegated jobs and leaves war and diplomacy for approval', () => {
  const match = createMatch({ player: 'koxa' });
  const state = match.matchState(true, 'koxa');
  const team = state.colonies.find(c => c.id === 'koxa');
  assert.equal(council(state, new Set()).automatic, undefined);
  assert.equal(council(state, new Set(['army'])).automatic, undefined);
  const jobs = new Set(['workers', 'army', 'research', 'defense']);
  const { automatic } = council(state, jobs);
  assert.deepEqual(automatic.order, { colony: 'koxa', action: 'villager' });
  assert.equal(match.command(automatic.order), undefined);
  assert.equal(match.matchState(true, 'koxa').colonies[1].food, 100);

  team.raidTarget = 'jpm';
  team.troops = [{ id: 'guard', mode: 'guard', hp: 40 }];
  team.diplomaticMove = { action: 'truce', target: 'bbs' };
  team.food = 0;
  const result = council(state, jobs);
  assert.equal(result.automatic, undefined);
  assert.deepEqual(result.advice.map(m => m.order.action), ['truce', 'attack']);
});

test('manual research never vetoes delegated production or defenses', () => {
  const match = createMatch({ player: 'jpm', random: () => .5 });
  const state = match.matchState(true, 'jpm');
  const team = state.colonies[0];
  team.plan.production = 'age';
  team.food = 500;
  assert.equal(council(state, new Set(['workers'])).automatic.order.action, 'villager');
  Object.assign(team, { age: 'Feudal Age', nextAgeCost: { food: 300, gold: 150 }, gold: 250, postSite: { x: 365, y: 205 } });
  for (const [job, action] of [['army', 'soldier'], ['defense', 'archery']]) {
    const plan = council(state, new Set([job]));
    assert.equal(plan.automatic.order.action, action);
    assert.ok(plan.advice.some(m => m.order.action === 'age'));
    assert.equal(council(state, new Set([job, 'research'])).automatic.order.action, 'age');
  }
});

test('council gate crews return to automatic duties without canceling explicit WebMCP assignments', () => {
  for (const source of ['Advisor', 'WebMCP']) {
    const { game, command, update, matchState } = createMatch({ player: 'jpm', random: () => .5 });
    const home = game.colonies[0];
    home.gateHp--;
    const move = council(matchState(true, home.id), new Set(['defense'])).automatic;
    assert.equal(move.order.action, 'repair');
    assert.equal(command(move.order, source), undefined);
    for (let i = 0; i < 40; i++) update(.05);
    assert.equal(home.gateHp, 180);
    assert.equal(home.villagers.filter(v => v.order?.action === 'repair').length, source === 'Advisor' ? 0 : 2);
  }
});

test('a gather order cannot detect distant depletion until the site is scouted', () => {
  const { game, command, update, matchState } = createMatch({ player: 'jpm', random: () => .5 });
  const site = game.deposits.gold[3];
  const worker = game.colonies[0].villagers[0];
  const gather = { colony: 'jpm', action: 'gather', units: [worker.id], resource: 'gold', site: site.id };
  site.remaining = 0;
  assert.equal(command(gather), undefined);
  update(.05);
  assert.equal(worker.site, site);
  assert.ok(matchState(true, 'jpm').sites.some(s => s.id === site.id));
  for (let i = 0; i < 220; i++) update(.05);
  assert.ok(!matchState(true, 'jpm').sites.some(s => s.id === site.id));
  assert.match(command(gather), /available resource/);
});

test('a villager can mine when a newly placed archery post covers the working spot', () => {
  const { game, command, update } = seededMatch(2);
  const home = game.colonies[0];
  assert.equal(command({ colony: home.id, action: 'claim' }), undefined);
  home.age = 1;
  home.gateHp = 220;
  const worker = home.villagers[0];
  const site = game.deposits.gold[0];
  assert.equal(command({ colony: home.id, action: 'gather', resource: 'gold', site: site.id, units: [worker.id] }), undefined);
  update(.05);
  assert.equal(command({ colony: home.id, action: 'archery', x: 277, y: 71 }), undefined);
  for (let i = 0; i < 200 && !worker.carry; i++) update(.05);
  assert.equal(worker.carry, 10);
  assert.equal(worker.task, 'gold');
  assert.equal(worker.site, site);
});

test('only a new offensive sounds the attacking colony’s horn', () => {
  const horns = [];
  const { game, command } = createMatch({ player: null, controller: 'agent',
    onSound: (cue, origin) => horns.push([cue, origin.id]) });
  const [home, rival, other] = game.colonies;
  const attack = { action: 'attack', colony: home.id, target: rival.id };
  assert.match(command(attack), /No soldiers/);
  home.soldiers.push(...['one', 'two', 'three'].map(id => ({ id, mode: 'guard', hp: 60 })));
  assert.equal(command({ ...attack, units: ['one', 'two'] }), undefined);
  assert.equal(command({ ...attack, units: ['one', 'two'] }), undefined);
  assert.equal(command(attack), undefined);
  assert.deepEqual(horns, [['horn', home.id]]);
  assert.equal(command({ ...attack, target: other.id, units: ['three'] }), undefined);
  assert.equal(horns.length, 2);
});

test('hidden mines arm once, spare allies and hit nearby enemies only', () => {
  const { game, command, matchState, update } = createMatch({ player: null, controller: 'agent' });
  const [home, enemy, ally] = game.colonies;
  const order = { action: 'mine', colony: home.id };
  assert.match(command(order), /Feudal/);
  home.age = 1;
  home.arrowIn = 100;
  const site = matchState().colonies[0].mineSite;
  assert.match(command({ ...order, x: enemy.x, y: enemy.y }), /visible/);
  assert.equal(command({ ...order, ...site }), undefined);
  assert.match(command({ ...order, ...site }), /open ground/);
  assert.deepEqual([home.wood, home.gold], [80, 40]);
  assert.equal(matchState(false, enemy.id).colonies[0].mines, undefined);
  home.ally = ally.id;
  ally.ally = home.id;
  const troop = dx => ({ x: site.x + dx, y: site.y, mode: 'move', post: { x: site.x + dx, y: site.y }, hp: 60, cooldown: 5 });
  ally.soldiers.push(troop(0));
  enemy.soldiers.push(troop(0), troop(38), troop(40));
  game.t = 2.8;
  update(.1);
  assert.equal(home.mines.length, 1);
  enemy.soldiers[0] = troop(37);
  update(.15);
  assert.equal(home.mines.length, 1);
  enemy.soldiers[0] = troop(36);
  enemy.soldiers[1] = troop(-36);
  update(.05);
  update(.05);
  assert.equal(home.mines.length, 0);
  assert.equal(game.blasts.length, 1);
  assert.deepEqual(enemy.soldiers.map(s => s.hp), [24, 24, 60]);
  assert.equal(ally.soldiers[0].hp, 60);
});

test('each seed places fresh terrain and accessible supplies without changing the resource budget', () => {
  const first = seededMatch(1).game;
  const second = seededMatch(2).game;
  assert.notDeepEqual(first.ridges, second.ridges);
  assert.notDeepEqual(first.rivers, second.rivers);
  assert.notDeepEqual(first.bridges, second.bridges);
  assert.deepEqual(first.ridges, seededMatch(1).game.ridges);
  for (const kind of ['food', 'gold', 'wood']) {
    const positions = game => game.deposits[kind].map(({ x, y }) => [x, y]);
    assert.notDeepEqual(positions(first), positions(second));
  }
  const layouts = new Set();
  const southernSupplies = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { game, matchState } = seededMatch(seed);
    const state = matchState(true);
    const [, channel] = state.rivers;
    layouts.add(`${channel.left === 0}:${channel.right === 1200}`);
    for (const kind of ['food', 'gold']) {
      if (game.deposits[kind].slice(3).some(s => s.y > channel.bottom)) southernSupplies.add(kind);
    }
    assert.deepEqual(state.remaining, { food: 8700, gold: 4050, wood: 6230 });
    assert.equal(state.treesStanding, 435);
    for (const [i, town] of game.colonies.entries()) {
      assert.equal(town.routes.food[0].id, `food-${i}`);
      assert.equal(town.routes.gold[0].id, `gold-${i}`);
    }
    const blocked = [...game.plots, ...state.rivers];
    for (const { x, y } of state.sites) {
      assert.ok(!blocked.some(p => x >= p.left && x <= p.right && y >= p.top && y <= p.bottom));
    }
  }
  assert.equal(layouts.size, 3);
  assert.equal(southernSupplies.size, 2);
});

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

test('commanders build distinct economies and replay a complete battle deterministically', () => {
  const match = seededMatch(1);
  const replay = seededMatch(1);
  for (let tick = 0; tick < 500; tick++) match.update(0.05);
  assert.equal(replay.matchState().treesStanding, 435);
  const opening = match.matchState(true);
  assert.equal(opening.phase, 'war');
  assert.equal(opening.treesStanding, 431);
  assert.deepEqual(opening.remaining, { wood: 6170, food: 8250, gold: 3940 });
  for (let tick = 0; tick < 500; tick++) replay.update(0.05);
  assert.deepEqual(replay.matchState(true), opening);

  for (let tick = 500; tick < 75 * 20; tick++) match.update(0.05);
  assert.deepEqual(match.matchState().colonies.map(c => [c.id, c.villagers]), [['jpm', 9], ['koxa', 8], ['bbs', 9]]);

  for (let tick = 75 * 20; tick < 1200 * 20 && !match.game.over; tick++) match.update(0.05);
  const end = match.matchState();
  assert.equal(end.phase, 'finished');
  assert.deepEqual(end.colonies.filter(c => c.hp > 0).map(c => c.id), [end.recap.winner]);
  assert.ok(end.treesStanding < opening.treesStanding);
  for (let tick = 500; tick < 1200 * 20 && !replay.game.over; tick++) replay.update(0.05);
  assert.deepEqual(replay.matchState(), end);
});

test('dwindling home supplies shift late-game spending to escorted siege before the deposits run out', () => {
  const { game, matchState } = seededMatch(1);
  const [town, rival] = game.colonies;
  town.age = 2;
  town.villagers.push(...rival.villagers.splice(0, 3).map(v => ({ ...v, x: town.x, y: town.y })));
  const guard = type => ({ type, hp: 90, mode: 'guard', x: town.x, y: town.y });
  town.soldiers.push(guard('unique'), guard('unique'), guard('siege'));
  const plan = () => matchState().colonies[0].plan;
  assert.equal(plan().production, 'age');
  town.routes.food[0].remaining = 120;
  assert.equal(plan().production, 'age');
  town.routes.gold[0].remaining = 50;
  assert.equal(plan().production, 'soldier');
  assert.equal(plan().type, 'siege');
  town.lastRecruitAt = 0;
  game.t = 29.95;
  assert.equal(plan().objective, 'muster');
  game.t = 30;
  assert.equal(plan().objective, 'attack');
  town.queue.push({ kind: 'soldier', left: 1 });
  assert.equal(plan().objective, 'muster');
  town.queue.pop();
  town.soldiers.push(guard('siege'));
  assert.notEqual(plan().type, 'siege');
  assert.equal(plan().objective, 'attack');
  town.routes.food[0].remaining = town.routes.gold[0].remaining = 0;
  town.villagers.length = 4;
  assert.equal(plan().production, 'villager');
});

test('JPMorgan screens its rams with spears against spotted cavalry', () => {
  const { game, matchState } = seededMatch(2);
  const [town, rival] = game.colonies;
  town.age = 2;
  const guard = type => ({ type, hp: 90, mode: 'guard', x: town.x, y: town.y });
  town.soldiers.push(guard('unique'), guard('spear'), guard('siege'));
  const recruit = () => matchState().colonies[0].plan.type;
  assert.equal(recruit(), 'siege');
  for (const id of ['first', 'second']) town.intel.troops.set(id, { owner: rival.id, role: 'cavalry' });
  assert.equal(recruit(), 'spear');
  town.soldiers.push(guard('spear'));
  assert.equal(recruit(), 'siege');
});

test('Billboard builds an early watchtower and reacts to an approach only once spotted', () => {
  const { game, update, matchState } = seededMatch(1);
  const [enemy, , town] = game.colonies;
  Object.assign(town, { age: 1, thinkIn: 0 });
  town.soldiers.push({ mode: 'guard', x: town.x, y: town.y + gateOffset, gx: town.x, gy: town.y + gateOffset, hp: 60, cooldown: 1 });
  update(.05);
  assert.equal(town.posts.length, 1);
  const post = town.posts[0];
  const angle = Math.atan2(post.y - town.y, post.x - town.x);
  enemy.soldiers.push({ mode: 'attack', targetId: town.id, hp: 90, x: town.x + 270 * Math.cos(angle), y: town.y + 270 * Math.sin(angle) });
  assert.equal(matchState().colonies[2].defending, false);
  post.buildLeft = 0;
  assert.equal(matchState().colonies[2].defending, true);
});

test('an army on the march keeps saving for a nearly funded Imperial upgrade', () => {
  const { game, matchState, update } = seededMatch(1);
  const [town, rival] = game.colonies;
  Object.assign(town, { age: 2, food: 350, wood: 200, gold: 250, plan: { production: 'age' } });
  town.villagers.push(...rival.villagers.splice(0, 3));
  for (let i = 0; i < 3; i++) town.soldiers.push({ hp: 90, mode: 'attack', targetId: rival.id, x: town.x, y: town.y });
  assert.equal(matchState().colonies[0].plan.production, 'age');
  town.food = 400;
  town.thinkIn = 0;
  update(.05);
  assert.ok(matchState().colonies[0].advancingSeconds > 0);
});

test('built-in commanders negotiate a truce and complete a resource exchange', () => {
  const { game, update } = seededMatch(1);
  let truce = false;
  for (let i = 0; i < 5 * 60 * 20 && !game.over; i++) {
    update(.05);
    if (game.colonies.some(c => c.truce)) truce = true;
    if (game.log.some(line => line.includes(' traded '))) break;
  }
  assert.ok(truce);
  assert.ok(game.log.some(line => line.includes(' traded ')));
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
  assert.match(command({ ...pair, action: 'attack' }), /Betray/);
  assert.equal(command({ ...pair, action: 'betray' }), undefined);
  assert.match(command({ ...pair, action: 'ally' }), /cannot form/);
  assert.deepEqual(matchState().colonies[0].betrayedBy, ['bbs']);
});

test('truce requires consent, cancels targeting only between signers and expires', () => {
  const { game, command, matchState, update } = createMatch({ player: null, controller: 'agent' });
  const pair = { colony: 'jpm', target: 'koxa' };
  const [home, rival, third] = matchState().colonies;
  const tower = { colony: home.id, action: 'tower', focus: rival.workers[0].id };
  assert.match(command(tower), /exposed/);
  for (const { x, y } of [rival, third]) {
    const post = { x: x - 180, y: y + 55 };
    game.colonies[0].soldiers.push({ ...post, post, mode: 'move', type: 'scout', hp: 50, cooldown: 0 });
  }
  assert.equal(command(tower), undefined);
  assert.equal(command({ ...pair, action: 'truce' }), undefined);
  assert.equal(command(tower), undefined);
  assert.match(command({ colony: 'koxa', target: 'jpm', action: 'ally' }), /Decline/);
  assert.equal(command({ colony: 'koxa', target: 'jpm', action: 'truce' }), undefined);
  assert.equal(matchState().colonies[0].towerTarget, null);
  assert.match(command(tower), /hostile/);
  assert.match(command({ ...pair, action: 'attack' }), /truce/);
  assert.equal(command({ ...tower, focus: third.workers[0].id }), undefined);
  for (let i = 0; i < 180; i++) update(.25);
  Object.assign(game.colonies[0].soldiers[0], { x: game.colonies[1].villagers[0].x, y: game.colonies[1].villagers[0].y });
  assert.equal(command(tower), undefined);
  assert.equal(matchState().colonies[1].truce, null);
});

test('accepted trades send two wagons and only credit cargo at the destination', () => {
  const { game, command, matchState, update } = createMatch({ player: null, controller: 'agent' });
  for (const team of matchState().colonies) {
    assert.equal(command({ colony: team.id, action: 'shelter', units: team.workers.map(v => v.id) }), undefined);
  }
  const offer = { colony: 'jpm', target: 'koxa', action: 'trade', give: 'wood', want: 'food' };
  const accept = { colony: 'koxa', target: 'jpm', action: 'acceptTrade' };
  const stock = () => matchState().colonies.map(c => [c.food, c.wood, c.gold]);
  const before = stock();
  assert.match(command({ ...offer, give: 'hp' }), /different resources/);
  assert.match(command({ ...offer, give: 'food' }), /different resources/);
  assert.equal(command(offer), undefined);
  assert.match(command({ ...accept, colony: 'bbs' }), /No matching/);
  assert.deepEqual(stock(), before);
  assert.deepEqual(matchState().wagons, []);
  assert.equal(command(accept), undefined);
  assert.match(command(accept), /No matching/);
  const post = { x: game.colonies[1].x - 190, y: game.colonies[1].y + 55 };
  game.colonies[0].soldiers.push({ ...post, post, mode: 'move', type: 'scout', hp: 50, cooldown: 0 });
  assert.equal(command({ colony: 'jpm', action: 'tower', focus: matchState().colonies[1].workers[0].id }), undefined);
  for (let i = 0; i < 20; i++) update(.25);
  const [east, west] = matchState().wagons;
  assert.deepEqual([east.from, east.to, east.resource], ['jpm', 'koxa', 'wood']);
  assert.deepEqual([west.from, west.to, west.resource], ['koxa', 'jpm', 'food']);
  assert.ok(east.x > game.colonies[0].x && west.x < game.colonies[1].x);
  assert.deepEqual(stock(), [[150, 75, 50], [125, 100, 50], [150, 100, 50]]);
  // The crossing times differ when the bridge is off-center.
  const [bridge] = matchState().bridges;
  const crossed = new Set();
  for (let i = 0; i < 64; i++) {
    update(.25);
    for (const w of game.wagons) {
      if (Math.abs(w.guide.x - bridge.x) >= 18) continue;
      assert.ok(Math.abs(w.guide.y - bridge.y) <= 16);
      if (w.guide.x === bridge.x) {
        assert.equal(w.guide.y, bridge.y + (w.from.id === 'jpm' ? 10 : -10));
        crossed.add(w.from.id);
      }
    }
  }
  assert.equal(crossed.size, 2);
  assert.deepEqual(matchState().wagons, []);
  assert.ok(matchState().colonies[0].tradedAt.koxa > 5);
  assert.deepEqual(stock(), [[175, 75, 50], [125, 125, 50], [150, 100, 50]]);
});

test('a blockade alone cannot end a match while recruitment resources remain', () => {
  const { game, update } = seededMatch(1);
  update(.05);
  for (const town of game.colonies) {
    Object.assign(town, { gold: 0, blockaded: true });
  }
  update(.05);
  assert.equal(game.over, false);
  for (const mine of game.deposits.gold) mine.remaining = 0;
  update(.05);
  assert.equal(game.over, true);
  assert.match(game.log[0], /Stalemate/);
});

test('workers recheck bridge danger even when the straight line misses the threat', () => {
  const { game } = createMatch({ player: null, random: () => .8 });
  const [home] = game.colonies;
  const [bridge] = game.bridges;
  const start = { x: bridge.x - 80, y: bridge.y - 80 };
  const end = { x: bridge.x + 80, y: start.y };
  home.threats = [];
  assert.equal(dangerousTrip(game, home, start, end), false);
  home.threats.push({ ...bridge, radius: 30 });
  assert.equal(dangerousTrip(game, home, start, end), true);
  assert.equal(dangerousTrip(game, home, start, end, true), true);
});

test('troops and workers cross at bridges, including when their destination is off the road', () => {
  for (const [id, x, y, index, draw] of [
    ['jpm', 750, 80, 0, .8], ['jpm', 220, 510, 1, .8], ['koxa', 980, 510, 2, .8],
    ['jpm', 530, 492, 1, .2], ['koxa', 670, 492, 2, .5],
  ]) {
    const { game, command, update } = createMatch({ player: null, controller: 'agent', random: () => draw });
    const bridge = game.bridges[index];
    const town = game.colonies.find(c => c.id === id);
    Object.assign(town, { age: 1, gateHp: 220 });
    assert.equal(command({ colony: id, action: 'soldier' }), undefined);
    for (let i = 0; i < 16; i++) update(.25);
    const travelers = [town.soldiers[0], town.villagers[0]];
    const move = { colony: id, action: 'move', units: travelers.map(v => v.id) };
    assert.match(command({ ...move, x: game.bridges[0].x, y: 100 }), /open ground/);
    assert.match(command({ ...move, x: 600, y: game.rivers[1].top + 10 }), /open ground/);
    assert.equal(command({ ...move, x, y }), undefined);
    const crossed = new Set();
    for (let i = 0; i < 400; i++) {
      update(.05);
      for (const v of travelers) {
        if (game.rivers.some(r => v.y > r.top && v.y < r.bottom && v.x > r.left && v.x < r.right)) {
          assert.ok(Math.abs(v.x - bridge.x) <= 18 && Math.abs(v.y - bridge.y) <= 18);
          crossed.add(v);
        }
      }
    }
    assert.equal(crossed.size, 2);
    for (const v of travelers) assert.ok(Math.hypot(v.x - x, v.y - y) < 4);
  }
});

test('a pending trade cannot overdraw supplies or settle after expiry', () => {
  const { command, matchState, update } = createMatch({ player: null, controller: 'agent' });
  const accept = { colony: 'koxa', target: 'jpm', action: 'acceptTrade' };
  assert.equal(command({ colony: 'jpm', target: 'koxa', action: 'trade', give: 'food', want: 'gold' }), undefined);
  for (let i = 0; i < 3; i++) assert.equal(command({ colony: 'jpm', action: 'villager' }), undefined);
  const before = matchState();
  assert.match(command(accept), /enough stock/);
  assert.deepEqual(matchState(), before);
  for (let i = 0; i < 80; i++) update(.25);
  assert.match(command(accept), /No matching/);
});

test('workforce targets split free workers and preserve individual orders', () => {
  const { command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const allocate = allocation => command({ colony: 'jpm', action: 'allocate', allocation });
  const split = { food: 25, wood: 50, gold: 25 };
  assert.equal(allocate(split), undefined);
  assert.match(allocate({ ...split, food: 26 }), /100/);
  assert.match(allocate({ food: 24.5, wood: 50.5, gold: 25 }), /whole/);
  update(.05);
  const town = matchState().colonies[0];
  assert.deepEqual(town.allocation, split);
  assert.deepEqual(town.workers.map(v => v.task).sort(), ['food', 'gold', 'wood', 'wood']);
  assert.equal(command({ colony: 'jpm', action: 'shelter', units: [town.workers[0].id] }), undefined);
  assert.equal(allocate({ food: 0, wood: 0, gold: 100 }), undefined);
  update(.05);
  const workers = matchState().colonies[0].workers;
  assert.equal(workers[0].order, 'shelter');
  assert.ok(workers.slice(1).every(v => v.task === 'gold'));
  assert.equal(allocate(), undefined);
  assert.ok(matchState().colonies[0].allocation.food > 0);
});

const jpmPost = { colony: 'jpm', action: 'archery', x: 365, y: 205 };

test('the built-in commander reinforces a threatened tower through its entrance', () => {
  const { game, command, update } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [home, rival] = game.colonies;
  Object.assign(home, { age: 1, gateHp: 220, thinkIn: 0 });
  assert.equal(command(jpmPost), undefined);
  home.posts[0].buildLeft = 0;
  const worker = home.villagers[0];
  const start = { x: 335, y: 213 };
  Object.assign(worker, start, { guide: { ...start } });
  const threat = { x: 490, y: 205 };
  rival.soldiers.push({ ...threat, mode: 'move', post: threat, hp: 90, cooldown: 5 });
  assert.equal(command({ action: 'release', colony: home.id }), undefined);
  for (let i = 0; i < 11; i++) update(.05);
  assert.equal(worker.order?.post, home.posts[0]);
  assert.equal(worker.state, 'sheltered');
});

test('a soldier and a worker reroute around a new tower and the landmark behind it', () => {
  const { game, command, update } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town] = game.colonies;
  town.age = 1;
  assert.equal(command({ colony: town.id, action: 'soldier' }), undefined);
  for (let i = 0; i < 16; i++) update(.25);
  const soldier = town.soldiers[0], worker = town.villagers[0];
  Object.assign(soldier, { x: 365, y: 236 });
  Object.assign(worker, { x: 365, y: 236, guide: { x: 365, y: 236 }, carry: 0 });
  const move = { colony: town.id, action: 'move', units: [soldier.id, worker.id], x: 365, y: 100 };
  assert.equal(command(move), undefined);
  update(.05);
  assert.equal(command(jpmPost), undefined);
  for (let i = 0; i < 120; i++) {
    update(.05);
    for (const { x, y } of [soldier, worker]) {
      assert.ok(Math.abs(x - 365) >= 17 || Math.abs(y - 205) >= 15, 'inside tower');
      assert.ok(Math.abs(x - 365) >= 24 || Math.abs(y - 145) >= 21, 'inside landmark');
    }
  }
  for (const unit of [soldier, worker]) assert.ok(Math.hypot(unit.x - move.x, unit.y - move.y) < 4);
});

test('tower work pauses without a builder, resumes with a replacement and repairs after danger', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town] = game.colonies;
  town.age = 1;
  town.gateHp = 220;
  town.wood = 60;
  const order = (action, units) => command({ colony: 'jpm', action, units });
  assert.equal(command(jpmPost), undefined);
  const [post] = town.posts;
  update(.1);
  assert.equal(post.buildLeft, 6);
  for (let i = 0; i < 80 && post.buildLeft > 5; i++) update(.1);
  assert.ok(post.buildLeft > 0 && post.buildLeft <= 5);
  const left = post.buildLeft;
  const builder = matchState().colonies[0].posts[0].worker;
  const ids = town.villagers.map(v => v.id);
  assert.equal(order('shelter', ids), undefined);
  for (let i = 0; i < 80; i++) update(.1);
  assert.equal(post.buildLeft, left);
  const replacement = ids.find(id => id !== builder);
  assert.equal(order('auto', [replacement]), undefined);
  update(.1);
  assert.equal(matchState().colonies[0].posts[0].worker, replacement);
  for (let i = 0; i < 120; i++) update(.1);
  assert.equal(post.buildLeft, 0);
  post.hp -= 5;
  post.hitAt = game.t;
  for (let i = 0; i < 29; i++) update(.1);
  assert.equal(post.hp, 115);
  for (let i = 0; i < 120; i++) update(.1);
  assert.equal(post.hp, 120);
  assert.equal(matchState().colonies[0].posts[0].worker, undefined);
});

test('an exposed worker takes cargo into the nearer tower and returns after danger', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town] = game.colonies;
  Object.assign(town, { age: 1, gateHp: 220 });
  assert.equal(command(jpmPost), undefined);
  const [post] = town.posts;
  post.buildLeft = 0;
  const [worker] = town.villagers;
  const nearby = { x: post.x + 10, y: post.y };
  Object.assign(worker, { ...nearby, guide: nearby, task: 'gold', carry: 10, hitAt: 0 });
  update(.25);
  const sheltered = matchState().colonies[0].workers[0];
  assert.equal(sheltered.postId, post.id);
  assert.equal(sheltered.emergency, true);
  assert.equal(sheltered.carry, 10);
  for (let i = 0; i < 12; i++) update(.25);
  assert.equal(worker.order, null);
  assert.equal(worker.state, 'home');
});

test('a guard escorts a contested harvest and leaves when the worker stands down', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town, rival] = game.colonies;
  Object.assign(town, { age: 1, gateHp: 220 });
  assert.equal(command({ colony: 'jpm', action: 'soldier' }), undefined);
  for (let i = 0; i < 16; i++) update(.25);
  const units = [town.villagers.find(v => !v.carry).id];
  const site = game.deposits.food[3];
  Object.assign(rival.villagers[0], { x: 300, y: 200, site });
  assert.equal(command({ colony: 'jpm', action: 'gather', units, resource: 'food', site: site.id }), undefined);
  update(.25);
  assert.deepEqual(matchState().colonies[0].escort, { worker: units[0], site: site.id, soldier: town.soldiers[0].id });
  assert.equal(command({ colony: 'jpm', action: 'shelter', units }), undefined);
  update(.25);
  assert.equal(matchState().colonies[0].escort, null);
});

test('a post needs open land, finishes before firing and respects truces', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town, rival] = game.colonies;
  const build = jpmPost;
  assert.match(command(build), /Feudal/);
  town.age = 1;
  town.wood = 120;
  assert.match(command({ ...build, x: town.x, y: town.y }), /open land/);
  assert.match(command({ ...build, x: undefined }), /open land/);
  assert.equal(command(build), undefined);
  assert.match(command(build), /open land/);
  assert.equal(town.wood, 60);
  const post = matchState().colonies[0].posts[0];
  assert.deepEqual([post.x, post.y, post.buildingSeconds], [build.x, build.y, 6]);
  rival.age = 1;
  assert.match(command({ ...build, colony: rival.id }), /open land/);
  // Outside the town's range, but within the new post's range.
  const point = { x: post.x + 130, y: post.y };
  const scout = { ...point, post: point, mode: 'move', hp: 100, cooldown: 0 };
  rival.soldiers.push(scout);
  for (let i = 0; i < 32 && !town.villagers.some(v => v.state === 'build'); i++) update(.25);
  assert.ok(town.villagers.some(v => v.state === 'build'));
  for (let i = 0; i < 22; i++) update(.25);
  assert.equal(scout.hp, 100);
  update(.25);
  assert.equal(scout.hp, 96);
  assert.equal(game.arrows[0].x1, post.x);
  assert.equal(matchState().colonies[0].posts[0].buildingSeconds, 0);
  assert.equal(command({ colony: 'jpm', action: 'truce', target: 'koxa' }), undefined);
  assert.equal(command({ colony: 'koxa', action: 'truce', target: 'jpm' }), undefined);
  for (let i = 0; i < 28; i++) update(.25);
  assert.equal(scout.hp, 96);
});

test('age upgrades extend tower fire, preserve damage and crews, and leave ruins alone', () => {
  const { game, command, matchState, update } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town, rival] = game.colonies;
  Object.assign(town, { age: 1, wood: 500, food: 700, gold: 400 });
  const tick = n => { for (let i = 0; i < n; i++) update(.25); };
  const posts = () => matchState().colonies[0].posts;
  const build = jpmPost;
  const advance = { colony: town.id, action: 'age' };
  assert.equal(command(build), undefined);
  tick(48);
  assert.equal(command({ colony: town.id, action: 'shelter', units: town.villagers.slice(1).map(v => v.id) }), undefined);
  town.posts[0].hp -= 30;
  assert.equal(command({ colony: town.id, action: 'garrison', units: [town.villagers[0].id] }), undefined);
  const point = { x: build.x + 150, y: build.y };
  const enemy = { ...point, post: point, mode: 'move', hp: 100, cooldown: 0 };
  rival.soldiers.push(enemy);
  assert.equal(command(advance), undefined);
  tick(31);
  assert.equal(enemy.hp, 100);
  tick(1);
  assert.equal(enemy.hp, 95);
  assert.equal(posts()[0].hp, 130);
  assert.equal(posts()[0].sheltered, 1);
  assert.equal(command({ ...build, ...matchState().colonies[0].postSite }), undefined);
  assert.equal(posts()[1].hp, 160);
  town.posts[1].hp = 0;
  enemy.x = point.x = build.x + 160;
  assert.equal(command(advance), undefined);
  tick(31);
  assert.equal(enemy.hp, 95);
  tick(1);
  assert.equal(enemy.hp, 89);
  assert.deepEqual(posts().map(p => [p.name, p.hp, p.maxHp, p.fireRateBonusPercent]), [['Imperial tower', 170, 200, 25]]);
});

test('each colony can build concurrent posts and staff them independently', () => {
  const { game, command, matchState, update } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  for (const [i, town] of game.colonies.entries()) {
    town.age = 1;
    town.wood = 180;
    const build = () => command({ colony: town.id, action: 'archery', ...matchState().colonies[i].postSite });
    for (let n = 0; n < 3; n++) assert.equal(build(), undefined);
    assert.equal(town.wood, 0);
    assert.match(build(), /60 wood/);
    assert.equal(new Set(matchState().colonies[i].posts.map(p => p.id)).size, 3);
  }
  for (let i = 0; i < 64; i++) update(.25);
  const { workers, posts } = matchState().colonies[0];
  const send = { colony: 'jpm', action: 'garrison', units: [workers[0].id] };
  assert.match(command({ ...send, postId: game.colonies[1].posts[0].id }), /completed/);
  assert.equal(command({ ...send, postId: posts[2].id }), undefined);
  assert.equal(command({ ...send, postId: posts[0].id, units: [workers[1].id, workers[2].id] }), undefined);
  for (let i = 0; i < 48; i++) update(.25);
  assert.deepEqual(matchState().colonies[0].posts.map(p => p.fireRateBonusPercent), [50, 0, 25]);
});

test('a full post fires twice as fast, protects only arrivals and releases its crew when destroyed', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [town, rival] = game.colonies;
  town.age = 1;
  town.wood = 120;
  const build = jpmPost;
  const units = town.villagers.map(v => v.id);
  const send = { colony: town.id, action: 'garrison', units };
  const snapshot = () => matchState().colonies[0];
  const tick = n => { for (let i = 0; i < n; i++) update(.25); };
  assert.equal(command(build), undefined);
  assert.match(command(send), /completed/);
  assert.equal(command({ colony: town.id, action: 'villager' }), undefined);
  tick(48);
  assert.equal(command(send), undefined);
  assert.match(command({ ...send, units: [town.villagers[4].id] }), /holds/);
  assert.equal(snapshot().posts[0].freeSlots, 0);
  tick(1);
  assert.equal(snapshot().posts[0].fireRateBonusPercent, 0);
  tick(40);
  assert.equal(snapshot().posts[0].sheltered, 4);
  assert.equal(snapshot().posts[0].fireRateBonusPercent, 100);
  assert.equal(snapshot().fireRateBonusPercent, 0);
  const point = { x: build.x + 130, y: build.y };
  const scout = { ...point, id: 'scout', post: point, gx: point.x, gy: point.y, mode: 'move', hp: 100, maxHp: 100, cooldown: 0, dmg: 30 };
  rival.soldiers.push(scout);
  const focus = { colony: rival.id, action: 'focus', units: [scout.id], focus: units[0] };
  assert.match(command(focus), /exposed/);
  tick(5);
  assert.equal(scout.hp, 92);
  assert.equal(command({ ...send, action: 'auto', units: [units[0]] }), undefined);
  assert.equal(snapshot().posts[0].fireRateBonusPercent, 75);
  assert.equal(command({ ...focus, focus: town.posts[0].id }), undefined);
  tick(32);
  assert.equal(snapshot().posts.length, 0);
  assert.ok(snapshot().workers.every(v => !v.postId));
  assert.equal(command(build), undefined);
  assert.match(command(send), /completed/);
  const hp = scout.hp;
  tick(10);
  assert.equal(scout.hp, hp);
});

test('tower crews flee at 15% health or on a lethal hit and survive the exit', () => {
  for (const damage of [102, 150]) {
    const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
    const [town, rival] = game.colonies;
    Object.assign(town, { age: 1, wood: 120 });
    const tick = n => { for (let i = 0; i < n; i++) update(.25); };
    assert.equal(command(jpmPost), undefined);
    tick(48);
    const post = town.posts[0];
    const send = { colony: town.id, action: 'garrison', units: town.villagers.map(v => v.id) };
    assert.equal(command(send), undefined);
    tick(40);
    assert.ok(town.villagers.every(v => v.state === 'sheltered'));
    const attacker = { id: 'raider', x: post.x + 10, y: post.y, mode: 'focus', focus: post.id, hp: 100, maxHp: 100, cooldown: 0, dmg: damage };
    rival.soldiers.push(attacker);
    tick(1);
    assert.equal(post.hp, damage === 102 ? 18 : 0);
    if (post.hp) assert.equal(matchState().colonies[0].posts[0].freeSlots, 0);
    assert.match(command(send), /15%/);
    assert.ok(town.villagers.every(v => v.state === 'retreat' && v.order.action === 'shelter'));
    assert.match(command({ colony: rival.id, action: 'focus', units: [attacker.id], focus: send.units[0] }), /exposed/);
    tick(5);
    assert.equal(post.hp, 0);
    assert.equal(town.villagers.length, 4);
    assert.ok(town.villagers.every(v => v.hp === 25 && v.x < post.x));
  }
});

test('outnumbered wounded troops break, but nearby victories restore morale', () => {
  for (const win of [false, true]) {
    const { game, update, command, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
    const [home, rival] = game.colonies;
    home.age = rival.age = 1;
    for (const colony of ['jpm', 'koxa', 'koxa']) assert.equal(command({ colony, action: 'soldier' }), undefined);
    for (let i = 0; i < 32; i++) update(.25);
    const soldier = home.soldiers[0];
    Object.assign(soldier, { x: 410, y: 260, hp: 20, morale: win ? 40 : 30 });
    for (const enemy of rival.soldiers) Object.assign(enemy, { x: 415, y: 260, cooldown: 5, hp: 1 });
    assert.equal(command({ colony: home.id, action: 'attack', target: rival.id }), undefined);
    home.nextMorale = game.t;
    update(.05);
    const troop = matchState().colonies[0].troops[0];
    assert.equal(troop.mode, win ? 'attack' : 'retreat');
    assert.equal(troop.morale, win ? 57 : 22);
  }
});

test('building arrows hit a covered ram for a quarter of normal damage, rounded up', () => {
  for (const [type, damage] of [['siege', 3], ['infantry', 9]]) {
    const { game, command, update } = createMatch({ player: null, controller: 'agent', random: () => .5 });
    const [attacker, town] = game.colonies;
    town.age = 1;
    attacker.age = 2;
    assert.equal(command({ colony: attacker.id, action: 'soldier', type }), undefined);
    for (let i = 0; i < 16; i++) update(.25);
    const soldier = attacker.soldiers[0];
    Object.assign(soldier, { x: town.x, y: town.y + gateOffset });
    update(.05);
    assert.equal(soldier.maxHp - soldier.hp, damage);
  }
});

test('a unique guard can lead a last stand at lower morale, but a broken guard cannot', () => {
  for (const [type, morale, seconds] of [['unique', 49, 0], ['unique', 50, 12], ['infantry', 50, 0], ['infantry', 75, 12]]) {
    const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
    const [attacker, town] = game.colonies;
    town.age = attacker.age = 1;
    assert.equal(command({ colony: town.id, action: 'soldier', type }), undefined);
    assert.equal(command({ colony: attacker.id, action: 'soldier', type: 'siege' }), undefined);
    for (let i = 0; i < 16; i++) update(.25);
    Object.assign(town, { gateHp: 0, hp: 260 });
    town.soldiers[0].morale = morale;
    Object.assign(attacker.soldiers[0], { x: town.x, y: town.y + gateOffset });
    assert.equal(command({ colony: attacker.id, action: 'attack', target: town.id }), undefined);
    update(.05);
    assert.equal(matchState().colonies[1].lastStandSeconds, seconds);
  }
});

test('a breached town evacuates to a safe tower, rallies once and loses its posts on defeat', () => {
  const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [home, rival] = game.colonies;
  home.age = rival.age = 1;
  assert.equal(command(jpmPost), undefined);
  assert.equal(command({ colony: rival.id, action: 'soldier', type: 'siege' }), undefined);
  for (let i = 0; i < 48; i++) update(.25);
  Object.assign(home, { gateHp: 0, hp: 260, nextSurvey: 0 });
  const [keeper, ...workers] = home.villagers;
  assert.equal(command({ colony: home.id, action: 'shelter', units: [keeper.id] }), undefined);
  for (const v of home.villagers) {
    const point = { x: home.x, y: home.y + gatePath };
    Object.assign(v, point, { guide: point, state: 'sheltered' });
    if (v !== keeper) v.order = { action: 'shelter', emergency: true };
  }
  const ram = rival.soldiers[0];
  Object.assign(ram, { x: home.x - 3, y: home.y + gateOffset, hp: 500, maxHp: 500 });
  assert.equal(command({ colony: rival.id, action: 'attack', target: home.id }), undefined);
  update(.05);
  assert.equal(matchState().colonies[0].lastStandSeconds, 12);
  update(.25);
  assert.ok(workers.every(v => v.order.post === home.posts[0] && v.state === 'retreat'));
  assert.equal(matchState().colonies[0].posts[0].freeSlots, 1);
  assert.equal(keeper.state, 'sheltered');
  for (let i = 0; i < 13; i++) update(.25);
  assert.equal(matchState().colonies[0].posts[0].sheltered, 3);
  assert.equal(matchState().colonies[0].lastStandSeconds, 9);
  for (let i = 0; i < 30; i++) update(.25);
  assert.equal(home.alive, false);
  assert.equal(home.posts[0].hp, 0);
});

test('a siege appeal brings a two-guard counterattack and betrayal redirects revenge', () => {
  const { game, command, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [home, rival, ally] = game.colonies;
  home.age = ally.age = 1;
  home.raidedAt[rival.id] = game.t;
  rival.soldiers.push({ hp: 50, mode: 'attack', targetId: home.id, x: home.x, y: home.y + 50 });
  for (let i = 0; i < 2; i++) ally.soldiers.push({ hp: 50, mode: 'guard', x: ally.x, y: ally.y });
  const offer = matchState().colonies[0].diplomaticMove;
  assert.deepEqual(offer, { action: 'ally', target: ally.id });
  assert.equal(command({ colony: home.id, ...offer }), undefined);
  const answer = matchState().colonies[2].diplomaticMove;
  assert.deepEqual(answer, { action: 'ally', target: home.id });
  assert.equal(command({ colony: ally.id, ...answer }), undefined);
  assert.equal(matchState().colonies[2].raidTarget, rival.id);
  assert.equal(command({ colony: home.id, action: 'betray', target: ally.id }), undefined);
  const plan = matchState().colonies[2].plan;
  assert.equal(plan.tactic, 'Retaliation');
  assert.equal(plan.target, home.id);
});

test('a scout report of a larger rival can persuade an ally beyond sight', () => {
  const { game, matchState, command } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [home, rival, ally] = game.colonies;
  for (let i = 0; i < 3; i++) rival.soldiers.push({ hp: 60, mode: 'guard', x: home.x + 150, y: home.y });
  const offer = matchState().colonies[0].diplomaticMove;
  assert.deepEqual(offer, { action: 'ally', target: ally.id });
  assert.equal(command({ colony: home.id, ...offer }), undefined);
  const view = matchState(false, ally.id);
  assert.deepEqual(view.colonies[1].troops, []);
  assert.deepEqual(view.colonies[2].diplomaticMove, { action: 'ally', target: home.id });
});

test('a march of three alerts an ally to a betrayal opportunity unless a shipment built trust', () => {
  for (const [march, trade, betrayal] of [[2, false, false], [3, false, true], [3, true, false]]) {
    const { game, command, update, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
    const [home, ally] = game.colonies;
    for (const town of [home, ally]) {
      Object.assign(town, { age: 2, food: 1000, gold: 1000 });
      assert.equal(command({ colony: town.id, action: 'ally', target: town === home ? ally.id : home.id }), undefined);
      for (let i = 0; i < (town === home ? 5 : march); i++) assert.equal(command({ colony: town.id, action: 'soldier' }), undefined);
    }
    if (trade) {
      assert.equal(command({ colony: home.id, action: 'trade', target: ally.id, give: 'food', want: 'gold' }), undefined);
      assert.equal(command({ colony: ally.id, action: 'acceptTrade', target: home.id }), undefined);
    }
    for (let i = 0; i < 125; i++) update(.25);
    assert.equal(command({ colony: ally.id, action: 'attack', target: 'bbs' }), undefined);
    assert.equal(matchState().colonies[0].diplomaticMove?.action === 'betray', betrayal);
    assert.equal(command({ colony: home.id, action: 'release' }), undefined);
    for (let i = 0; i < 6; i++) update(.25);
    assert.equal(home.ally, betrayal ? null : ally.id);
    assert.equal(home.soldiers.filter(s => s.targetId === ally.id).length, betrayal ? 5 : 0);
  }
});

test('computer weighs the offered resources and refuses to give up scarce stock', () => {
  for (const [give, want, answer] of [['gold', 'wood', 'acceptTrade'], ['wood', 'gold', 'decline']]) {
    const { command, matchState, update } = createMatch({ player: 'jpm', random: () => .5 });
    assert.equal(command({ colony: 'jpm', target: 'koxa', action: 'trade', give, want }), undefined);
    assert.equal(matchState().colonies[1].diplomaticMove.action, answer);
    for (let i = 0; i < 4; i++) update(.25);
    assert.equal(matchState().colonies[0].offer, null);
    assert.equal(matchState().colonies[0].gold, answer === 'decline' ? 50 : 25);
  }
});

test('a scout reveals a capital and troops, then leaves stale intelligence rather than live enemy data', () => {
  const { command, update, game, matchState } = createMatch({ player: null, controller: 'agent', random: () => .5 });
  const [home, rival] = game.colonies;
  home.age = rival.age = 1;
  const intel = () => matchState(false, home.id);
  const tick = n => { for (let i = 0; i < n; i++) update(.25); };
  assert.equal(intel().colonies[1].hp, null);
  assert.equal(intel().colonies[1].food, undefined);
  assert.equal(command({ colony: 'jpm', action: 'soldier', type: 'scout' }), undefined);
  assert.equal(command({ colony: 'koxa', action: 'soldier', type: 'cavalry' }), undefined);
  tick(16);
  const move = { colony: 'jpm', action: 'move', units: [home.soldiers[0].id], y: rival.y + 55 };
  assert.equal(command({ ...move, x: rival.x - 190 }), undefined);
  tick(36);
  assert.equal(intel().colonies[1].inSight, true);
  assert.equal(intel().colonies[1].troops[0].type, 'cavalry');
  assert.equal(intel().colonies[0].plan.type, 'spear');
  assert.equal(command({ ...move, x: 320 }), undefined);
  tick(16);
  rival.hp = 123;
  assert.equal(intel().colonies[1].hp, 900);
  assert.deepEqual(intel().colonies[1].troops, []);
  assert.equal(intel().tracks[0].owner, 'koxa');
  tick(104);
  assert.deepEqual(intel().tracks, []);
  assert.equal(matchState().colonies[1].hp, 123);
});

test('training rejects unknown classes before payment and spears counter cavalry in combat', () => {
  for (const [type, expected] of [['infantry', 9], ['cavalry', 18]]) {
    const sounds = [];
    const { command, update, game } = createMatch({ player: null, controller: 'agent', onSound: cue => sounds.push(cue) });
    const [home, rival] = game.colonies;
    home.age = rival.age = 1;
    assert.match(command({ colony: home.id, action: 'soldier', type: 'constructor' }), /class/);
    assert.equal(home.food, 150);
    assert.equal(command({ colony: home.id, action: 'soldier', type: 'spear' }), undefined);
    assert.equal(command({ colony: rival.id, action: 'soldier', type }), undefined);
    for (let i = 0; i < 16; i++) update(.25);
    const target = rival.soldiers[0];
    Object.assign(home.soldiers[0], { x: 410, y: 260 });
    Object.assign(target, { x: 420, y: 260 });
    assert.equal(command({ colony: home.id, action: 'focus', units: [home.soldiers[0].id], focus: target.id }), undefined);
    assert.deepEqual(sounds, []);
    update(.05);
    assert.equal(target.maxHp - target.hp, expected);
    assert.deepEqual(sounds, ['clash']);
  }
});
