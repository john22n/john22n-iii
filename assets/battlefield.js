import * as THREE from '../three/three.module.min.js';
import { landscape, settlement, landmark, resources, treeModel } from './kingdom.js';

// Simulation coordinates (x, y) lie on the XZ plane; Y is height above the ground.
export function createBattlefield(canvas, colonies, buildingScale, sites, valley, redraw) {
  const surface = document.createElement('canvas');
  const context = surface.getContext('webgl2', { alpha: false });
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas: surface, context });
  surface.className = 'landscape';
  surface.setAttribute('aria-hidden', 'true');
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  const falling = new THREE.Group();
  scene.add(falling);
  const trees = sites.wood.map(treeModel);
  const layers = resources(sites);
  world.add(landscape(colonies, buildingScale, sites, valley), ...trees);
  for (const { group } of layers) world.add(group);
  const sun = new THREE.DirectionalLight(0xffd199, 3.55);
  sun.position.set(-290, 480, -145);
  sun.target.position.set(480, 0, 280);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -620, right: 620, top: 620, bottom: -620, far: 1900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 1.1;
  sun.shadow.bias = -0.00025;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xd9e5ff, 0xffc596, 1.55), world);

  const buildings = [];
  const towns = colonies.map((c, team) => {
    function place(group, index, dx = 0, dz = 0) {
      group.scale.setScalar(buildingScale);
      group.position.set(c.x + dx, 1.5, c.y + dz);
      group.userData = { id: c.id, index };
      buildings.push(group);
      world.add(group);
      return group;
    }
    const { town, gate, door, ramparts, banner } = settlement(team, c.color);
    place(town, -1);
    place(gate, -1);
    ramparts.forEach(part => place(part, -1));
    const upgrades = c.spots.map(([x,z], i) => place(landmark(i, c.color), i, x, z));
    return { town, gate, door, ramparts, upgrades, banner };
  });

  // Moving pieces share a draw call and don't invalidate the static shadow map.
  const block = new THREE.BoxGeometry();
  const paint = new THREE.MeshLambertMaterial();
  const matrix = new THREE.Matrix4();
  const body = new THREE.Matrix4();
  const weapon = new THREE.Matrix4();
  const stance = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const tint = new THREE.Color();
  let figures;
  // Keep armor silhouettes apart without changing pathfinding or attack range.
  function spaceSoldiers(colonies) {
    const troops = colonies.flatMap(c => c.soldiers.filter(s => s.mode !== 'heal'));
    for (const s of troops) {
      s.drawX = s.x;
      s.drawY = s.y;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < troops.length; i++) {
        const a = troops[i];
        for (let j = 0; j < i; j++) {
          const b = troops[j];
          const dx = a.drawX - b.drawX, dy = a.drawY - b.drawY;
          if (dx * dx + dy * dy >= 24 * 24) continue;
          const d = Math.hypot(dx, dy);
          const push = (24 - d) / 2;
          const x = d ? dx * push / d : push, y = d ? dy * push / d : 0;
          a.drawX += x;
          a.drawY += y;
          b.drawX -= x;
          b.drawY -= y;
        }
      }
    }
    for (const s of troops) {
      const dx = s.drawX - s.x, dy = s.drawY - s.y;
      const scale = Math.min(1, 24 / Math.hypot(dx, dy));
      s.drawX = s.x + dx * scale;
      s.drawY = s.y + dy * scale;
    }
  }

  function drawFigures(game) {
    spaceSoldiers(game.colonies);
    // Wildlife and moving building details share the figures' draw call.
    const capacity = game.colonies.reduce((n,c) => n + 15 * c.villagers.length + 36 * c.soldiers.length
      + 108, 180 + 44 * game.fallen.length + 8 * game.cuts.length);
    if (!figures || figures.instanceMatrix.count < capacity) {
      if (figures) {
        scene.remove(figures);
        figures.dispose();
      }
      figures = new THREE.InstancedMesh(block, paint, Math.max(256, capacity * 2));
      figures.frustumCulled = false;
      scene.add(figures);
    }
    let i = 0;
    function piece(x, y, z, w, h, d, color, parent, roll = 0) {
      matrix.makeRotationZ(roll).scale(size.set(w,h,d)).setPosition(x,y,z);
      if (parent) matrix.premultiply(parent);
      figures.setMatrixAt(i, matrix);
      figures.setColorAt(i++, tint.set(color));
    }
    const steel = 0xb8cddd, iron = 0x35415a, gold = 0xffc447, leather = 0x452f2b, ivory = 0xffedc9;
    function fall(age) {
      const tilt = Math.min(1, age / .48) ** 2;
      body.multiply(stance.makeRotationX(-tilt * Math.PI / 2));
      body.elements[13] += tilt * 5 - Math.max(0, age - .95) * 24;
    }
    function soldier(s, c, age = 0) {
      const samurai = c.id === 'jpm', knight = c.id === 'koxa';
      const stride = s.marching && !reducedMotion.matches ? Math.sin(s.stride / 4) : 0;
      const elapsed = s.impact ? game.t - s.impact.at : Infinity;
      const firing = !reducedMotion.matches && s.impact?.shot && elapsed < .75;
      const swing = reducedMotion.matches ? 0 : Math.max(0, 1 - elapsed / .55);
      const recoil = reducedMotion.matches ? 0 : Math.max(0, 1 - (game.t - s.hitAt) / .23);
      const forward = (firing ? -3 : 3) * swing - 3 * recoil;
      const armor = recoil > .5 ? 0xffaf71 : samurai ? 0x263959 : steel;
      body.makeRotationY(s.facing).setPosition(s.drawX + Math.sin(s.facing) * forward,
        1 + Math.abs(stride) * 1.5, s.drawY + Math.cos(s.facing) * forward);
      if (age) fall(age);
      if (age < .48) piece(s.drawX, 1.9, s.drawY, 14, .4, 10, 0x434032);
      for (const side of [-1, 1]) {
        piece(side*3, 4, side*stride*3, 4, 8, 5, leather, body);
        piece(side*3, 6, side*stride*3, 4.5, 3, 5.5, iron, body);
        piece(side*6, 16, 0, 4, 6, 9, armor, body);
        piece(side*6, 14, 0, 4.5, 2, 10, c.color, body);
      }
      piece(0, 12, 0, 10, 11, 8, c.color, body);
      piece(0, 11, 0, 11, 2, 9, leather, body);
      piece(0, 16, 0, 9, 6, 9, armor, body);
      piece(0, 14, -5, 10, 13, 2, c.color, body);
      piece(0, 22, 0, 8, 7, 8, knight ? iron : 0xf3af79, body);
      piece(0, 22, 4.6, 7, 1.5, 1, 0x211d2a, body);
      if (samurai) {
        piece(0, 26, 0, 10, 5, 10, iron, body);
        piece(0, 25, 0, 14, 2, 11, c.color, body);
        for (const side of [-1, 1]) {
          piece(side*5, 21, -1, 2, 6, 9, iron, body);
          piece(side*3, 28, 5, 2, 9, 2, gold, body, -side*.72);
        }
        for (const y of [8, 13, 16]) piece(0, y, 4.6, 10, 1, 1, gold, body);
      } else if (knight) {
        piece(0, 26, 0, 10, 5, 10, steel, body);
        piece(0, 20, 4, 9, 2, 2, steel, body);
        piece(0, 30, -2, 3, 5, 10, c.color, body);
        piece(0, 29, -7, 3, 6, 3, c.color, body);
        piece(6, 14, 6, 10, 13, 2, gold, body);
        piece(6, 14, 7, 8, 11, 2, c.color, body);
        piece(6, 14, 8, 2, 10, 1, ivory, body);
        piece(6, 16, 8, 8, 2, 1, ivory, body);
      } else {
        piece(0, 26, 0, 10, 5, 9, iron, body);
        for (const side of [-1, 1]) {
          piece(side*4, 25, 1, 9, 3, 12, iron, body, side*.42);
          piece(0, 14, 5, 1.7, 13, 1, ivory, body, side*.67);
        }
        piece(0, 25, 6, 13, 1, 1, gold, body);
      }

      const thrust = !knight && !samurai;
      const aim = firing ? Math.min(1, (.75 - elapsed) * 3) : swing;
      const angle = thrust ? .25 + aim * 1.28 : .1 + 1.5 * swing + .82 * Math.sin(swing * Math.PI);
      stance.makeRotationZ((1 - aim) * (samurai ? .69 : .47));
      weapon.makeRotationX(angle + stride * .12).premultiply(stance)
        .setPosition(-8 + swing * 4, 14, 5 + swing * 3).premultiply(body);
      piece(-6, 14, 3 + swing, 4, 4, 6 + swing * 3, armor, body);
      piece(0, 0, 0, 4, 5, 4, leather, weapon);
      if (thrust) {
        piece(0, -3, 0, 3, 16, 3, 0x854626, weapon);
        piece(0, 9, 0, 2, 13, 2, iron, weapon);
        piece(0, 18, 0, 1.5, 7, 1.5, 0xe5f5ff, weapon);
        if (firing && elapsed < .32) {
          const r = 4 + elapsed * 15;
          piece(0, 17 + elapsed * 30, -elapsed * 22, r, r, r, elapsed < .1 ? gold : 0xc5bdb0, weapon, elapsed * 4);
        }
      } else {
        piece(0, 3, 0, knight ? 9 : 6, 2, 3, gold, weapon);
        piece(0, 10, 0, knight ? 3 : 2, 13, 2, steel, weapon);
        piece(samurai ? 1 : 0, 18, 0, 1.5, 5, 1.5, 0xf9ffff, weapon, samurai ? -.4 : 0);
      }
      if (elapsed < .22 && !reducedMotion.matches) {
        for (let j = 0; j < 4; j++) {
          const a = j * Math.PI / 2 + .65;
          const radius = 3 + 42 * elapsed;
          piece(s.impact.x + Math.cos(a)*radius, 18 + Math.sin(a)*radius + 30*elapsed,
            s.impact.y + 5, 6 - elapsed*22, 2, 2, j%2 ? gold : 0xfff6c2, null, a);
        }
      }
    }
    function villager(unit, c, age = 0) {
      const { x, y:z, stride = 0 } = unit;
      const step = Math.sin(stride / 5) * 2;
      const side = unit.left ? -1 : 1;
      body.makeTranslation(x, 0, z);
      if (age) {
        body.multiply(stance.makeRotationY(side * Math.PI / 2));
        fall(age);
      }
      if (age < .48) piece(x, 1.9, z, 11, 0.4, 7, 0x47422c);
      for (const dir of [-1,1]) piece(dir*2, 4, dir*step, 3, 6, 3, 0x4b3228, body);
      piece(0, 10, 0, 9, 9, 7, c.color, body);
      piece(0, 17, 0, 6, 6, 6, 0xffc793, body);
      piece(0, 20, 0, 12, 2, 9, 0xe6a339, body);
      if (unit.state === 'gather' && unit.task !== 'food') {
        const mining = unit.task === 'gold';
        const phase = reducedMotion.matches ? .25 : (1.6 - unit.timer) % .8 / .8;
        const swing = Math.sin(phase * Math.PI) ** 4;
        const angle = .24 + swing * (mining ? 1.76 : 1.36);
        weapon.makeRotationZ(-side * angle).setPosition(side*6, 13, 4).premultiply(body);
        piece(0, 4, 0, 2, 18, 2, leather, weapon);
        piece(0, 1, 0, 4, 5, 4, 0xffc793, weapon);
        if (mining) {
          piece(0, 12, 0, 9, 3, 3, iron, weapon);
          for (const end of [-1,1]) piece(end*6, 11, 0, 6, 2, 2, steel, weapon, -end*.5);
        } else {
          piece(side*2, 12, 0, 7, 5, 4, iron, weapon);
          piece(side*6, 12, 0, 2, 8, 4, steel, weapon);
        }
        if (phase >= .5 && !reducedMotion.matches) {
          const t = (phase - .5) * 2;
          for (let j = 0; j < 4; j++) {
            const r = 3 * (1-t);
            piece(x+side*(16-t*(5+j*3)), 8 + t*(1-t)*(28+j*9), z+5+t*j*4,
              r, r*.7, r, mining ? gold : 0xe9b375, null, j+t*5);
          }
        }
      } else if (unit.state === 'repair') {
        const swing = reducedMotion.matches ? .5 : (1 - unit.timer / .65) ** 2;
        weapon.makeRotationZ(-side * (.15 + 1.35 * swing)).setPosition(side*6, 12, 1).premultiply(body);
        piece(0, 5, 0, 2, 14, 2, leather, weapon);
        piece(0, 11, 0, 9, 5, 5, steel, weapon);
      } else if (unit.carry) {
        piece(-side*6, 11, 0, 6, 7, 7, {food:0xe64626, wood:0x89411c, gold:0xffca22}[unit.task], body);
      }
    }
    function debris(x, z, t, spread, count) {
      if (t < 0 || t >= 1) return;
      for (let j = 0; j < count; j++) {
        const a = j * 2.4;
        const radius = spread * (.22 + t) * (.6 + j % 3 * .2);
        const height = 3 + spread * (1 + j % 4) * t * (1 - t);
        const r = (1 - t) * spread * .19;
        piece(x + radius*Math.cos(a), height, z + radius*Math.sin(a), r, r*.75, r,
          j % 2 ? 0xc59963 : 0xeac98e, null, a + t*4);
      }
    }
    const clock = reducedMotion.matches ? 0 : game.t;
    for (const { x, y } of game.deposits.food) {
      for (const side of [-1, 1]) {
        const a = clock * .65 + x + side;
        const peck = Math.max(0, Math.sin(a * 7)) ** 3;
        const step = Math.sin(clock * 10 + x) * .55;
        body.makeRotationY(Math.atan2(-4 * Math.cos(a), -12 * Math.sin(a)))
          .setPosition(x + side * 16 + 12 * Math.cos(a), 0, y + 32 + 4 * Math.sin(a));
        piece(0, 5, 0, 8, 6, 6, side > 0 ? ivory : 0xd97b30, body);
        piece(-4, 7, 0, 3, 6, 4, leather, body, .5);
        piece(4, 9 - 6 * peck, 0, 4, 5, 4, ivory, body);
        piece(4, 12 - 6 * peck, 0, 3, 2, 2, 0xcf2619, body);
        piece(7, 8 - 6 * peck, 0, 2, 2, 2, gold, body);
        for (const leg of [-1, 1]) piece(0, 2, leg * 1.6, 1, 4, 1, gold, body, leg * step);
      }
    }
    // Follow the open meadows between the groves and the building plots.
    for (const [x, z, phase] of [[165, 339, 0], [188, 365, .6], [813, 309, 2], [825, 335, 2.8]]) {
      const a = clock * .26 + phase;
      const stride = Math.sin(clock * 5 + phase) * .32;
      const graze = Math.max(0, Math.sin(a * 3)) ** 4;
      body.makeRotationY(Math.atan2(-16 * Math.cos(a), -39 * Math.sin(a)))
        .setPosition(x + 39 * Math.cos(a), 0, z + 16 * Math.sin(a));
      piece(0, .8, 0, 17, .4, 7, 0x526235, body);
      piece(0, 12, 0, 17, 8, 7, 0xba6936, body);
      piece(-9, 14, 0, 4, 4, 5, ivory, body, -.45);
      piece(9, 15 - 6 * graze, 0, 5, 12, 5, 0xb96132, body, -.55 + 1.15 * graze);
      piece(13, 20 - 16 * graze, 0, 8, 5, 5, 0x9b4f29, body);
      for (const side of [-1, 1]) {
        piece(11, 24 - 16 * graze, side * 2, 2, 5, 2, leather, body, .35);
        for (const end of [-1, 1]) piece(6 * end, 5.5, side * 2, 2, 11, 2, leather, body, side * end * stride);
      }
    }
    for (const { unit, team, at } of game.fallen) {
      const age = game.t - at;
      if (unit.maxHp) soldier(unit, game.colonies[team], age);
      else villager(unit, game.colonies[team], age);
      const facing = unit.maxHp ? unit.facing : (unit.left ? -1 : 1) * Math.PI / 2;
      debris(unit.drawX - 14*Math.sin(facing), unit.drawY - 14*Math.cos(facing), (age - .45) / .55, 20, 8);
    }
    if (!reducedMotion.matches) for (const { x, y, height, cut } of game.cuts) {
      debris(x + cut.direction * height * .7, y, (game.t - cut.at - .85) / .5, 24, 8);
    }
    for (const [team, c] of game.colonies.entries()) {
      for (const s of c.soldiers) if (s.mode !== 'heal') soldier(s, c);
      for (const unit of c.villagers) if (unit.state !== 'sheltered') villager(unit, c);
      const { gate, collapse, rebuilding, repair } = c.structure;
      const front = c.y + 46 * buildingScale;
      // The same stones stay put between hits and disappear as the crew clears them.
      const rubble = c.alive ? Math.floor((1 - gate) * 12) : 36;
      for (let j = 0; j < rubble; j++) {
        const radius = (c.alive ? 26 : 84) * Math.sqrt((j + 1) / (c.alive ? 12 : 36));
        const r = (c.alive ? 5 : 10) + j % 5;
        piece(c.x + radius * Math.cos(j * 2.4), r * .38, (c.alive ? front : c.y) + radius * .45 * Math.sin(j * 2.4),
          r, r * .8, r, j % 3 ? 0x8a7562 : 0x51493e, null, j * 1.7);
      }
      if (!c.alive) {
        if (!reducedMotion.matches && !game.over) debris(c.x, c.y, (game.t - c.lastStrike) / 1.3, 70, 24);
        continue;
      }
      const { town, banner, upgrades } = towns[team];
      town.updateMatrix();
      body.makeTranslation(banner.x, banner.y + 19, banner.z).premultiply(town.matrix);
      for (let j = 0; j < 8; j++) {
        const wave = Math.sin(clock * 4 + team - j * .8) * j;
        piece(2 + j * 4, wave * .34, wave * .55, 4.3, 12, 1.5 + j * .4, c.color, body);
        if (j === 2) piece(10, wave * .34, wave * .55 + 1.5, 5, 5, 1, gold, body, Math.PI / 4);
      }
      if (c.age >= 1 && !reducedMotion.matches) {
        upgrades[0].updateMatrix();
        for (let j = 0; j < 5; j++) {
          const t = (clock * .42 + j / 5 + team * .3) % 1;
          const r = 8 * Math.sin(Math.PI * t) + 2;
          piece(11 + t * (26 + 6 * Math.sin(clock * 2 + t)), 51 + t * 45, -5,
            r, r, r, 0xe4d6bb, upgrades[0].matrix, t * 3);
        }
      }
      if (c.age >= 2) {
        upgrades[1].updateMatrix();
        body.makeRotationZ(-clock * 1.2 + team).setPosition(0, 27, 22).premultiply(upgrades[1].matrix);
        for (let blade = 0; blade < 4; blade++) {
          piece(0, 13, 0, 2.5, 26, 2, leather, body);
          piece(4, 17, 0, 6, 17, 1.5, ivory, body);
          body.multiply(stance.makeRotationZ(Math.PI / 2));
        }
        piece(0, 0, 2, 6, 6, 4, gold, body);
      }
      if (rebuilding) {
        const platform = 12 + 24 * gate;
        for (const side of [-1, 1]) {
          for (const offset of [17, 33]) piece(c.x + side * offset, 21, front + 11, 3, 41, 3, 0x76462d);
          piece(c.x + side * 25, 17, front + 12, 2.5, 34, 3, 0xbe8751, null, side * .49);
          piece(c.x + side * 25, 34, front + 11, 19, 3, 4, 0xe1af6a);
          if (repair && !game.over && !reducedMotion.matches) {
            for (let j = 0; j < 5; j++) {
              const t = 1 - repair;
              piece(c.x + side * (10 + (j - 2) * t * 8), 13 + t * (1 - t) * (35 + j * 12), front + 17,
                2 * repair, 6 * repair, 2, j % 2 ? gold : ivory, null, j + t * 4);
            }
          }
        }
        piece(c.x, platform, front + 12, 74, 3, 8, 0xcf9459);
        piece(c.x, platform + 2, front + 16, 74, 1, 1, 0xffdc8b);
      }
      if (!game.over && !reducedMotion.matches && !rebuilding && game.t - c.lastStrike < 1.2) {
        const townHit = !c.gateHit;
        const damage = townHit ? collapse : 1 - gate;
        if (damage > 0) {
          for (let j = 0; j < 10; j++) {
            const t = game.t - c.lastStrike - j * .04;
            if (t < 0 || t >= .8) continue;
            const side = j % 2 ? 1 : -1;
            const h = townHit ? 52 + j * 3 : 12 + gate * 22;
            const r = (3 + damage * 5) * (1 - t);
            piece(c.x + side * (10 + j + t * 36), 3 + h * (1 - (t / .8) ** 2), front + t * 21,
              r, r * .75, r, j % 3 ? 0xb59e87 : leather, null, j + t * 7);
          }
        }
      }
      if (c.breach && !game.over && !reducedMotion.matches) {
        const { x, y, at } = c.breach;
        const age = game.t - at;
        debris(x, y, age / 1.1, 47, 16);
        for (let j = 0; j < 8; j++) {
          const t = (age - j*.19) / 2.6;
          if (t < 0 || t >= 1) continue;
          const r = 14 * Math.sin(t * Math.PI);
          piece(x + (j%2 ? 14 : -14) + t*24, 8 + t*72, y, r, r, r,
            t < .15 ? 0xff9e35 : j%2 ? 0x827768 : 0xa49783, null, j + t);
        }
      }
    }
    figures.count = i;
    figures.instanceMatrix.needsUpdate = true;
    if (i) figures.instanceColor.needsUpdate = true;
  }

  const camera = new THREE.OrthographicCamera(-480, 480, 280, -280, 1, 3000);
  // Reuse both color and depth so troops still disappear behind walls and trees.
  const backdrop = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
  const time = { value: 0 };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { colorMap: { value: backdrop.texture }, depthMap: { value: backdrop.depthTexture }, time },
    vertexShader: `varying vec2 vUv, ground;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
        // Keep the river shimmer anchored to the terrain while zooming.
        mat4 world = inverse(projectionMatrix * viewMatrix);
        vec3 origin = (world * gl_Position).xyz;
        vec3 ray = world[2].xyz;
        ground = origin.xz - ray.xz * (origin.y / ray.y);
      }`,
    fragmentShader: `varying vec2 vUv, ground;
      uniform float time;
      uniform sampler2D colorMap, depthMap;
      void main() {
        gl_FragDepth = texture2D(depthMap, vUv).r;
        gl_FragColor = texture2D(colorMap, vUv);
        if (ground.x < 95.) {
          vec3 pixel = gl_FragColor.rgb;
          float stream = smoothstep(.025, .15, min(pixel.g, pixel.b) - pixel.r);
          float wave = sin(ground.y * .51 - time * 4. + sin(ground.x * .22 + time));
          gl_FragColor.rgb += stream * (.035 * wave + .18 * smoothstep(.85, 1., wave));
        }
        #include <colorspace_fragment>
      }`,
  }));
  background.renderOrder = -1;
  background.frustumCulled = false;
  scene.add(background);
  const previousView = new THREE.Matrix4();
  surface.addEventListener('webglcontextrestored', () => {
    previousView.identity();
    renderer.shadowMap.needsUpdate = true;
    redraw();
  });
  const view = new THREE.Matrix4();
  const center = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const controls = canvas.parentElement.querySelector('.camera');
  const offset = new THREE.Vector3().setFromSphericalCoords(1450, Math.PI / 2 - 0.84, 0);
  let zoom, mapFocus;
  function reset() {
    zoom = 1;
    mapFocus = false;
    center.set(480, 22, 280);
  }
  reset();
  function positionCamera() {
    camera.zoom = zoom * 0.84;
    camera.position.copy(offset).add(center);
    camera.lookAt(center);
    // Keep the painted edges in frame even when zooming out at a map corner.
    const halfWidth = 480 / camera.zoom;
    const halfDepth = 280 / camera.zoom / Math.sin(.84);
    camera.position.x += THREE.MathUtils.clamp(center.x, halfWidth - 92, 1052 - halfWidth) - center.x;
    const focusZ = center.z - center.y / Math.tan(.84);
    camera.position.z += THREE.MathUtils.clamp(focusZ, halfDepth - 190, 710 - halfDepth) - focusZ;
    camera.updateProjectionMatrix();
    controls.querySelector('[data-view="out"]').disabled = zoom <= 1;
    controls.querySelector('[data-view="in"]').disabled = zoom >= 4;
  }
  controls.addEventListener('click', event => {
    switch (event.target.dataset.view) {
      case 'in': zoom = Math.min(4, zoom * 1.5); break;
      case 'out': zoom = Math.max(1, zoom / 1.5); break;
      case 'reset': reset(); break;
    }
    redraw();
  });
  function show(group, visible) {
    if (group.visible !== visible) renderer.shadowMap.needsUpdate = true;
    group.visible = visible;
  }
  // Keep moving structures out of the cached terrain, just like falling trees.
  function dynamic(group, moving) {
    const parent = moving ? falling : world;
    if (group.parent !== parent) {
      parent.add(group);
      renderer.shadowMap.needsUpdate = true;
    }
  }
  canvas.before(surface);
  return {
    reset,
    navigate(x, y) {
      mapFocus = x >= 802 && x <= 946 && y >= 462 && y <= 546;
      if (!mapFocus) return false;
      center.set((x-802)/.15,38,(y-462)/.15);
      zoom = Math.max(zoom, 2);
      redraw();
      return true;
    },
    hit(x, y) {
      ray.setFromCamera({ x: x/480-1, y: 1-y/280 }, camera);
      return ray.intersectObjects(buildings.filter(b => b.visible))[0]?.object.parent.userData;
    },
    project(x, z, y) {
      const p = new THREE.Vector3(x, y, z).project(camera);
      return [(1+p.x)*480, (1-p.y)*280];
    },
    flagTop(team) {
      const { town, banner } = towns[team];
      const tip = banner.clone();
      tip.y += 27;
      town.localToWorld(tip);
      return this.project(tip.x, tip.z, tip.y);
    },
    render(game, selected) {
      controls.hidden = !game.started;
      if (!game.started || !canvas.clientWidth) return;
      const width = Math.min(1280, Math.round(canvas.clientWidth * window.devicePixelRatio));
      if (surface.width !== width) {
        renderer.setSize(width, Math.round(width*7/12), false);
        backdrop.setSize(surface.width, surface.height);
        previousView.identity();
      }
      if (zoom === 1) {
        center.set(480, 22, 280);
        mapFocus = false;
      } else if (selected && !mapFocus) {
        const c = game.colonies.find(c => c.id === selected.id);
        const [dx,dz] = c.spots[selected.index] ?? [0,0];
        center.set(c.x+dx, 45, c.y+dz);
      }
      positionCamera();
      trees.forEach((tree, j) => {
        const { cut, lean } = game.deposits.wood[j];
        // Keep a tree out of the terrain cache for the entire chopping animation.
        dynamic(tree, cut || lean !== null);
        const age = cut ? game.t - cut.at : 0;
        tree.visible = !cut || (!reducedMotion.matches && age < 1.4);
        if (!tree.visible) return;
        tree.rotation.z = cut ? -cut.direction * Math.min(1, age / .85) ** 2 * Math.PI / 2 : -lean;
        tree.scale.setScalar(Math.min(1, (1.4 - age) / .4));
      });
      for (const { group, kind, index, threshold } of layers) {
        const site = game.deposits[kind][index];
        show(group, site.remaining > site.capacity * threshold);
      }
      game.colonies.forEach((c, i) => {
        const { town, gate, door, ramparts, upgrades } = towns[i];
        const state = c.structure;
        dynamic(town, state.collapse > 0);
        town.rotation.z = state.tilt;
        town.position.y = 1.5 - state.collapse * 24;
        let open = 0;
        for (const s of c.soldiers) {
          if (s.mode !== 'heal' && s.mode !== 'retreat') continue;
          const distance = Math.hypot(s.x - c.x, s.y - c.y - 46 * buildingScale);
          open = Math.max(open, 1 - distance / 28);
        }
        if (reducedMotion.matches && open) open = 1;
        door.position.y = 25 * open;
        door.scale.y = 1 - door.position.y / 26;
        dynamic(gate, state.gate < 1 || state.rebuilding || open > 0);
        gate.position.y = 1.5 - (1 - state.gate) * 34;
        gate.rotation.z = (1 - state.gate) * (state.rebuilding ? 0 : .12 + state.shake * .11);
        show(town, c.alive);
        show(gate, c.alive && c.gateHp > 0);
        ramparts.forEach((part, age) => show(part, c.alive && c.age === age));
        upgrades.forEach((part, j) => {
          const [dx, dz] = c.spots[j];
          part.position.set(c.x + dx, 1.5, c.y + dz);
          show(part, c.alive && c.age > j);
        });
      });
      drawFigures(game);
      time.value = reducedMotion.matches ? 0 : performance.now() / 1000;
      camera.updateMatrixWorld();
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (renderer.shadowMap.needsUpdate || !view.equals(previousView)) {
        previousView.copy(view);
        background.visible = figures.visible = falling.visible = false;
        world.visible = true;
        renderer.setRenderTarget(backdrop);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        world.visible = false;
        background.visible = figures.visible = falling.visible = true;
      }
      renderer.render(scene, camera);
    },
  };
}
