import * as THREE from '../three/three.module.min.js';
import { landscape, settlement, landmark, resources, terrainBounds, treeModel } from './kingdom.js';
import { ARCHERY, H, RESOURCE_COLOR, W } from './game/rules.js';
import { clearPath } from './game/movement.js';

// Simulation coordinates (x, y) lie on the XZ plane; Y is height above the ground.
export function createBattlefield(canvas, colonies, buildingScale, valley, redraw) {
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
  let ridges, terrain, trees, layers;
  function loadMap(game) {
    if (terrain) {
      for (const group of [terrain, ...trees, ...layers.map(layer => layer.group)]) {
        group.removeFromParent();
        group.traverse(mesh => {
          if (mesh.isInstancedMesh) mesh.dispose();
          else if (mesh.isMesh) {
            mesh.geometry.dispose();
            mesh.material.map?.dispose();
            mesh.material.dispose();
          }
        });
      }
    }
    ridges = game.ridges;
    terrain = landscape(colonies, buildingScale, game, valley);
    const [vertical, horizontal] = game.rivers;
    junction.value.set(game.bridges[0].x, (horizontal.top + horizontal.bottom) / 2);
    banks.value.set(horizontal.left || -120, horizontal.right === W ? W + 120 : horizontal.right,
      vertical.bottom === H ? H + 200 : vertical.bottom);
    trees = game.deposits.wood.map(treeModel);
    layers = resources(game.deposits);
    world.add(terrain, ...trees);
    for (const { group } of layers) world.add(group);
    renderer.shadowMap.needsUpdate = true;
    previousView.identity();
  }
  const sun = new THREE.DirectionalLight(0xffd199, 3.55);
  sun.position.set(-360, 600, -180);
  sun.target.position.set(W / 2, 0, H / 2);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -775, right: 775, top: 775, bottom: -775, far: 2300 });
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
  function spaceSoldiers({ colonies, troopPlots }) {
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
      let scale = Math.min(1, 24 / Math.hypot(dx, dy));
      if (!clearPath(troopPlots, s, { x: s.x + dx * scale, y: s.y + dy * scale })) scale = 0;
      s.drawX = s.x + dx * scale;
      s.drawY = s.y + dy * scale;
    }
  }

  function drawFigures(game) {
    spaceSoldiers(game);
    // Wildlife and moving building details share the figures' draw call.
    const capacity = game.colonies.reduce((n,c) => n + 15 * c.villagers.length + 36 * c.soldiers.length + 52 * c.posts.length
      + 108, 180 + 44 * game.fallen.length + 8 * game.cuts.length + 56 * game.wagons.length);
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
    function archeryPost(c, post) {
      if (!post.hp) {
        if (!reducedMotion.matches) debris(post.x, post.y, (game.t - post.destroyedAt) / .9, 28, 14);
        return;
      }
      const progress = 1 - post.buildLeft / ARCHERY.seconds;
      const deck = 4 + Math.min(25, progress * 36);
      const stone = post.tier !== ARCHERY.tiers[1];
      const imperial = post.tier === ARCHERY.tiers[3];
      body.makeTranslation(post.x, 1, post.y);
      piece(0, 2, 0, 34, 4, 29, 0x736353, body);
      piece(0, 4, 0, 29, 3, 24, 0xb6a384, body);
      if (stone) {
        piece(0, deck/2, 0, 24, deck, 21, 0x8c8990, body);
        for (let y = 6; y < deck; y += 5) {
          piece(0, y, 0, 25, 4, 22, y % 2 ? 0xc4baa6 : 0xa7a4a1, body);
        }
        for (const side of [-1, 1]) {
          piece(side*11, deck/2, 10, 4, deck, 4, 0xe2d5ba, body);
          if (imperial) piece(side*13, deck/2, 0, 5, deck, 18, iron, body);
        }
        if (deck >= 17) piece(0, 10, 12, 7, 12, 2, leather, body);
        if (deck >= 25) piece(0, 22, 12, 3, 7, 2, iron, body);
      } else for (const side of [-1, 1]) {
        for (const z of [-8, 8]) piece(side*9, deck/2, z, 4, deck, 4, leather, body);
        if (progress > .45) piece(0, deck-8, 9, 3, 24, 2, 0xbd7843, body, side*.85);
      }
      if (progress < 1) {
        for (const z of [15, 19]) piece(6, 3, z, 22, 3, 3, 0xd79858, body);
      }
      if (progress < .65) return;
      piece(0, deck, 0, stone ? 32 : 26, 4, 23, stone ? iron : 0x95562d, body);
      piece(0, deck, 12, 24, 2, 2, imperial ? gold : c.color, body);
      for (const side of [-1, 1]) {
        piece(side*10, 38, -6, 3, 17, 4, stone ? iron : leather, body);
        piece(side*9, 33, 9, 6, 7, 4, stone ? ivory : c.color, body);
        if (stone) piece(side*10, 24, 13, 6, 12, 2, c.color, body);
      }
      if (progress < .86) return;
      piece(0, 46, 0, 30, 3, 25, iron, body);
      if (stone) {
        piece(0, 49, 0, 32, 4, 26, 0xc4baa6, body);
        for (const x of [-12, 0, 12]) for (const z of [-10, 10]) {
          piece(x, 53, z, 7, 6, 6, ivory, body);
        }
        if (imperial) {
          piece(0, 48, 14, 33, 3, 2, gold, body);
          piece(0, 57, 0, 2, 20, 2, gold, body);
          piece(8, 62, 0, 15, 9, 2, c.color, body);
          piece(0, 68, 0, 4, 4, 4, gold, body);
        }
      } else {
        piece(0, 49, 0, 24, 4, 20, c.color, body);
        piece(0, 52, 0, 15, 3, 13, c.color, body);
        piece(0, 55, 0, 6, 3, 6, gold, body);
      }
      if (progress < 1) return;
      const recoil = reducedMotion.matches ? 0 : Math.max(0, post.arrowIn - ARCHERY.interval + .3) * 8;
      piece(0, 35, 5, 7, 9, 6, c.color, body);
      piece(0, 41, 5, 6, 5, 6, 0xffbf83, body);
      piece(0, 44, 5, 8, 3, 7, steel, body);
      piece(3, 37, 9-recoil, 3, 3, 8, ivory, body);
      for (const end of [-1, 1]) piece(5, 37+end*3, 13-recoil, 1.5, 7, 2, gold, body, end*.45);
    }
    function wagon({ guide, heading, stride, from, resource }) {
      const roll = reducedMotion.matches ? 0 : -stride / 5;
      const trot = Math.sin(roll * 1.5);
      body.makeRotationY(-heading).setPosition(guide.x, 1, guide.y);
      piece(0, 1, 0, 46, .5, 15, 0x51442e, body);
      // Oak bed, iron rims and a striped canvas hood over the front of the load.
      piece(-9, 7, 0, 25, 4, 16, leather, body);
      for (const side of [-1, 1]) {
        piece(-9, 11, side*7, 25, 5, 2, 0xb86b32, body);
        piece(8, 8, side*4, 20, 2, 2, leather, body);
        for (const axle of [-16, -2]) {
          weapon.makeRotationZ(roll).setPosition(axle, 6, side*9).premultiply(body);
          piece(0, 0, 0, 9, 9, 2, iron, weapon);
          piece(0, 0, 0, 9, 9, 2, iron, weapon, Math.PI/4);
          piece(0, 0, side, 9, 2, 2, 0xc99252, weapon);
          piece(0, 0, side, 2, 9, 2, 0xc99252, weapon);
          piece(0, 0, side*2, 3, 3, 2, gold, weapon);
        }
        for (const end of [-1, 1]) piece(16 + end*5, 5, side*3, 3, 9, 3, leather, body, side*end*trot*.52);
      }
      for (let j = 0; j < 3; j++) {
        const cloth = j === 1 ? from.color : ivory;
        piece(-9 + j*5, 18, 0, 5, 4, 12, cloth, body);
        for (const side of [-1, 1]) piece(-9 + j*5, 15, side*7, 5, 6, 4, cloth, body);
        piece(-16, 13 + (j === 1 ? 3 : 0), (j-1)*4, 7, 6, 4, RESOURCE_COLOR[resource], body);
      }
      piece(-20, 20, 5, 1, 20, 1, leather, body);
      piece(-25, 27, 5, 11, 7, 1, from.color, body, trot*.1);
      piece(16, 11, 0, 15, 8, 8, 0x9e5227, body);
      piece(15, 12, 0, 4, 9, 9, from.color, body);
      piece(22, 16, 0, 6, 11, 6, 0x9e5227, body, -.35);
      piece(26, 19 + trot, 0, 9, 5, 6, 0xbc713a, body);
      piece(29, 19 + trot, 0, 2, 6, 7, leather, body);
      piece(21, 19, 0, 3, 9, 5, leather, body, -.35);
    }
    function regiment(type, color, stride, swing, armor) {
      if (type === 'siege') {
        // Suspended oak ram inside a roofed, four-wheeled frame.
        for (const side of [-1, 1]) {
          piece(side*7, 7, 0, 3, 4, 27, leather, body);
          for (const z of [-8, 8]) {
            piece(side*9, 4, z, 3, 8, 8, iron, body);
            piece(side*11, 4, z, 2, 4, 4, gold, body);
            piece(side*7, 13, z, 3, 13, 3, 0xad703d, body);
          }
          piece(side*5, 21, 0, 13, 4, 28, color, body, -side*.46);
        }
        piece(0, 24, 0, 3, 3, 29, gold, body);
        piece(0, 12, 4+swing*6, 9, 9, 32, 0xb87a3f, body);
        piece(0, 12, 18+swing*6, 11, 11, 7, armor, body);
        return;
      }
      if (type === 'cavalry') {
        for (const side of [-1, 1]) {
          for (const z of [-8, 8]) piece(side*4, 6, z+side*stride*3, 4, 12, 4, leather, body);
        }
        piece(0, 13, 0, 12, 10, 24, 0x9d5729, body);
        piece(0, 15, 0, 14, 10, 11, color, body);
        piece(0, 19, 10, 8, 14, 7, leather, body);
        piece(0, 24, 15, 8, 7, 13, 0xb86b32, body);
        piece(0, 24, 18, 9, 8, 2, gold, body);
        body.multiply(stance.makeTranslation(0, 11, 0));
      } else {
        if (type === 'scout') body.scale(size.set(.82,.82,.82));
        for (const side of [-1, 1]) piece(side*3, 4, side*stride*3, 4, 9, 5, leather, body);
      }
      piece(0, 13, 0, 11, 12, 8, color, body);
      piece(0, 10, 0, 12, 2, 9, leather, body);
      piece(0, 22, 0, 8, 7, 8, 0xffbf83, body);
      piece(0, 22, 4, 7, 2, 1, iron, body);
      piece(0, 26, 0, 11, 5, 10, type === 'archer' || type === 'scout' ? color : armor, body);
      if (type === 'archer') {
        piece(4, 17, -6, 5, 14, 4, leather, body, -.3);
        piece(6, 25, -6, 4, 6, 2, ivory, body, -.3);
        weapon.makeRotationY(Math.PI/2).setPosition(-5, 15, 10-swing*4).premultiply(body);
        for (const end of [-1, 1]) piece(0, end*6, 0, 2, 14, 3, gold, weapon, end*.48);
        piece(-3, 0, 0, 1, 24, 1, ivory, weapon);
        piece(2, 0, 0, 19, 1.5, 2, iron, weapon);
        return;
      }
      const lance = type === 'spear' || type === 'cavalry';
      if (type === 'infantry') {
        piece(6, 13, 6, 12, 16, 3, iron, body);
        piece(6, 13, 8, 10, 14, 2, color, body);
        piece(6, 13, 9, 5, 5, 2, gold, body, .78);
      } else if (type === 'scout') {
        piece(0, 17, -6, 12, 14, 3, color, body);
        piece(3, 31, 0, 3, 10, 3, ivory, body, -.65);
      }
      weapon.makeRotationX(.2 + swing*1.35).setPosition(-7, 14, 4).premultiply(body);
      if (lance) {
        piece(0, 6, 0, 2, 32, 2, leather, weapon);
        piece(0, 25, 0, 4, 8, 3, steel, weapon);
        piece(5, 18, 0, 10, 5, 1, color, weapon);
      } else {
        piece(0, 1, 0, 8, 2, 3, gold, weapon);
        piece(0, 8, 0, 3, type === 'scout' ? 9 : 15, 2, steel, weapon);
      }
    }
    function soldier(s, c, age = 0) {
      const samurai = c.id === 'jpm', knight = c.id === 'koxa';
      const stride = s.marching && !reducedMotion.matches ? Math.sin(s.stride / 4) : 0;
      const elapsed = s.impact ? game.t - s.impact.at : Infinity;
      const firing = !reducedMotion.matches && s.impact?.shot && elapsed < .75;
      const swing = reducedMotion.matches ? 0 : Math.max(0, 1 - elapsed / .55);
      const recoil = reducedMotion.matches ? 0 : Math.max(0, 1 - (game.t - s.hitAt) / .23);
      const forward = (firing ? -3 : 3) * swing - 3 * recoil;
      const unique = !s.type || s.type === 'unique';
      const armor = recoil > .5 ? 0xffaf71 : unique && samurai ? 0x263959 : steel;
      body.makeRotationY(s.facing).setPosition(s.drawX + Math.sin(s.facing) * forward,
        1 + Math.abs(stride) * 1.5, s.drawY + Math.cos(s.facing) * forward);
      if (age) fall(age);
      if (age < .48) piece(s.drawX, 1.9, s.drawY, 14, .4, 10, 0x434032);
      if (unique) uniqueSoldier(c, samurai, knight, armor, stride, swing, firing, elapsed);
      else regiment(s.type, c.color, stride, swing, armor);
      if (elapsed < .22 && !reducedMotion.matches) {
        for (let j = 0; j < 4; j++) {
          const a = j * Math.PI / 2 + .65;
          const radius = 3 + 42 * elapsed;
          piece(s.impact.x + Math.cos(a)*radius, 18 + Math.sin(a)*radius + 30*elapsed,
            s.impact.y + 5, 6 - elapsed*22, 2, 2, j%2 ? gold : 0xfff6c2, null, a);
        }
      }
    }
    function uniqueSoldier(c, samurai, knight, armor, stride, swing, firing, elapsed) {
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
      } else if (['repair', 'build', 'mend'].includes(unit.state)) {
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
    const bank = junction.value.y;
    for (const [x, z, phase] of [[205, bank - 56, 0], [235, bank + 50, .6], [1016, bank - 56, 2], [1031, bank + 54, 2.8]]) {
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
    for (const cart of game.wagons) wagon(cart);
    for (const [team, c] of game.colonies.entries()) {
      for (const post of c.posts) archeryPost(c, post);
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

  const camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 1, 3000);
  // Reuse both color and depth so troops still disappear behind walls and trees.
  const backdrop = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
  const time = { value: 0 };
  const junction = { value: new THREE.Vector2() };
  const banks = { value: new THREE.Vector3() };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { colorMap: { value: backdrop.texture }, depthMap: { value: backdrop.depthTexture }, time, junction, banks },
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
      uniform vec2 junction;
      uniform vec3 banks;
      uniform sampler2D colorMap, depthMap;
      void main() {
        gl_FragDepth = texture2D(depthMap, vUv).r;
        gl_FragColor = texture2D(colorMap, vUv);
        bool mainRiver = abs(ground.y - junction.y) < 26. && ground.x >= banks.x && ground.x <= banks.y;
        if (ground.x < 95. || mainRiver || (abs(ground.x - junction.x) < 26. && ground.y < banks.z)) {
          vec3 pixel = gl_FragColor.rgb;
          float stream = smoothstep(.025, .15, min(pixel.g, pixel.b) - pixel.r);
          vec2 flow = mainRiver ? ground.yx : ground;
          float wave = sin(flow.y * .27 - time * 3. + sin(flow.x * .28 + time));
          gl_FragColor.rgb += stream * (.025 * wave + .14 * smoothstep(.93, 1., wave));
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
    center.set(W / 2, 22, H / 2);
  }
  reset();
  function positionCamera() {
    camera.zoom = zoom * 0.84;
    camera.position.copy(offset).add(center);
    camera.lookAt(center);
    // Keep the painted edges in frame even when zooming out at a map corner.
    const halfWidth = W / (2 * camera.zoom);
    const halfDepth = H / (2 * camera.zoom * Math.sin(.84));
    camera.position.x += THREE.MathUtils.clamp(center.x, halfWidth + terrainBounds.left, terrainBounds.right - halfWidth) - center.x;
    const focusZ = center.z - center.y / Math.tan(.84);
    camera.position.z += THREE.MathUtils.clamp(focusZ, halfDepth + terrainBounds.top, terrainBounds.bottom - halfDepth) - focusZ;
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
      const u = (x - (W - 158)) / 144, v = (y - (H - 98)) / 84;
      mapFocus = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      if (!mapFocus) return false;
      center.set(u * W, 38, v * H);
      zoom = Math.max(zoom, 2);
      redraw();
      return true;
    },
    hit(x, y) {
      ray.setFromCamera({ x: 2*x/W-1, y: 1-2*y/H }, camera);
      return ray.intersectObjects(buildings.filter(b => b.visible))[0]?.object.parent.userData;
    },
    ground(x, y) {
      ray.setFromCamera({ x: 2*x/W-1, y: 1-2*y/H }, camera);
      const { origin, direction } = ray.ray;
      const point = ray.ray.at(-origin.y / direction.y, new THREE.Vector3());
      return { x: Math.round(point.x), y: Math.round(point.z) };
    },
    project(x, z, y) {
      const p = new THREE.Vector3(x, y, z).project(camera);
      return [(1+p.x)*W/2, (1-p.y)*H/2];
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
      if (ridges !== game.ridges) loadMap(game);
      const width = Math.min(1280, Math.round(canvas.clientWidth * window.devicePixelRatio));
      if (surface.width !== width) {
        renderer.setSize(width, Math.round(width*7/12), false);
        backdrop.setSize(surface.width, surface.height);
        previousView.identity();
      }
      if (zoom === 1) {
        center.set(W / 2, 22, H / 2);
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
