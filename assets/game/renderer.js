import { ARCHERY, COLONIES, H, RESOURCE_COLOR, TC_HP, W, arrowFade, arrowFlight, buildingScale, defenses, garrison, gateOffset, openPostSite, wallWidth } from "./rules.js";
import { sightSources, visible, SCOUT_RANGE } from "./vision.js";
import { clearPath } from "./movement.js";
import { MINE, mineSite } from "./mines.js";

function hiddenTown(state, c) {
  return state.started && state.viewer && c.id !== state.viewer.id && !c.inSight;
}

async function artwork(name, width) {
  const image = new Image();
  image.src = new URL(`../${name}.webp`, import.meta.url);
  await image.decode();
  if (!width || !window.createImageBitmap) return image;
  return createImageBitmap(image, {
    resizeWidth: width,
    resizeHeight: width * image.height / image.width,
    resizeQuality: "high",
  }).catch(() => image);
}

export function createRenderer(canvas, reducedMotion, onReady) {
  let game, selected, hovered;
  const ctx = canvas.getContext("2d");
  let dpr;

  // Keep whole sprite cells at more than twice their largest drawn size.
  // The valley also supplies the zoomable 3D terrain, so retain every pixel.
  let valley, settlements, people, walls;
  const ready = Promise.all([
    artwork("valley"), artwork("settlements", 720), artwork("people", 216), artwork("walls", 432),
  ]).then(images => {
    [valley, settlements, people, walls] = images;
  });
  const castleSize = 150 * buildingScale;
  const landmarkSize = 62 * buildingScale;
  const wallHeight = 112 * buildingScale;

  // Both sheets use three columns. Anchor each piece at its feet on the map.
  function sprite(sheet, column, row, x, y, size) {
    const cell = sheet.width / 3;
    ctx.drawImage(sheet, column * cell, row * cell, cell, cell, x - size / 2, y - size, size, size);
  }

  function building(c, index, team, x, y) {
    const size = index === -1 ? castleSize : landmarkSize;
    const active = selected?.id === c.id && selected.index === index;
    // Blend the foundations into worn ground around each entrance.
    ctx.save();
    ctx.translate(x, y + 10);
    ctx.scale(size, size * 0.36);
    const ground = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.72);
    ground.addColorStop(0, "#291704d9");
    ground.addColorStop(0.55, "#56321199");
    ground.addColorStop(0.76, "#cd995579");
    ground.addColorStop(1, "#cd995500");
    ctx.fillStyle = ground;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
    ctx.save();
    if (!c.alive) {
      // Only the foundation remains after a colony falls.
      ctx.beginPath();
      ctx.rect(x - size / 2, y - 5, size, 30);
      ctx.clip();
    } else if (active) {
      ctx.shadowBlur = 12 * dpr;
      ctx.shadowColor = "#fff8cd";
    }
    // Each column follows one colony from its town center through all three ages.
    sprite(settlements, team, index + 1, x, y + 20, size);
    ctx.restore();
  }

  function fortress(c, team) {
    const gateY = c.y + gateOffset;
    const row = walls.height / 3;
    const ring = () => ctx.drawImage(walls, 0, team * row, walls.width, row,
      c.x - wallWidth / 2, gateY - wallHeight, wallWidth, wallHeight);
    if (c.alive) {
      // Paint the far wall behind the keep and the gatehouse in front.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, gateY - 50 * buildingScale);
      ctx.clip();
      ring();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.structure.tilt);
    ctx.scale(1, 1 - c.structure.collapse * .24);
    ctx.translate(-c.x, -c.y);
    building(c, -1, team, c.x, c.y);
    ctx.restore();
    if (!c.alive) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, gateY - 50 * buildingScale, W, 50 * buildingScale);
    ctx.rect(c.x - 21 * buildingScale, gateY - 49 * buildingScale, 42 * buildingScale, 49 * buildingScale * (1 - c.structure.gate));
    ctx.clip("evenodd");
    ring();
    ctx.restore();
    for (const { x, y, buildLeft, hp, tier } of c.posts) {
      if (!hp) continue;
      const height = 29 - buildLeft / ARCHERY.seconds * 24;
      const stone = tier !== ARCHERY.tiers[1];
      ctx.fillStyle = stone ? "#bcb4a7" : "#5a311b";
      if (stone) ctx.fillRect(x - 11, y - height, 22, height);
      else for (const dx of [-10, 6]) ctx.fillRect(x + dx, y - height, 4, height);
      ctx.fillRect(x - 13, y - height, 26, 5);
      if (buildLeft) continue;
      ctx.fillStyle = c.color;
      ctx.fillRect(x - 10, y - 46, 20, 17);
      ctx.fillStyle = "#291d17";
      ctx.fillRect(x - 4, y - 42, 8, 11);
      ctx.fillStyle = tier === ARCHERY.tiers[2] ? "#d6cfc0" : "#efbc63";
      ctx.fillRect(x - 14, y - 48, 28, 3);
      if (stone) for (const dx of [-14, -3, 8]) ctx.fillRect(x + dx, y - 53, 6, 6);
    }
  }

  function nameplate(c) {
    ctx.save();
    const text = !c.alive ? `${c.name} · Fallen` : c.id === game.player ? `★ ${c.name}` : c.name;
    const small = canvas.clientWidth < 560;
    ctx.font = `bold ${small ? 26 : 15}px Georgia, serif`;
    const width = Math.min(ctx.measureText(text).width + 24, small ? 228 : castleSize);
    ctx.translate(c.x, c.y + gateOffset - 14);
    const w = width / 2;
    const h = small ? 18 : 11.5;
    ctx.beginPath();
    ctx.moveTo(-w, 0);
    ctx.lineTo(-w + 7, -h);
    ctx.lineTo(w - 7, -h);
    ctx.lineTo(w, 0);
    ctx.lineTo(w - 7, h);
    ctx.lineTo(-w + 7, h);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#351d0f";
    ctx.stroke();
    ctx.fillStyle = c.alive ? c.color : "#66594a";
    ctx.fill();
    const enamel = ctx.createLinearGradient(0, -h, 0, h);
    enamel.addColorStop(0, "#35180855");
    enamel.addColorStop(0.5, "#180d09a6");
    enamel.addColorStop(1, "#170b07df");
    ctx.fillStyle = enamel;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "#e5bc71";
    ctx.stroke();
    ctx.fillStyle = "#fff1c9";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 1, width - 20);
    ctx.restore();
  }

  function drawUnit(unit, team, soldier, age = 0) {
    const size = soldier ? 32 : 25;
    const lift = Math.abs(Math.sin((unit.stride || 0) / 5)) * 2;
    ctx.save();
    ctx.translate(unit.x, unit.y);
    if (age) {
      ctx.globalAlpha = Math.min(1, (1.6 - age) * 1.5);
      ctx.rotate((unit.left ? 1 : -1) * Math.min(1, age / .5) ** 2 * Math.PI / 2);
    }
    ctx.fillStyle = "#26180580";
    ctx.beginPath();
    ctx.ellipse(0, 0, size / 4, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    if (unit.left) ctx.scale(-1, 1);
    sprite(people, team, soldier ? 1 : 0, 0, 3 - lift, size);
    const harvesting = unit.state === "gather" && unit.task !== "food";
    if (["repair", "build", "mend"].includes(unit.state) || harvesting) {
      ctx.translate(6, -10);
      const angle = harvesting ? 1.8 * Math.sin(unit.timer * Math.PI / .8) ** 4 : 1.25 * (1 - unit.timer / .65);
      ctx.rotate(reducedMotion.matches ? .6 : angle);
      ctx.fillStyle = "#67381d";
      ctx.fillRect(-1, -10, 3, 12);
      ctx.fillStyle = "#bdcddd";
      if (harvesting && unit.task === "gold") ctx.fillRect(-7, -12, 15, 3);
      else if (harvesting) ctx.fillRect(0, -13, 6, 7);
      else ctx.fillRect(-4, -12, 9, 5);
    } else if (unit.carry) {
      ctx.fillStyle = RESOURCE_COLOR[unit.task];
      ctx.strokeStyle = "#29190d";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(-7, -11 - lift, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    if (soldier && unit.hp > 0 && unit.hp < unit.maxHp) bar(unit.x, unit.y - size, 20, unit.hp / unit.maxHp, "#90d5a1");
  }

  function bar(x, y, width, ratio, color) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, 5);
    ctx.fillStyle = color;
    ctx.fillRect(x - width / 2, y, width * Math.max(0, ratio), 3);
  }

  // A half-resolution veil keeps the soft edges independent of display density.
  // Erase sight from this layer alone, never from the painted map underneath.
  let fog, brush;
  function drawFog(project) {
    if (!fog) {
      const layer = document.createElement("canvas");
      layer.width = W / 2;
      layer.height = H / 2;
      fog = layer.getContext("2d");
      brush = fog.createRadialGradient(0, 0, .76, 0, 0, 1.16);
      brush.addColorStop(0, "#fff");
      brush.addColorStop(.35, "#ffffffed");
      brush.addColorStop(.75, "#ffffff35");
      brush.addColorStop(1, "#ffffff00");
    }
    fog.globalCompositeOperation = "copy";
    fog.fillStyle = "#0c172c91";
    fog.fillRect(0, 0, W / 2, H / 2);
    fog.globalCompositeOperation = "destination-out";
    fog.fillStyle = brush;
    // The orthographic camera maps the ground to an affine transform. Sample
    // it once after render so every source follows the latest zoom and pan.
    const [left, top] = project(0, 0, 0);
    const [right, bottom] = project(W, H, 0);
    fog.save();
    fog.setTransform((right - left) / (2 * W), 0, 0, (bottom - top) / (2 * H), left / 2, top / 2);
    for (const { x, y, radius } of sightSources(game.viewer)) {
      fog.save();
      fog.translate(x, y);
      fog.scale(radius, radius);
      fog.fillRect(-1.16, -1.16, 2.32, 2.32);
      fog.restore();
    }
    fog.restore();
    ctx.drawImage(fog.canvas, 0, 0, W, H);

    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    for (const track of game.viewer.tracks) {
      const [x, y] = project(track.x, track.y, 0);
      ctx.globalAlpha = .35 + .45 / (1 + (game.t - track.at) / 5);
      ctx.strokeStyle = "#ffe6b6";
      ctx.fillStyle = track.color;
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRivers(scale) {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = "#28778c";
    for (const r of game.rivers) ctx.fillRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    for (const { x, y, horizontal } of game.bridges) {
      ctx.save();
      ctx.translate(x, y);
      if (!horizontal) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "#573b26";
      ctx.fillRect(-32, -22, 64, 44);
      ctx.fillStyle = "#edb770";
      for (let i = -32; i < 32; i += 8) ctx.fillRect(i, -18, 7, 36);
      ctx.restore();
    }
    ctx.restore();
  }

  function minimap() {
    const scale = 144 / W;
    ctx.save();
    ctx.translate(W - 158, H - 98);
    ctx.fillStyle = "#201913";
    ctx.fillRect(-5, -5, 154, 94);
    ctx.strokeStyle = "#ddb577";
    ctx.strokeRect(-3, -3, 150, 90);
    ctx.globalAlpha = 0.6;
    ctx.drawImage(valley, 0, 0, 144, 84);
    ctx.globalAlpha = 1;
    drawRivers(scale);
    for (const c of game.colonies) {
      if (!c.alive) continue;
      ctx.fillStyle = c.color;
      if (!hiddenTown(game, c)) {
        ctx.strokeStyle = "#fff4d9";
        ctx.fillRect(c.x * scale - 5, c.y * scale - 5, 10, 10);
        ctx.strokeRect(c.x * scale - 5, c.y * scale - 5, 10, 10);
      }
      ctx.strokeStyle = "#201913";
      for (const unit of c.soldiers) {
        if (unit.mode === "heal") continue;
        ctx.beginPath();
        ctx.arc(unit.x * scale, unit.y * scale, 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  let battlefield;
  let sceneRequested = false;
  async function prepareScene() {
    if (sceneRequested) return;
    sceneRequested = true;
    try {
      const { createBattlefield } = await import("../battlefield.js");
      battlefield = createBattlefield(canvas, COLONIES, buildingScale, valley, onReady);
      if (battlefield) onReady();
    } catch (error) {
      console.warn("Using the painted battlefield instead of WebGL.", error);
    }
  }

  function structureState(c) {
    const hit = Math.max(0, 1 - (game.t - (c.lastStrike ?? -Infinity)) / .48);
    const repair = Math.max(0, 1 - (game.t - (c.lastRepair ?? -Infinity)) / .4);
    const progress = c.gateHp - (repair && !reducedMotion.matches ? Math.max(0, c.gateHp - c.beforeRepair) * repair ** 2 : 0);
    const gate = progress / defenses[c.age].maxGateHp;
    const collapse = c.alive ? Math.max(0, 1 - c.hp / (TC_HP * .4)) : 0;
    const shake = reducedMotion.matches || game.over ? 0 : Math.sin(game.t * 36) * hit;
    return { gate, collapse, repair, shake, tilt: collapse * (.105 + shake * .05),
      rebuilding: c.alive && (repair > 0 || c.villagers.some(v => v.state === "repair")) };
  }

  const haze = ctx.createLinearGradient(0, 0, 0, 250);
  haze.addColorStop(0, "#ffdb9544");
  haze.addColorStop(.55, "#ffcd8121");
  haze.addColorStop(1, "#ffcd8100");

  function drawSky() {
    ctx.save();
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, 250);
    const t = reducedMotion.matches ? 0 : game.t;
    ctx.strokeStyle = "#412c26c9";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const x = (t * 20 + 170 + Math.ceil(i / 2) * 27) % (W + 200) - 100;
      const y = 48 + Math.sin(t * .8 + i) * 4 + (i % 2 ? 1 : -1) * i * 4;
      const wing = 4 * Math.sin(t * 5 + i);
      ctx.moveTo(x - 7, y - wing);
      ctx.quadraticCurveTo(x - 3, y - 3, x, y + 2);
      ctx.quadraticCurveTo(x + 3, y - 3, x + 7, y - wing);
    }
    ctx.stroke();
    ctx.restore();
  }

  function draw(state, selection, hover, placement) {
    const width = canvas.clientWidth;
    if (!width) return;
    // Match the display instead of allocating a desktop-size overlay on a phone.
    const pixels = Math.min(2 * W, Math.max(W, Math.ceil(width * devicePixelRatio / 12) * 12));
    if (canvas.width !== pixels) {
      dpr = pixels / W;
      canvas.width = pixels;
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    game = state;
    selected = selection;
    hovered = hover;
    for (const c of game.colonies) {
      if (selected?.id === c.id && hiddenTown(game, c)) selected = null;
      c.structure = structureState(c);
    }
    for (const tree of game.deposits.wood) tree.lean = null;
    for (const c of game.colonies) for (const worker of c.villagers) {
      if (worker.task !== "wood" || worker.state !== "gather" || reducedMotion.matches) continue;
      const impact = (1.6 - worker.timer) % 0.8 / 0.8 - 0.5;
      const tree = game.viewer ? game.deposits.wood.find(t => t.id === worker.site.id) : worker.site;
      tree.lean = impact > 0
        ? (worker.left ? -1 : 1) * Math.sin(impact * Math.PI * 4) * (0.3 - impact * 0.6) : 0;
    }
    battlefield?.render(game, selected);
    if (battlefield && game.started) {
      ctx.clearRect(0, 0, W, H);
      drawSky();
      for (const c of game.colonies) {
        for (const unit of c.soldiers) {
          if (unit.mode !== "heal" && unit.hp < unit.maxHp) bar(...battlefield.project(unit.drawX, unit.drawY, 39), 20, unit.hp / unit.maxHp, "#90d5a1");
        }
      }
    } else {
      drawPaintedMap();
    }
    drawIndicators(placement);
  }

  function drawPaintedMap() {
    // Crop out the illustration's permanent forest during non-WebGL matches.
    if (game.started) ctx.drawImage(valley, valley.width*.23, valley.height*.29, valley.width*.54, valley.height*.58, 0, 0, W, H);
    else ctx.drawImage(valley, 0, 0, W, H);
    drawRivers(1);
    for (const { x, y, height, cut, lean } of game.deposits.wood) {
      const age = cut ? game.t - cut.at : 0;
      if (cut && (age >= 1.4 || reducedMotion.matches)) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(cut ? cut.direction * Math.min(1, age / .85) ** 2 * Math.PI / 2 : lean);
      if (cut) ctx.globalAlpha = Math.min(1, (1.4 - age) / .4);
      sprite(settlements, 0, 4, 0, 4, height);
      ctx.restore();
    }
    for (const { x, y, remaining } of game.deposits.food) if (remaining) sprite(settlements, 1, 4, x, y + 32, 70);
    for (const { x, y, remaining } of game.deposits.gold) if (remaining) sprite(settlements, 2, 4, x, y + 18, 57);
    game.colonies.forEach((c, team) => {
      fortress(c, team);
      for (let i = 0; i < c.age; i++) {
        const [dx, dy] = c.spots[i];
        building(c, i, team, c.x + dx, c.y + dy);
      }
    });
    if (game.started) {
      for (const { guide, from, resource, heading, stride } of game.wagons) {
        ctx.save();
        ctx.translate(guide.x, guide.y);
        if (Math.cos(heading) < 0) ctx.scale(-1, 1);
        ctx.fillStyle = "#653a20";
        ctx.fillRect(-19, -13, 36, 5);
        ctx.fillRect(9, -16, 15, 9);
        ctx.fillRect(20, -22, 8, 8);
        ctx.fillStyle = "#fff0ce";
        ctx.fillRect(-12, -23, 15, 12);
        ctx.fillStyle = from.color;
        ctx.fillRect(-7, -23, 5, 12);
        ctx.fillStyle = RESOURCE_COLOR[resource];
        ctx.fillRect(-20, -19, 8, 7);
        for (const x of [-15, -2]) {
          ctx.save();
          ctx.translate(x, -5);
          ctx.rotate(reducedMotion.matches ? 0 : stride / 5);
          ctx.fillStyle = "#352416";
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI*2);
          ctx.fill();
          ctx.fillStyle = "#dfb06a";
          ctx.fillRect(-4, -1, 8, 2);
          ctx.restore();
        }
        ctx.restore();
      }
      for (const { unit, team, at } of game.fallen) drawUnit(unit, team, !!unit.maxHp, game.t - at);
      game.colonies.forEach((c, team) => {
        for (const v of c.villagers) if (v.state !== "sheltered") drawUnit(v, team, false);
        for (const s of c.soldiers) if (s.mode !== "heal") drawUnit(s, team, true);
      });
    }
  }

  function drawSmoke(c, project) {
    const elapsed = game.t - c.lastStrike;
    if (game.over || !c.alive || c.lastStrike == null || elapsed >= 3 || reducedMotion.matches || c.structure.rebuilding) return;
    const gate = c.gateHit;
    const height = (gate ? 26 * c.structure.gate : 66) * buildingScale;
    const depth = c.y + (gate ? gateOffset : 0);
    const [x, y] = project(c.x, depth, height);
    const scale = (project(c.x + 20, depth, height)[0] - x) / 20;
    ctx.save();
    ctx.translate(x, battlefield ? y : y - height);
    ctx.scale(scale, scale);
    for (let i = 0; i < 16; i++) {
      const t = (game.t / 2.6 + i / 16) % 1;
      ctx.globalAlpha = (1 - t * t) * Math.min(1, (3 - elapsed) / 2) * 0.78;
      ctx.fillStyle = t < 0.08 ? "#ff9b39" : i % 2 ? "#302d2d" : "#625957";
      ctx.beginPath();
      ctx.arc((i % 2 ? 1 : -1) * 7 + t * 43 + Math.sin(i * 4 + t * 5) * 6, -t * 126, 6 + t * 19, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawProjectile(arrow, project) {
    if (game.viewer && !visible(game.viewer, arrow.shot ? { x: arrow.x2, y: arrow.y2 } : arrow.target)) return;
    const [x, y] = project(arrow.x1, arrow.y1, arrow.height);
    const { target } = arrow;
    const [endX, endY] = arrow.shot ? project(arrow.x2, arrow.y2, 14)
      : project(target.drawX ?? target.x, target.drawY ?? target.y, 14);
    if (arrow.shot || reducedMotion.matches) {
      ctx.strokeStyle = "#ffde87";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      return;
    }

    const dx = endX - x, dy = endY - y;
    const lift = Math.min(44, 10 + Math.hypot(dx, dy) * .16);
    const progress = 1 - (arrow.life - arrowFade) / arrowFlight;
    const head = Math.min(1, progress), tail = Math.max(0, progress - .55);
    const height = t => y + dy * t - 4 * lift * t * (1 - t);
    const slope = t => dy + 4 * lift * (2 * t - 1);
    const tipX = x + dx * head, tipY = height(head);
    const startX = x + dx * tail, startY = height(tail);
    ctx.save();
    ctx.globalAlpha = Math.min(1, arrow.life / arrowFade);
    ctx.lineCap = "round";
    // Trace only the moving section of the parabola, following its tangent at the tail.
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo((startX + tipX) / 2, startY + slope(tail) * (head - tail) / 2, tipX, tipY);
    const trail = ctx.createLinearGradient(startX, startY, tipX, tipY);
    trail.addColorStop(0, "#ff951000");
    trail.addColorStop(.65, "#ffb427cc");
    trail.addColorStop(1, "#fff9c5");
    ctx.strokeStyle = trail;
    ctx.lineWidth = 3;
    ctx.shadowColor = "#ff8a13";
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.translate(tipX, tipY);
    ctx.rotate(Math.atan2(slope(head), dx));
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff8ca";
    ctx.strokeStyle = "#582908";
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-10, -4);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-10, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawIndicators(placement) {
    const project = (x, y, height) => battlefield && game.started ? battlefield.project(x, y, height) : [x, y];
    if (game.started && game.viewer) drawFog(project);
    for (const c of game.colonies) for (const m of c.mines ?? []) {
      const [x, y] = project(m.x, m.y, 0);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#251c17";
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.fillStyle = game.t >= m.armedAt ? "#ffb442" : "#bbb";
      ctx.fillRect(-2.5, -2.5, 5, 5);
      ctx.restore();
    }
    if (placement?.point) {
      const { x, y } = placement.point;
      const mine = placement.action === "mine";
      const valid = placement.scout ? x >= 0 && x <= W && y >= 0 && y <= H && clearPath(game.plots, placement.point, placement.point)
        : mine ? mineSite(game, game.viewer, placement.point)
        : visible(game.viewer, placement.point) && openPostSite(game, placement.point);
      const [cx, cy] = project(x, y, 0);
      const radius = placement.scout ? SCOUT_RANGE : mine ? MINE.radius : ARCHERY.tiers[game.viewer.age].range;
      const rx = project(x + radius, y, 0)[0] - cx;
      const ry = project(x, y + radius, 0)[1] - cy;
      ctx.save();
      ctx.strokeStyle = valid ? "#acffd0" : "#ff8777";
      ctx.fillStyle = valid ? "#48ff9830" : "#ff462430";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, 2*Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeRect(cx - 16, cy - 12, 32, 24);
      ctx.fillStyle = "#201913e6";
      ctx.fillRect(cx - 55, cy - 48, 110, 25);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = "bold 14px Georgia";
      ctx.textAlign = "center";
      ctx.fillText(!valid ? "Blocked" : placement.scout ? "Scout here" : mine ? "Lay mine" : "Build here", cx, cy - 31);
      ctx.restore();
    }
    for (const [team, c] of game.colonies.entries()) {
      for (const p of c.posts) {
        if (!p.hp) continue;
        const [px, py] = battlefield ? project(p.x, p.y, p.tier === ARCHERY.tiers[3] ? 80 : 65) : [p.x, p.y - 60];
        if (game.player && c.posts.length > 1) {
          ctx.save();
          ctx.font = "bold 13px Georgia";
          ctx.textAlign = "center";
          ctx.fillStyle = "#241f18";
          ctx.fillRect(px - 10, py - 29, 20, 17);
          ctx.fillStyle = "#ffda85";
          ctx.fillText(p.id.split("-").at(-1), px, py - 16);
          ctx.restore();
        }
        if (p.buildLeft) bar(px, py, 44, 1 - p.buildLeft / ARCHERY.seconds, "#a9dcff");
        if (p.hp < p.tier.maxHp) bar(px, py - 7, 44, p.hp / p.tier.maxHp, "#ffd466");
        const inside = garrison(c, p);
        if (inside) {
          ctx.fillStyle = "#241f18";
          ctx.fillRect(px - 19, py - 3, 38, 9);
          for (let i = 0; i < ARCHERY.capacity; i++) {
            ctx.fillStyle = i < inside ? "#ffda85" : "#74644c";
            ctx.fillRect(px - 16 + i * 9, py - 1, 5, 5);
          }
        }
      }
      if (hiddenTown(game, c)) continue;
      const [x, base] = project(c.x, c.y + gateOffset + 4, 3);
      drawSmoke(c, project);
      if (c.soldiers.some(s => s.mode === "heal")) {
        const [cx, cy] = battlefield ? project(c.x, c.y, 96) : [c.x, c.y - castleSize];
        const y = cy - (reducedMotion.matches ? 0 : 4 * Math.sin(game.t * 5));
        ctx.fillStyle = "#11352e";
        ctx.beginPath();
        ctx.arc(cx, y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#75ffac";
        ctx.fillRect(cx - 7, y - 2, 14, 4);
        ctx.fillRect(cx - 2, y - 7, 4, 14);
      }
      if (hovered === c.id) {
        ctx.save();
        ctx.translate(x - c.x, base - c.y - gateOffset - 4);
        nameplate(c);
        ctx.restore();
      }
      const { maxGateHp } = defenses[c.age];
      if (c.alive && (hovered === c.id || c.gateHp < maxGateHp)) {
        const [cx, top] = battlefield && game.started ? battlefield.flagTop(team) : [c.x, c.y - castleSize];
        const y = Math.max(6, top - 12);
        if (c.gateHp) bar(cx, y, 105, c.gateHp / maxGateHp, "#ffd466");
        else bar(cx, y, 105, c.hp / TC_HP, "#90d5a1");
      }
      if (c.research) bar(x, base + 6, 105, 1 - c.research.left / 8, "#a9dcff");
    }

    for (const arrow of game.arrows) drawProjectile(arrow, project);
    for (const blast of game.blasts) {
      const [x, y] = project(blast.x, blast.y, 0);
      const t = reducedMotion.matches ? .3 : (game.t - blast.at) / .85;
      const radius = Math.abs(project(blast.x + MINE.radius, blast.y, 0)[0] - x) * Math.min(1, .35 + t * 3);
      ctx.save();
      ctx.globalAlpha = 1 - t;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, t < .4 ? "#fffbd2" : "#584237");
      glow.addColorStop(.55, t < .5 ? "#ff8216" : "#523e36");
      glow.addColorStop(1, "#aa340000");
      ctx.fillStyle = glow;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      ctx.strokeStyle = "#ffcf75";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, y, radius, radius * .6, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
    }
    if (game.started) minimap();
  }

  // Controls

  function hit(game, x, y) {
    if (battlefield && game.started) {
      const target = battlefield.hit(x, y);
      if (target && game.colonies.some(c => c.id === target.id && hiddenTown(game, c))) return null;
      return target;
    }
    for (const c of game.colonies) {
      if (hiddenTown(game, c)) continue;
      for (let i = 0; i < c.age; i++) {
        const [dx, dy] = c.spots[i];
        if (Math.abs(x - c.x - dx) < landmarkSize / 2 && y > c.y + dy + 20 - landmarkSize && y < c.y + dy + 20) return { id: c.id, index: i };
      }
      const dx = Math.abs(x - c.x);
      const dy = y - c.y;
      const wall = c.alive && dx < wallWidth / 2 && dy > gateOffset - wallHeight && dy <= gateOffset;
      if (wall || (dx < castleSize / 2 && dy > 20 - castleSize && dy < 25)) return { id: c.id, index: -1 };
    }
    return null;
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return [(event.clientX - rect.left) * (W / rect.width), (event.clientY - rect.top) * (H / rect.height)];
  }

  return {
    ready,
    prepareScene, draw, hit, canvasPoint,
    ground: (x, y) => battlefield ? battlefield.ground(x, y) : { x: Math.round(x), y: Math.round(y) },
    get is3D() { return !!battlefield; },
    reset: () => battlefield?.reset(),
    navigate: (x, y) => battlefield?.navigate(x, y),
  };
}
