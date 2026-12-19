import { createMatch } from "./game/engine.js";
import { createRenderer } from "./game/renderer.js";
import { winChances } from "./game/forecast.js";
import { AGES, AGE_COST, COLONIES, PEACE, SOLDIER, VILLAGER, afford, canRecall, clock, costText, defenses, fireBonus, garrison, guards, hostile, repairers } from "./game/rules.js";

export const ready = (async () => {
  const root = document.getElementById("skirmish");

  const canvas = root.querySelector("canvas");
  const $ = (selector) => root.querySelector(selector);
  const overlay = $("[data-overlay]");
  const stock = $(".stock");
  const info = $("[data-info]");
  const logList = $("[data-log]");
  const decisions = $("[data-decisions]");
  const feedStatus = $("[data-feed-status]");
  const attackSlot = $("[data-attack]");
  const buttons = Object.fromEntries(
    [...root.querySelectorAll("[data-action]")].map((button) => [button.dataset.action, button]),
  );

  let match, game;
  let tracking;
  let speed = 1;
  let visible = false;
  let frameId;
  let lastFrame, nextFrame;
  const mobile = matchMedia("(max-width: 740px), (pointer: coarse)");
  let lastRefresh = 0;
  let selected = null;
  let hovered = null;
  const colony = (id) => game.colonies.find((c) => c.id === id);
  function reset(player, controller) {
    checkpoint();
    tracking = null;
    match = createMatch({ player, controller, reducedMotion, onDecision: decision, onLog: renderLog });
    game = match.game;
  }

  function renderLog(lines) {
    logList.replaceChildren(...lines.map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }));
  }

  function decision(c, order, detail, reason, source, reply) {
    const row = document.createElement("li");
    row.style.setProperty("--team-color", c.color);
    const speech = source === "Built-in" ? `“${reason}”` : reason;
    for (const [tag, text] of [["strong", c.commander], ["time", clock(game.t)], ["span", order], ["p", speech], ["small", `${c.name} · ${detail}`]]) {
      const part = document.createElement(tag);
      part.textContent = text;
      if (tag === "p" && reply) {
        part.append(document.createElement("br"), `${reply.commander}: “${reply.line}”`);
      }
      if (tag === "small" && !c.ai) part.append(` · ${source}`);
      row.append(part);
    }
    const offset = decisions.scrollTop;
    decisions.prepend(row);
    if (decisions.childElementCount > 60) decisions.lastElementChild.remove();
    // Keep the same order in view while someone reads earlier decisions.
    if (offset > 0) decisions.scrollTop = offset + row.getBoundingClientRect().height;
  }
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = createRenderer(canvas, reducedMotion, () => {
    if (!running()) draw();
    if (renderer.is3D && game.started && !selected) info.textContent = cameraHint;
  });
  const { prepareScene, canvasPoint } = renderer;
  const draw = () => renderer.draw(game, selected, hovered);
  const hit = (x, y) => renderer.hit(game, x, y);

  function screen(name) {
    root.dataset.screen = name;
    root.focus({ preventScroll: true });
    requestAnimationFrame(() => root.scrollIntoView({ behavior: "instant" }));
  }

  function explore(id) {
    const c = colony(id);
    selected = { id, index: -1 };
    for (const button of $("[data-chapters]").children) {
      button.setAttribute("aria-pressed", String(button.dataset.id === id));
    }
    info.textContent = `${c.name} · ${c.summary}`;
    if (mapReady) draw();
  }

  for (const c of COLONIES) {
    const chapter = document.createElement("button");
    chapter.dataset.id = c.id;
    chapter.textContent = c.name;
    for (const text of [c.years, c.role]) {
      const detail = document.createElement("small");
      detail.textContent = text;
      chapter.append(detail);
    }
    chapter.addEventListener("click", () => explore(c.id));
    $("[data-chapters]").append(chapter);
  }

  $("[data-play]").addEventListener("click", showPicker);
  $("[data-watch]").addEventListener("click", () => start(null));
  $("[data-back]").addEventListener("click", () => screen("guide"));
  $("[data-exit]").addEventListener("click", () => {
    if (running() && !window.confirm("End this match and return to the field guide?")) return;
    const id = game.player ?? COLONIES[0].id;
    reset();
    hovered = null;
    logList.replaceChildren();
    screen("guide");
    scheduleFrames();
    explore(id);
    refresh();
  });

  function showOverlay(title, text, actions) {
    const heading = document.createElement("p");
    heading.className = "game-overlay-title";
    heading.textContent = title;
    const body = document.createElement(game.recap ? "ol" : "p");
    if (game.recap) {
      const speaker = document.createElement("small");
      speaker.textContent = game.recap.speaker;
      heading.append(speaker);
      body.className = "battle-recap";
      body.setAttribute("aria-label", game.recap.title);
      for (const step of game.recap.steps) {
        const line = document.createElement("li");
        const time = document.createElement("span");
        time.textContent = clock(step.at);
        line.append(time, step.text);
        body.append(line);
      }
    } else body.textContent = text;
    showChoices(actions, heading, body);
  }

  function showChoices(actions, ...intro) {
    const choices = document.createElement("div");
    choices.className = "game-picks";
    actions.forEach(({ label: buttonLabel, detail, color, onClick }, team) => {
      const button = document.createElement(onClick ? "button" : "div");
      button.className = "game-pick";
      if (color) {
        button.classList.add("colony-choice");
        button.style.setProperty("--castle", `${team * 50}%`);
        button.style.setProperty("--team-color", color);
      }
      button.textContent = buttonLabel;
      if (detail) {
        const small = document.createElement("small");
        small.textContent = detail;
        button.append(small);
      }
      if (onClick) button.addEventListener("click", onClick);
      choices.append(button);
    });
    overlay.replaceChildren(...intro, choices);
    $(".orders").hidden = true;
    overlay.hidden = false;
  }

  function showPicker() {
    prepareScene();
    if (game.over) {
      reset();
      logList.replaceChildren();
      explore(COLONIES[0].id);
    }
    screen("banners");
    showOverlay(
      "Choose your banner",
      "Every tree, farm and mine is shared. Protect your villagers as they travel farther for supplies. Keep the last town center standing.",
      COLONIES.map((c) => ({ label: c.name, detail: `${c.years}\n${c.unit.plural} · ${c.unit.trait}`, color: c.color, onClick: () => play(c.id) })),
    );
    overlay.querySelectorAll(".colony-choice").forEach((button, i) => {
      button.dataset.banner = COLONIES[i].banner;
      for (const key of ["advantage", "drawback"]) {
        const line = document.createElement("strong");
        line.className = key;
        line.textContent = COLONIES[i][key];
        button.querySelector("small").append(line);
      }
      const action = document.createElement("span");
      action.textContent = "Lead colony  ↗";
      button.append(action);
    });
  }

  function finish() {
    const current = game.player;
    if (tracking) {
      checkpoint(!game.recap ? "stalemate" : colony(current).alive ? "win" : "loss");
      tracking = null;
    }
    const pick = [{ label: "Choose a colony", onClick: showPicker }];
    if (!game.recap) return showOverlay("Stalemate", "The last soldiers have fallen and no colony can afford reinforcements.", pick);
    if (!current) return showOverlay(game.recap.title, "", pick);
    const won = colony(current).alive;
    showOverlay(`${won ? "Victory" : "Defeat"} · ${game.recap.title}`, "", [
      { label: "Play again", detail: colony(current).name, onClick: () => play(current) },
      { label: "Choose another colony", onClick: showPicker },
    ]);
  }

  // Only the player controls count, not spectator or WebMCP starts.
  function play(id) {
    start(id);
    const started = fetch("/api/events/game-start", { method: "POST", keepalive: true })
      .then(response => response.ok ? response.json() : null).catch(() => null);
    tracking = { started, activeMs: 0, savedMs: 0 };
  }

  function checkpoint(outcome) {
    if (!tracking || (!outcome && tracking.activeMs === tracking.savedMs)) return;
    tracking.savedMs = tracking.activeMs;
    const activeMs = Math.round(tracking.activeMs);
    tracking.started.then(result => {
      if (!result) return;
      return fetch("/api/events/game-progress", {
        method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId: result.matchId, activeMs, outcome }),
      });
    }).catch(() => {});
  }

  const cameraHint = "Select a building and press + to zoom in, or tap the minimap to move.";
  function start(playerId, controller = "computer") {
    prepareScene();
    renderer.reset();
    reset(playerId, controller);
    decisions.replaceChildren();
    screen("table");
    scheduleFrames();
    selected = null;
    hovered = null;
    info.textContent = renderer.is3D ? cameraHint : "Select a town center or building to see what I worked on there.";
    if (!playerId) {
      showChoices(COLONIES.map(c => ({ label: c.name, detail: AGES[0], color: c.color })));
      for (const card of overlay.querySelectorAll(".colony-choice")) {
        const forecast = document.createElement("span");
        forecast.className = "win-chance";
        forecast.append("Win chance", document.createElement("strong"));
        card.append(forecast);
      }
      refresh();
      return;
    }
    overlay.hidden = true;
    $(".orders").hidden = false;
    setText("leader", colony(playerId).name);

    attackSlot.replaceChildren(...game.colonies.filter((c) => c.id !== playerId).map((enemy) => {
      const row = document.createElement("div");
      row.dataset.target = enemy.id;
      row.style.setProperty("--team-color", enemy.color);
      const name = document.createElement("strong");
      name.textContent = enemy.name;
      const treaty = document.createElement("button");
      const attack = document.createElement("button");
      treaty.type = attack.type = "button";
      attack.textContent = "Attack";
      attack.setAttribute("aria-label", `Attack ${enemy.name}`);
      attack.addEventListener("click", () => command({ colony: playerId, action: "attack", target: enemy.id }));
      treaty.addEventListener("click", () => command({ colony: playerId, action: treaty.dataset.order, target: enemy.id }));
      row.append(name, treaty, attack);
      return row;
    }));
    refresh();
  }

  const running = () => game.started && !game.over;

  function command(order, source) {
    if (!mapReady) return info.textContent;
    const { colony: id, action } = order;
    if (action === "start" || action === "arena") {
      if (action === "start" && !colony(id)) return "Unknown colony.";
      if (running()) return "A match is already running.";
      if (action === "arena") start(null, "agent");
      else start(id);
      return;
    }
    const error = match.command(order, source);
    if (!error) refresh();
    return error;
  }

  for (const action of ["villager", "soldier", "age", "horn", "recall"]) {
    buttons[action].addEventListener("click", () => command({ colony: game.player, action }));
  }
  buttons.speed.addEventListener("click", () => {
    speed = speed % 3 + 1;
    buttons.speed.textContent = `Speed ${speed}×`;
  });

  function setText(name, value) {
    root.querySelector(`[data-stat="${name}"]`).textContent = value;
  }

  function defenseStatus(c) {
    const crew = repairers(c);
    if (crew) return `${crew} repairing walls`;
    if (!c.villagers.some(v => v.state === "retreat" || v.state === "sheltered")) return "";
    return `${garrison(c)}/${c.villagers.length} sheltered · +${fireBonus(c)}% fire rate`;
  }

  function refresh() {
    feedStatus.textContent = game.over ? "Final" : `Live · ${clock(game.t)}`;
    const allies = game.colonies.filter(team => team.ally);
    const alliance = $("[data-alliance]");
    alliance.hidden = !running() || !allies.length;
    if (!alliance.hidden) {
      const text = `Alliance · ${allies[0].name} & ${allies[1].name} against ${game.colonies.find(team => !team.ally).name}`;
      if (alliance.textContent !== text) alliance.textContent = text;
    }
    if (running() && !game.player) {
      const chances = winChances(game.colonies);
      overlay.querySelectorAll(".win-chance strong").forEach((value, i) => {
        const percent = `${chances[i]}%`;
        if (value.textContent === percent) return;
        value.textContent = percent;
        value.parentElement.style.setProperty("--chance", percent);
      });
      overlay.querySelectorAll("small").forEach((row, i) => {
        const team = game.colonies[i];
        const units = defenseStatus(team) || `${team.villagers.length} villagers · ${team.soldiers.length} ${team.soldiers.length === 1 ? team.unit.name : team.unit.plural}`;
        row.textContent = team.alive ? `${team.commander}\n${AGES[team.age]} · ${team.hp} HP\nGate: ${team.gateHp}/${defenses[team.age].maxGateHp} HP\n${units}` : "Fallen";
      });
    }
    const c = running() && colony(game.player);
    const resources = colony(game.recap?.winner ?? game.player ?? hovered ?? selected?.id) ?? game.colonies.find(team => team.alive);
    stock.hidden = running() && !game.player && !selected;
    stock.style.setProperty("--team", `${game.colonies.indexOf(resources) * 50}%`);
    stock.setAttribute("aria-label", game.started ? `${resources.name} status` : "Starting supplies");
    for (const key of ["food", "wood", "gold", "hp"]) setText(key, Math.floor(resources[key]));
    setText("villagers", resources.villagers.length);
    setText("soldiers", resources.soldiers.length);
    setText("age", AGES[resources.age] + (resources.research ? " ↑" : ""));
    setText("clock", !game.started ? "Skirmish" : game.over ? "Match ended" : game.war ? "War!" : `Peace ${clock(PEACE - game.t)}`);
    if (c) {
      setText("gate", c.gateHp ? `Gate · ${c.gateHp}/${defenses[c.age].maxGateHp} HP` : "Gate breached");
      const remaining = game.colonies.filter(team => hostile(c, team)).length;
      setText("objective", defenseStatus(c) || (!c.age ? `Advance to the Feudal Age to unlock ${c.unit.plural}.`
        : !game.war ? `Train ${c.unit.plural} before the peace treaty ends.`
        : `Protect your town center. ${remaining} rival${remaining === 1 ? " remains" : "s remain"}.`));
    }
    setText("queue", c && c.queue.length ? `Training: ${c.queue.map(item => item.kind === "soldier" ? c.unit.name : item.kind).join(", ")}` : "");

    const nextCost = c && AGE_COST[c.age + 1];
    buttons.villager.disabled = !c || c.queue.length >= 5 || !afford(c, VILLAGER);
    buttons.soldier.disabled = !c || c.age < 1 || c.queue.length >= 5 || !afford(c, SOLDIER);
    if (c) buttons.soldier.textContent = `${c.unit.name} · ${c.age < 1 ? "needs Feudal Age" : costText(SOLDIER)}`;
    buttons.age.disabled = !nextCost || Boolean(c.research) || !afford(c, nextCost);
    buttons.age.textContent = !c ? "Advance age"
      : nextCost ? `Advance to ${AGES[c.age + 1]} · ${costText(nextCost)}` : "Imperial Age reached";
    buttons.horn.disabled = !c || game.war;
    buttons.recall.disabled = !c || !c.soldiers.some(canRecall);
    if (c) attackSlot.querySelectorAll("[data-target]").forEach(row => {
      const other = colony(row.dataset.target);
      const [treaty, attack] = row.querySelectorAll("button");
      const partner = c.ally === other.id;
      const pending = c.offer === other.id;
      const broken = c.betrayedBy.includes(other.id) || other.betrayedBy.includes(c.id);
      treaty.dataset.order = partner ? "betray" : pending ? "withdraw" : "ally";
      treaty.disabled = !partner && (!match.canAlly(c, other) || (c.offer && !pending && other.offer !== c.id));
      treaty.textContent = partner ? "Betray" : !other.alive ? "Fallen" : broken ? "Trust broken"
        : treaty.disabled ? "Unavailable" : pending ? "Withdraw offer" : other.offer === c.id ? "Accept pact" : "Offer alliance";
      treaty.setAttribute("aria-label", `${treaty.textContent} · ${other.name}`);
      attack.disabled = !game.war || !hostile(c, other) || !guards(c);
    });
  }

  canvas.addEventListener("click", (event) => {
    const point = canvasPoint(event);
    if (game.started && renderer.navigate(...point)) return;
    const target = hit(...point);
    if (root.dataset.screen === "guide") {
      if (event.pointerType === "touch") hover(target?.id);
      if (target) explore(target.id);
      return;
    }
    selected = target;
    if (event.pointerType === "touch") hovered = selected?.id;
    if (!running() && mapReady) {
      refresh();
      draw();
    }
    if (!selected) return;
    const c = colony(selected.id);
    if (selected.index < 0) {
      info.textContent = `${c.name} · ${c.years}. ${c.summary} Currently in the ${AGES[c.age]}.`;
    } else {
      const [name, note] = c.buildings[selected.index];
      info.textContent = `${c.name} · ${name}. ${note}`;
    }
  });

  function hover(id) {
    if (id === hovered) return;
    hovered = id;
    canvas.style.cursor = id ? "pointer" : "";
    if (!running() && mapReady) {
      refresh();
      draw();
    }
  }

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch") hover(hit(...canvasPoint(event))?.id);
  });
  canvas.addEventListener("pointerleave", () => hover(null));
  document.addEventListener("pointerdown", (event) => {
    if (event.target !== canvas) hover(null);
  });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    scheduleFrames();
  }).observe(root);
  document.addEventListener("visibilitychange", scheduleFrames);
  window.addEventListener("pagehide", () => checkpoint());

  function scheduleFrames() {
    cancelAnimationFrame(frameId);
    if (!visible || document.hidden || !running()) return checkpoint();
    // Never charge the simulation for time spent offscreen.
    lastFrame = nextFrame = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  function frame(now) {
    if (now + 1 >= nextFrame) {
      const interval = 1000 / (mobile.matches ? 30 : 60);
      // Anchor to the target cadence, but skip missed frames on slow devices.
      nextFrame = Math.max(nextFrame + interval, now);
      const frameMs = Math.max(0, now - lastFrame);
      if (tracking) {
        tracking.activeMs += frameMs;
        if (tracking.activeMs - tracking.savedMs >= 30000) checkpoint();
      }
      const elapsed = Math.min(0.25, frameMs / 1000);
      lastFrame = now;
      // Keep movement steps short even when a frame takes longer to render.
      const steps = Math.ceil(elapsed / 0.05);
      for (let i = 0; i < speed * steps && !game.over; i++) match.update(elapsed / steps);
      if (game.over) finish();
      draw();
      if (game.over || now - lastRefresh > 200) {
        lastRefresh = now;
        refresh();
      }
    }
    if (running()) frameId = requestAnimationFrame(frame);
  }

  reset();
  refresh();
  let mapReady = false;
  await renderer.ready;
  mapReady = true;
  $("[data-play]").disabled = false;
  explore(selected?.id ?? COLONIES[0].id);
  new ResizeObserver(() => draw()).observe(canvas);

  return {
    command,
    matchState: includeSites => ({ ...match.matchState(includeSites), paused: !visible || document.hidden, speed }),
  };
})();
