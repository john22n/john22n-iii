import * as THREE from '../three/three.module.min.js';
import { H, W, deckHalf } from './game/rules.js';

export const terrainBounds = { left: -115, right: W + 115, top: -235, bottom: H + 195 };

const cube = new THREE.BoxGeometry();
const rock = new THREE.DodecahedronGeometry(0.5);
const spire = new THREE.ConeGeometry(0.5, 1, 8);
const drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const clockFace = new THREE.CylinderGeometry(0.5, 0.5, 1, 16).rotateX(Math.PI / 2);
const roof = new THREE.CylinderGeometry(0.15, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);
const material = new THREE.MeshLambertMaterial({ flatShading: true });
const ivory = 0xffe5b6, gold = 0xffba38, oak = 0x82442c, dark = 0x352c38;
const slate = 0x285178, red = 0xb53726, stone = 0xd6b895;

// Batch the architectural details by shape. Each town, gate and upgrade can disappear independently.
function model(build) {
  const parts = new Map();
  const transform = new THREE.Object3D();
  function add(shape, color, x, y, z, width, height, depth, yaw = 0, roll = 0) {
    transform.position.set(x, y, z);
    transform.rotation.set(0, yaw, roll);
    transform.scale.set(width, height, depth);
    transform.updateMatrix();
    if (!parts.has(shape)) parts.set(shape, []);
    parts.get(shape).push([transform.matrix.clone(), color]);
  }
  build(add, add.bind(null, cube));
  const group = new THREE.Group();
  for (const [shape, instances] of parts) {
    const mesh = new THREE.InstancedMesh(shape, material, instances.length);
    instances.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function flagpole(box, x, y, z) {
  box(oak, x, y + 13, z, 1.7, 26, 1.7);
  box(gold, x, y + 27, z, 3, 3, 3);
}

function flag(box, x, y, z, color) {
  flagpole(box, x, y, z);
  box(color, x + 10, y + 19, z, 19, 11, 1);
  box(color, x + 24, y + 17, z + 2, 10, 11, 1, -0.38);
  box(gold, x + 8, y + 19, z, 5, 5, 1.6, 0, Math.PI / 4);
}

function pagoda(add, box) {
  box(0x82766d, 0, 8, 0, 95, 16, 54);
  for (let i = 0; i < 4; i++) {
    const w = 82 - i * 15, d = 47 - i * 6, y = 16 + 26 * i;
    box(ivory, 0, y + 9, 0, w, 18, d);
    for (const side of [-1, 1]) {
      for (let j = -2; j <= 2; j++) {
        box(red, w * j / 4, y + 9, side * d / 2, 3, 19, 4);
        if (j < 2) box(dark, w * (j + 0.5) / 4, y + 10, side * d / 2, w / 8, 8, 1);
      }
      box(red, 0, y + 4, side * (d / 2 + 3), w + 6, 3, 3);
      for (const end of [-1, 1]) {
        box(slate, end * (w / 2 + 9), y + 20, side * (d / 2 + 6), 15, 4, 6, 0, end * 0.42);
        add(rock, gold, end * (w / 2 + 15), y + 24, side * (d / 2 + 6), 4, 5, 4);
      }
    }
    box(red, 0, y + 16, 0, w + 16, 4, d + 12);
    box(gold, 0, y + 18, 0, w + 21, 2, d + 16);
    add(roof, slate, 0, y + 24, 0, w + 23, 12, d + 18);
    // Stepped tile courses follow the taper of each roof.
    for (let j = 1; j <= 3; j++) {
      const scale = 1 - j * 0.19;
      add(roof, 0x193754, 0, y + 18 + j * 3, 0, (w + 23) * scale, 1.5, (d + 18) * scale);
    }
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - 3);
      box(oak, x, y + 12, d / 2 + 6, 1, 10, 1);
      add(rock, 0xff4c21, x, y + 8, d / 2 + 6, 7, 9, 7);
      box(gold, x, y + 3, d / 2 + 6, 3, 2, 3);
    }
  }
  add(spire, gold, 0, 134, 0, 9, 24, 9);
  for (const x of [-62, 62]) {
    box(ivory, x, 17, 0, 26, 34, 32);
    box(red, x, 26, 0, 29, 4, 35);
    add(roof, slate, x, 41, 0, 39, 16, 43);
  }
}

function castle(add, box) {
  box(stone, 0, 38, 0, 86, 76, 46);
  box(ivory, 0, 74, 0, 91, 7, 51);
  for (let x = -40; x <= 40; x += 10) box(ivory, x, 81, 0, 6, 9, 50);
  for (const z of [-24, 24]) {
    for (let x = -24; x <= 24; x += 12) box(dark, x, 57, z, 5, 15, 2);
    for (const x of [-18, 18]) {
      box(0x13754d, x, 37, z, 11, 24, 3);
      box(gold, x, 40, z, 6, 6, 4, 0, Math.PI / 4);
    }
    box(oak, 0, 14, z, 18, 28, 2);
  }
  for (const x of [-49, 49]) for (const z of [-19, 19]) {
    const h = z < 0 ? 93 : 62;
    add(drum, stone, x, h / 2, z, 29, h, 29);
    for (const y of [8, h - 8, h]) add(drum, ivory, x, y, z, 34, 5, 34);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      box(dark, x + Math.sin(a) * 14.4, h - 22, z + Math.cos(a) * 14.4, 3, 11, 2, a);
      box(ivory, x + Math.sin(a) * 14, h + 5, z + Math.cos(a) * 14, 6, 8, 6, a);
    }
    if (z < 0) {
      add(spire, 0x215d54, x, h + 18, z, 34, 38, 34);
      add(rock, gold, x, h + 37, z, 5, 6, 5);
    } else {
      box(0x126540, x, 28, z + 15, 11, 21, 2);
      box(gold, x, 30, z + 16, 6, 6, 1, 0, Math.PI / 4);
    }
    for (const y of [15, 36]) add(drum, 0xaa8762, x, y, z, 30, 2, 30);
  }
  box(stone, 0, 90, -6, 39, 32, 32);
  for (const x of [-11, 0, 11]) {
    box(dark, x, 93, 11, 6, 13, 2);
    box(gold, x, 93, 12, 2, 10, 1);
    box(ivory, x, 101, 11, 9, 3, 4);
  }
  box(ivory, 0, 106, -6, 45, 5, 37);
  add(roof, 0x215d54, 0, 118, -6, 46, 21, 38);
}

function hall(add, box) {
  box(ivory, 0, 4, 0, 136, 8, 58);
  box(0xb6452f, 0, 29, 0, 128, 45, 46);
  for (const side of [-1, 1]) {
    for (let x = -54; x <= 54; x += 12) {
      for (const y of [19, 39]) {
        box(ivory, x, y, side * 23, 8, 14, 2);
        box(slate, x, y, side * 24, 5, 11, 1);
        box(ivory, x, y, side * 25, 6, 1, 1);
        box(ivory, x, y - 7, side * 25, 10, 2, 3);
      }
    }
    for (let x = -24; x <= 24; x += 12) add(drum, ivory, x, 27, side * 31, 5, 46, 5);
    box(ivory, 0, 50, side * 29, 60, 6, 16);
    add(roof, ivory, 0, 59, side * 29, 60, 14, 16);
    box(oak, 0, 19, side * 24, 11, 24, 2);
    box(red, side * 53, 66, 0, 9, 28, 9);
    box(ivory, side * 53, 80, 0, 12, 3, 12);
    for (const x of [32, 44]) {
      box(ivory, side * x, 61, 15, 9, 11, 9);
      box(slate, side * x, 61, 20, 5, 7, 1);
      add(roof, dark, side * x, 69, 15, 13, 7, 13);
    }
  }
  box(ivory, 0, 51, 0, 135, 5, 51);
  add(roof, dark, 0, 61, 0, 138, 18, 54);
  box(ivory, 0, 79, 0, 26, 35, 26);
  add(clockFace, dark, 0, 81, 14, 22, 22, 3);
  add(clockFace, 0xffda83, 0, 81, 16, 18, 18, 2);
  box(dark, 0, 84, 18, 1.7, 8, 1);
  box(dark, 2, 80, 18, 6, 1.7, 1, 0, -0.5);
  box(ivory, 0, 96, 0, 32, 4, 32);
  add(spire, slate, 0, 112, 0, 32, 30, 32);
  add(rock, gold, 0, 128, 0, 6, 6, 6);
}

export function settlement(team, color) {
  const half = 132, front = 46;
  const wall = [ivory, stone, oak][team];
  const trim = [red, ivory, 0xb47441][team];
  const banner = new THREE.Vector3(0, team ? 126 : 142, -4);
  const town = model((add, box) => {
    [pagoda, castle, hall][team](add, box);
    flagpole(box, banner.x, banner.y, banner.z);
  });
  const ramparts = [0, 1, 2, 3].map(age => model((add, box) => {
    const height = 20 + age * 2;
    const tower = 32 + age * 5;
    const width = 18 + age;
    const depth = 7 + age;
    for (const z of [-28, front]) {
      for (const side of [-1, 1]) {
        const gap = z === front ? 14 : 0;
        const x = side * (half + gap) / 2;
        box(wall, x, height/2, z, half - gap, height, depth);
        box(trim, x, height, z, half - gap, 3, depth+2);
        if (age) box(team === 2 ? stone : dark, x, 4, z, half-gap, 8, depth+2);
        if (z === front && team !== 2) {
          for (let i = 30; i < half; i += 19) {
            box(team ? 0xb79a77 : red, side * i, height/2, z + 4 + age, 4, height-1, 4);
            box(dark, side * (i + 8), height-8, z + 4 + age, 2, 6, 1);
          }
        }
        for (let i = gap; i < half; i += 10) {
          if (team === 2) box(trim, side * i, height/2+2, z, 6, height+4, depth+2);
          else box(trim, side * i, height+3, z, 6, 5, depth);
        }
      }
      for (const x of [-half, half, -83, 83]) {
        box(wall, x, tower/2, z, width, tower, width);
        box(trim, x, tower-3, z, width+3, 5, width+3);
        if (team === 1) {
          const edge = width/2-2;
          for (const dx of [-edge, edge]) for (const dz of [-edge, edge]) box(ivory, x+dx, tower+3, z+dz, 6, 7, 6);
        } else add(roof, team && age < 2 ? oak : slate, x, tower+6, z, width+10, 14, width+10);
        box(dark, x, tower-12, z, 4, 8, width+1);
        if (age) box(trim, x, 5, z, width+4, 10, width+4);
        if (age >= 2) {
          box(color, x, tower-23, z, width+1, 10, width+1);
          box(gold, x, tower-23, z+width/2+1, 5, 5, 2, 0, Math.PI/4);
        }
        if (age === 3) {
          box(gold, x, tower-6, z, width+4, 2, width+4);
          if (team === 1) add(spire, slate, x, tower+12, z, width, 25, width);
          else add(roof, team ? dark : slate, x, tower+16, z, width-3, 12, width-3);
        }
      }
    }
    for (const x of [-half, half]) {
      box(wall, x, height/2, 9, depth, height, front + 28);
      box(trim, x, height+1, 9, depth+2, 3, front + 28);
      flag(box, x, tower + (age === 3 ? 21 : 10), front, color);
    }
  }));
  const gate = model((add, box) => {
    for (const x of [-18, 18]) box(trim, x, 16, front, 9, 32, 14);
    box(trim, 0, 30, front, 49, 7, 16);
    add(roof, team === 2 ? dark : slate, 0, 39, front, 58, 13, 25);
    box(color, 0, 31, front + 9, 13, 12, 2);
    box(gold, 0, 31, front + 11, 6, 6, 2, 0, Math.PI/4);
  });
  const door = model((add, box) => {
    for (let x = -12; x <= 12; x += 4) box(oak, x, 13, front, 3.7, 26, 5);
    for (const y of [6, 20]) box(dark, 0, y, front, 28, 3, 7);
  }).children[0];
  gate.add(door);
  return { town, gate, door, ramparts, banner };
}

export function landmark(index, color) {
  return model((add, box) => {
    const height = [25, 32, 51][index];
    box(ivory, 0, height / 2, 0, 34, height, 27);
    for (const x of [-15, 15]) box(oak, x, height/2, 0, 4, height, 29);
    box(oak, 0, 10, 0, 11, 20, 28);
    box(oak, 0, height, 0, 37, 4, 31);
    add(roof, color, 0, height+10, 0, 47, 20, 39);
    if (!index) box(stone, 11, 37, -5, 8, 27, 8);
    if (index === 1) box(oak, 0, 27, 17, 7, 7, 10);
    if (index === 2) flag(box, 0, 70, 0, color);
  });
}

export function treeModel({ x, y, height, color }) {
  const tree = model((add, box) => {
    box(oak, 0, height*.18, 0, 6, height*.36, 6);
    if (color) {
      for (const side of [-1, 1]) {
        add(rock, color, side*height*.14, height*(.55 + side*.06), 0, height*.44, height*.5, height*.46);
      }
      add(rock, color, 0, height*.8, 0, height*.42, height*.45, height*.44);
      return;
    }
    for (let j = 0; j < 5; j++) {
      const w = height * (.53 - j*.075);
      add(spire, [0x123d38, 0x195046, 0x246248, 0x38734a, 0x63884c][j], 0, height*(.38+j*.12), 0, w, height*.38, w);
    }
  });
  tree.position.set(x, 4, y);
  return tree;
}

export function resources(sites) {
  const layers = [];
  for (const kind of ['food', 'gold']) {
    sites[kind].forEach(({ x, y: z }, index) => {
      for (let i = 0; i < 3; i++) {
        const group = model((add, box) => {
          if (kind === 'food') {
            for (let j = -1; j <= 1; j++) box(j ? gold : 0xffdb66, (j + 3*(i-1))*7, 4, 0, 5, 7, 39);
          } else {
            const dx = [0,-17,17][i], dz = i ? -15 : 0;
            add(rock, 0x806754, dx, 6, dz, 28, 20, 23);
            add(rock, gold, dx-4, 12, dz+3, 15, 14, 14);
            add(rock, 0xffda59, dx+6, 9, dz+6, 12, 11, 12);
          }
        });
        group.position.set(x, 0, z);
        layers.push({ group, kind, index, threshold: i / 3 });
      }
    });
  }
  return layers;
}

function waterways(add, box, random, rivers, bridges) {
  for (const r of rivers) {
    const across = r.right - r.left > r.bottom - r.top;
    const length = across ? r.right - r.left : r.bottom - r.top;
    const center = across ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2;
    const start = across ? r.left : r.top;
    // Extend the water beyond the map edges, but stop branches at the junction.
    const before = start ? 0 : across ? 120 : 72;
    const after = across ? (r.right === W ? 120 : 0) : (r.bottom === H ? 200 : 0);
    for (let i = -before; i < length + after; i += 8) {
      const along = start + i;
      const taper = across ? 1 : Math.min(1, (i + 80) / 80);
      const bend = 3 * Math.sin(i / 35) + 2 * Math.sin(i / 17) + (1 - taper) * 30;
      const strip = (color, offset, height, width) => {
        width *= taper;
        if (across) box(color, along, height, center + offset, 8.1, .35, width);
        else box(color, center + offset, height, along, width, .35, 8.1);
      };
      strip(0x44969a, bend, .24, 38);
      strip(0x20657a, bend * .8, .48, 27 + random() * 4);
      strip(0x194e68, bend, .72, 14 + random() * 7);
      for (const side of [-1, 1]) {
        const bank = center + bend + side * (19 + random() * 3) * taper;
        const x = across ? along : bank, z = across ? bank : along;
        if (rivers.some(other => other !== r && x > other.left && x < other.right && z > other.top && z < other.bottom)) continue;
        if (bridges.some(b => Math.abs(b.x - x) < 28 && Math.abs(b.y - z) < 28)) continue;
        add(rock, random() < .45 ? 0x8a8a66 : 0x686347, x, .3, z, 9 + random()*8, 3 + random()*6, 8 + random()*7);
        if (random() < .3) add(spire, 0x879438, x, 4, z, 6, 12, 6);
      }
    }
  }
  for (const { x, y, horizontal } of bridges) {
    function timber(color, along, up, side, length, height, width) {
      if (horizontal) box(color, x + along, up, y + side, length, height, width);
      else box(color, x + side, up, y + along, width, height, length);
    }
    timber(dark, 0, 1, 0, 66, 1, 42);
    for (let i = -6; i <= 6; i++) timber(i % 2 ? 0xbf8245 : 0xe3a55c, i*5, 2, 0, 4.6, 1.3, 40);
    for (const side of [-1, 1]) {
      const edge = side * (deckHalf + 4);
      timber(oak, 0, 9, edge, 65, 3, 3);
      for (const end of [-28, 0, 28]) {
        timber(0x56351f, end, 7, edge, 5, 15, 5);
        timber(0xffce78, end, 15, edge, 5, 2, 5);
      }
    }
  }
}

export function landscape(colonies, scale, { deposits: sites, ridges, rivers, bridges }, valley) {
  const random = THREE.MathUtils.seededRandom;
  random(732);
  const pick = colors => colors[Math.floor(random() * colors.length)];
  const terrain = model((add, box) => {
    for (const [x,z] of ridges) {
      add(rock, 0x658744, x, -7, z, 106, 19, 77);
      for (let i = 0; i < 7; i++) {
        add(rock, pick([0x898574, 0xb2aa8d]), x + random()*76 - 38, 4, z + 21, 18, 16, 15);
      }
    }
    waterways(add, box, random, rivers, bridges);
    const bank = (rivers[1].top + rivers[1].bottom) / 2;
    for (const [x,z] of [[190,bank-56], [342,bank+49], [510,bank+54], [681,bank+59], [915,bank+58], [1090,580], [220,620]]) {
      const petals = pick([0xff9a54, 0xffecac, 0xc2adff]);
      for (let i = 0; i < 32; i++) {
        const px = x + random()*75 - 38, pz = z + random()*44 - 22;
        if (rivers.some(r => px > r.left - 6 && px < r.right + 6 && pz > r.top - 6 && pz < r.bottom + 6)) continue;
        add(spire, 0x466e32, px, 3, pz, 4, 8, 4);
        if (i % 2) add(rock, petals, px, 7, pz, 4, 3, 4);
      }
    }
    for (const c of colonies) {
      box(0xb58e5a,c.x,1,c.y+9*scale,268*scale,1,81*scale);
    }
    for (const { x, y } of sites.wood) {
      add(drum, oak, x, 2, y, 10, 5, 10);
      add(drum, 0xe6b97d, x, 4.6, y, 8, .5, 8);
    }
    for (const { x, y } of sites.gold) add(rock, 0x807465, x, 1, y, 30, 7, 22);
    for (const { x, y } of sites.food) {
      box(0x99562a,x,1,y,67,2,42);
      for (const side of [-1,1]) {
        box(oak,x,7,y+side*22,70,3,3);
        for (let dx=-33; dx<=33; dx+=22) box(oak,x+dx,6,y+side*22,3,13,3);
      }
    }
  });

  // Register the painted crossroads to the gates, leaving the river and ridge
  // outside the playable rectangle.
  const map = new THREE.Texture(valley);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const columns = [[terrainBounds.left,0], [0,.12], [colonies[0].x,.195], [colonies[1].x,.80], [W,.89], [terrainBounds.right,1]];
  const rows = [[terrainBounds.top,0], [0,.18], [colonies[0].y + 55,.33], [colonies[2].y + 35,.765], [H,.84], [terrainBounds.bottom,1]];
  const field = new THREE.PlaneGeometry(1, 1, columns.length - 1, rows.length - 1);
  rows.forEach(([z, v], j) => columns.forEach(([x, u], i) => {
    const index = j * columns.length + i;
    field.attributes.position.setXYZ(index, x, 0, z);
    field.attributes.uv.setXY(index, u, 1 - v);
  }));
  field.computeVertexNormals();
  const meadow = new THREE.Mesh(field, new THREE.MeshLambertMaterial({ map, color: 0xeaf4ff }));
  meadow.receiveShadow = true;
  terrain.add(meadow);
  return terrain;
}
