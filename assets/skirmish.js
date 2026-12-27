import { createMatch } from "./game/engine.js";
import { createSpectator } from "./game/spectator.js";
import { council } from "./game/advisor.js";
import { MINE } from "./game/mines.js";
import { createSound } from "./game/sound.js";
import { createRenderer } from "./game/renderer.js";
import { winChances } from "./game/forecast.js";
import { AGES, AGE_COST, ARCHERY, COLONIES, TRUCE, SOLDIER, VILLAGER, afford, atPost, canRecall, clock, costText, defenses, dist, fireBonus, freeSlots, garrison, guards, hostile, repairers } from "./game/rules.js";
import { goods, LOT } from "./game/diplomacy.js";
import { UNIT_TYPES } from "./game/rules.js";
import { perspective, report, visible as inSight } from "./game/vision.js";
import { priorities, workforce } from "./game/workforce.js";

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
  const lens = $("[data-perspective]");
  const unitPicker = $("[data-unit]");
  const postPicker = $("[data-post]");
  const advisor = $(".council");
  const result = $("[data-result]");
  const approve = $("[data-approve]");
  const another = $("[data-another]");
  const delegated = new Set();
  let proposal, alternative, nextAdvice, nextJob;
  for (const name of ["Auto", ...Object.keys(priorities)]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", () => command({ colony: game.player, action: "allocate", allocation: priorities[name] }));
    $("[data-priorities]").append(button);
  }
  for (const button of advisor.querySelectorAll("[data-job]")) {
    button.addEventListener("click", () => {
      const job = button.dataset.job;
      if (delegated.has(job)) delegated.delete(job);
      else delegated.add(job);
      button.setAttribute("aria-pressed", delegated.has(job));
      button.querySelector("b").textContent = delegated.has(job) ? "AI" : "You";
      alternative = 0;
      advise();
    });
  }
  another.addEventListener("click", () => { alternative++; advise(); });
  approve.addEventListener("click", () => {
    const move = proposal;
    alternative = 0;
    result.textContent = command(move.order, "Advisor") || `You · ${move.title}`;
    advise();
  });
  postPicker.addEventListener("change", refresh);
  for (const c of COLONIES) lens.add(new Option(c.name, c.id));
  const buttons = Object.fromEntries(
    [...root.querySelectorAll("[data-action]")].map((button) => [button.dataset.action, button]),
  );

  let match, game, spectator;
  let tracking;
  let speed = 1;
  let visible = false;
  let frameId;
  let lastFrame, nextFrame;
  const mobile = matchMedia("(max-width: 740px), (pointer: coarse)");
  let lastRefresh = 0;
  let selected = null;
  let hovered = null;
  let placement = null;
  const colony = (id) => game.colonies.find((c) => c.id === id);
  const viewer = () => colony(game.player || lens.value);
  const sound = createSound(buttons.sound);
  function onSound(cue, point) {
    const watching = viewer();
    if (!watching || inSight(watching, point)) sound.play(cue, point.x);
  }
  let previousLayout;
  function reset(player, controller, lineup) {
    sound.reset();
    advisor.hidden = !player;
    delegated.clear();
    alternative = nextAdvice = nextJob = 0;
    result.textContent = "";
    for (const button of advisor.querySelectorAll("[data-job]")) {
      button.setAttribute("aria-pressed", false);
      button.querySelector("b").textContent = "You";
    }
    spectator?.close();
    spectator = null;
    $(".invites").replaceChildren();
    lens.value = "";
    lens.hidden = player !== null;
    unitPicker.replaceChildren();
    if (player) {
      unitPicker.add(new Option(COLONIES.find(c => c.id === player).unit.name, "unique"));
      for (const [type, unit] of Object.entries(UNIT_TYPES)) unitPicker.add(new Option(unit.name, type));
    }
    placement = null;
    canvas.style.cursor = "";
    checkpoint();
    tracking = null;
    match = createMatch({ player, controller, lineup, previousLayout, reducedMotion, onDecision: decision, onLog: renderLog, onSound });
    game = match.game;
    if (controller === "spectator") spectator = createSpectator(match, fetch, lineup);
    if (game.started) previousLayout = game.layout;
  }

  function renderLog(lines) {
    if (game && viewer() && !game.over) lines = lines.filter(line => line.includes(viewer().name));
    logList.replaceChildren(...lines.map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }));
  }

  function decision(c, order, detail, reason, source, reply) {
    if (viewer() && c !== viewer()) return;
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
  const draw = () => renderer.draw(perspective(game, viewer()), selected, hovered, placement);
  const hit = (x, y) => renderer.hit(perspective(game, viewer()), x, y);
  lens.addEventListener("change", () => {
    selected = hovered = null;
    decisions.replaceChildren();
    info.textContent = lens.value ? "Bright ground is in sight. Dashed marks show last sightings for 25 seconds." : cameraHint;
    renderLog(game.log);
    refresh();
    draw();
  });
  unitPicker.addEventListener("change", refresh);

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
  $("[data-watch]").addEventListener("click", () => start(null, "spectator"));
  const lineup = {};
  for (const button of root.querySelectorAll("[data-arena]")) button.addEventListener("click", showArena);

  async function showArena() {
    if (game.over) reset();
    screen("banners");
    showOverlay("AI arena", "Pick a controller for each village, then watch the battle live.", []);
    const picks = overlay.querySelector(".game-picks");
    picks.classList.add("arena-seats");
    const note = document.createElement("p");
    note.setAttribute("role", "status");
    note.textContent = "Checking available models…";
    const launch = document.createElement("button");
    launch.type = "button";
    launch.textContent = "▶  Start live battle";
    launch.disabled = true;
    launch.addEventListener("click", () => start(null, "spectator", lineup));
    overlay.append(note, launch);
    let models = [];
    try {
      const response = await fetch("/api/spectator/models", { signal: AbortSignal.timeout(4000) });
      if (response.ok) models = await response.json();
    } catch { /* Both local controllers work offline. */ }
    if (!picks.isConnected) return;
    const options = [...models, "Planner", "Built-in"];
    function describe() {
      note.textContent = Object.values(lineup).includes("External agent")
        ? "After launch, copy each private invite to its agent. The clock waits for every agent’s first order."
        : models.length ? "Built-in runs the village AI. Planner uses tactical skills and steps in when a model is busy."
          : "Planner and Built-in run in your browser. Choose External agent to invite your own commander.";
    }
    COLONIES.forEach((team, i) => {
      const seat = document.createElement("label");
      seat.className = "colony-choice";
      seat.dataset.banner = team.banner;
      seat.style.setProperty("--team-color", team.color);
      seat.style.setProperty("--castle", `${i * 50}%`);
      const select = document.createElement("select");
      select.setAttribute("aria-label", `Controller for ${team.name}`);
      for (const name of options) select.add(new Option(name, name));
      select.add(new Option("External agent", "External agent"));
      if (lineup[team.id] !== "External agent" && !options.includes(lineup[team.id])) lineup[team.id] = options[i % options.length];
      select.value = lineup[team.id];
      select.addEventListener("change", () => {
        lineup[team.id] = select.value;
        describe();
      });
      seat.append(team.name, select);
      picks.append(seat);
    });
    describe();
    launch.disabled = false;
  }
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
      "Choose a village to lead",
      "Delegate routine jobs to your AI advisor and approve strategic moves. Keep the last town center standing.",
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
      action.textContent = `Lead with ${COLONIES[i].commander}  →`;
      button.append(action);
    });
  }

  function finish() {
    spectator?.close();
    $(".invites").replaceChildren();
    advisor.hidden = true;
    sound.finish();
    const current = game.player;
    if (tracking) {
      checkpoint(!game.recap ? "stalemate" : colony(current).alive ? "win" : "loss");
      tracking = null;
    }
    const pick = [{ label: "Choose a colony", onClick: showPicker }];
    if (spectator) pick.unshift({ label: "New AI battle", onClick: showArena });
    if (!game.recap) return showOverlay("Stalemate", "The last soldiers have fallen and no colony can afford reinforcements.", pick);
    if (spectator) {
      const winner = colony(game.recap.winner);
      return showOverlay(`${winner.name} wins · ${spectator.seats.get(winner.id).model}`, "", pick);
    }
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
  function start(playerId, controller = "computer", lineup) {
    prepareScene();
    renderer.reset();
    reset(playerId, controller, lineup);
    if (navigator.userActivation?.isActive) sound.unlock();
    decisions.replaceChildren();
    screen("table");
    scheduleFrames();
    selected = null;
    hovered = null;
    info.textContent = renderer.is3D ? cameraHint : "Select a town center or building to see what I worked on there.";
    if (!playerId) {
      showChoices(COLONIES.map(c => ({ label: c.name, detail: AGES[0], color: c.color })));
      for (const [i, card] of overlay.querySelectorAll(".colony-choice").entries()) {
        if (spectator) {
          const model = document.createElement("b");
          model.className = "seat-model";
          card.querySelector("small").before(model);
          const team = COLONIES[i];
          const remote = spectator.seats.get(team.id).remote;
          if (remote) {
            const copy = document.createElement("button");
            copy.type = "button";
            copy.disabled = true;
            copy.dataset.invite = team.id;
            const label = `Copy invite · ${team.name}`;
            copy.textContent = label;
            copy.addEventListener("click", async () => {
              try {
                await navigator.clipboard.writeText(remote.invitation);
                copy.textContent = `Copied · ${team.name}`;
                setTimeout(() => { copy.textContent = label; }, 2000);
              } catch {
                window.prompt("Copy this private agent invite", remote.invitation);
              }
            });
            $(".invites").append(copy);
          }
        }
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
    setText("advisor", colony(playerId).commander);
    advisor.style.setProperty("--castle", `${game.colonies.indexOf(colony(playerId)) * 50}%`);
    advise();

    attackSlot.replaceChildren(...game.colonies.filter((c) => c.id !== playerId).map((enemy) => {
      const row = document.createElement("div");
      row.dataset.target = enemy.id;
      row.style.setProperty("--team-color", enemy.color);
      const name = document.createElement("strong");
      name.textContent = enemy.name;
      const swap = document.createElement("select");
      swap.setAttribute("aria-label", `Give and receive with ${enemy.name}`);
      for (const give of goods) for (const want of goods) {
        if (give !== want) swap.add(new Option(`Give ${LOT} ${give} → ${LOT} ${want}`, `${give}:${want}`));
      }
      swap.addEventListener("change", refresh);
      row.append(name);
      for (const action of ["ally", "truce", "attack", "trade"]) {
        const button = document.createElement("button");
        button.type = "button";
        if (action === "trade") row.append(swap);
        button.addEventListener("click", () => {
          const [give, want] = swap.value.split(":");
          const error = command({ colony: playerId, action: button.dataset.order, target: enemy.id, give, want });
          if (error) info.textContent = error;
        });
        row.append(button);
      }
      const targets = document.createElement("select");
      targets.setAttribute("aria-label", `${enemy.name} archery post`);
      const siege = document.createElement("button");
      siege.type = "button";
      siege.addEventListener("click", () => {
        const units = colony(playerId).soldiers.filter(s => s.mode === "guard" && s.hp > 0).map(s => s.id);
        command({ colony: playerId, action: "focus", units, focus: targets.value });
      });
      row.append(targets, siege);
      return row;
    }));
    refresh();
  }

  const running = () => game.started && !game.over;

  function advise(allowJobs = false) {
    const report = () => council(match.matchState(true, game.player), delegated);
    let plan = report();
    if (allowJobs && !placement && plan.automatic && game.t >= nextJob) {
      const move = plan.automatic;
      const error = match.command(move.order, "Advisor");
      result.textContent = error || `AI · ${move.title}`;
      nextJob = game.t + 3;
      plan = report();
    }
    nextAdvice = game.t + 1;
    if (alternative >= plan.advice.length) alternative = 0;
    proposal = plan.advice[alternative] ?? plan.fallback;
    setText("proposal", proposal.title);
    setText("reason", proposal.reason);
    approve.hidden = !proposal.order;
    approve.textContent = proposal.cost ? `Approve · ${proposal.cost}` : "Approve";
    another.hidden = plan.advice.length < 2;
  }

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
    if (!error) {
      nextAdvice = game.t;
      refresh();
    }
    return error;
  }

  function listPosts(select, posts) {
    const selected = select.value;
    select.length = posts.length;
    posts.forEach((p, i) => {
      const option = select.options[i];
      const status = p.buildLeft ? `${Math.ceil(p.buildLeft)}s` : `${p.hp} HP`;
      const label = `Post ${p.id.split("-").at(-1)} · ${status}`;
      if (option.value !== p.id) option.value = p.id;
      if (option.text !== label) option.text = label;
    });
    const post = posts.find(p => p.id === selected) ?? posts[0];
    if (post && select.value !== post.id) select.value = post.id;
    return post;
  }

  buttons.garrison.addEventListener("click", () => {
    const c = colony(game.player);
    const post = c.posts.find(p => p.id === postPicker.value);
    const next = c.villagers.filter(v => !v.order && !v.work).sort((a, b) => dist(a, post) - dist(b, post))[0];
    if (next) command({ colony: c.id, action: "garrison", postId: post.id, units: [next.id] });
  });
  buttons.leavePost.addEventListener("click", () => {
    const crew = colony(game.player).villagers.filter(v => v.order?.post?.id === postPicker.value);
    const next = crew.find(v => v.state !== "sheltered") ?? crew[0];
    if (next) command({ colony: game.player, action: "auto", units: [next.id] });
  });
  for (const action of ["archery", "mine"]) buttons[action].addEventListener("click", () => {
    placement = placement?.action === action ? null : { action };
    if (placement) canvas.scrollIntoView({ block: "center" });
    refresh();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && placement) {
      placement = null;
      refresh();
    }
  });
  buttons.soldier.addEventListener("click", () => command({ colony: game.player, action: "soldier", type: unitPicker.value }));
  buttons.scout.addEventListener("click", () => {
    placement = placement?.scout ? null : { scout: true };
    if (placement) canvas.scrollIntoView({ block: "center" });
    refresh();
  });
  for (const action of ["villager", "age", "recall"]) {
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
    if (!c.villagers.some(v => !atPost(v) && (v.state === "retreat" || v.state === "sheltered"))) return "";
    return `${garrison(c)}/${c.villagers.length} sheltered · +${fireBonus(c)}% fire rate`;
  }

  function refresh() {
    const watching = viewer();
    $(".decisions").hidden = !!game.player && !game.over;
    lens.hidden = !!game.player || !running();
    feedStatus.textContent = game.over ? "Final" : spectator?.waiting ? "Waiting for agents" : `Live · ${clock(game.t)}`;
    const allies = game.colonies.filter(team => team.ally || team.truce);
    const alliance = $("[data-alliance]");
    alliance.hidden = !running() || !allies.length;
    if (!alliance.hidden) {
      const text = allies[0].truce ? `Truce · ${allies[0].name} & ${allies[1].name} · ${clock(allies[0].until - game.t)}`
        : `Alliance · ${allies[0].name} & ${allies[1].name} against ${game.colonies.find(team => !team.ally).name}`;
      if (alliance.textContent !== text) alliance.textContent = text;
    }
    if (running() && !game.player) {
      const chances = winChances(game.colonies);
      overlay.querySelectorAll(".seat-model").forEach((row, i) => {
        const team = game.colonies[i];
        const { model, retry, moves, remote } = spectator.seats.get(team.id);
        if (remote) $(`[data-invite="${team.id}"]`).disabled = !remote.invitation || !team.alive;
        let detail = "";
        if (team.alive && (!watching || watching === team) && !["Planner", "Built-in"].includes(model)) {
          detail = remote?.status ?? (retry > performance.now() ? "Planner fallback" : `${moves} model order${moves === 1 ? "" : "s"}`);
        }
        row.textContent = detail ? `${model} · ${detail}` : model;
      });
      overlay.querySelectorAll(".win-chance strong").forEach((value, i) => {
        value.parentElement.hidden = !!watching;
        const percent = `${chances[i]}%`;
        if (value.textContent === percent) return;
        value.textContent = percent;
        value.parentElement.style.setProperty("--chance", percent);
      });
      overlay.querySelectorAll("small").forEach((row, i) => {
        const team = game.colonies[i];
        if (watching && watching !== team && team.alive) {
          const intel = report(watching, team);
          const seen = intel.inSight ? "In sight" : intel.intelAt == null ? "Unscouted" : `Last seen ${clock(intel.intelAt)}`;
          row.textContent = `${team.commander}\n${seen}\n${intel.soldiers.length} troops visible`;
          return;
        }
        const units = defenseStatus(team) || `${team.villagers.length} villagers · ${team.soldiers.length} troops`;
        const tactic = team.plan?.tactic ?? spectator?.tactics.get(team.id) ?? "";
        row.textContent = team.alive ? `${team.commander}\n${AGES[team.age]} · ${team.hp} HP\nGate: ${team.gateHp}/${defenses[team.age].maxGateHp} HP\n${units}\n${tactic}` : "Fallen";
      });
    }
    const c = running() ? colony(game.player) : null;
    const resources = colony(game.recap?.winner ?? watching?.id ?? hovered ?? selected?.id) ?? game.colonies.find(team => team.alive);
    stock.hidden = running() && !game.player && !selected;
    stock.style.setProperty("--team", `${game.colonies.indexOf(resources) * 50}%`);
    stock.setAttribute("aria-label", game.started ? `${resources.name} status` : "Starting supplies");
    for (const key of ["food", "wood", "gold", "hp"]) setText(key, Math.floor(resources[key]));
    setText("villagers", resources.villagers.length);
    setText("soldiers", resources.soldiers.length);
    setText("age", AGES[resources.age] + (resources.research ? " ↑" : ""));
    setText("clock", !game.started ? "Skirmish" : game.over ? "Match ended" : spectator?.waiting ? "Awaiting agents" : clock(game.t));
    if (c) {
      setText("gate", c.gateHp ? `Gate · ${c.gateHp}/${defenses[c.age].maxGateHp} HP` : "Gate breached");
      const remaining = game.colonies.filter(team => hostile(c, team)).length;
      setText("objective", defenseStatus(c) || (!c.age ? `Advance to the Feudal Age to unlock ${c.unit.plural}.`
        : !remaining ? "Regroup before the truce ends."
        : `Protect your town center. ${remaining} rival${remaining === 1 ? " remains" : "s remain"}.`));
    }
    setText("queue", c && c.queue.length ? `Training: ${c.queue.map(item => item.kind === "soldier" ? (UNIT_TYPES[item.type] ?? c.unit).name : item.kind).join(", ")}` : "");

    const nextCost = c && AGE_COST[c.age + 1];
    buttons.villager.disabled = !c || c.queue.length >= 5 || !afford(c, VILLAGER);
    buttons.soldier.disabled = !c || c.age < 1 || c.queue.length >= 5 || !afford(c, SOLDIER);
    if (c) {
      const split = workforce(c);
      const preset = Object.keys(priorities).find(name => goods.every(key => priorities[name][key] === split[key]));
      const value = c.allocation ? preset : "Auto";
      for (const button of $("[data-priorities]").children) button.setAttribute("aria-pressed", button.textContent === value);
      setText("allocation", `Food ${split.food}% · Wood ${split.wood}% · Gold ${split.gold}%`);
      const builders = c.villagers.filter(v => v.work).length;
      setText("duty", c.escort ? c.escort.soldier ? "Escort active" : "Escort needed" : builders ? `${builders} on tower duty` : "Gathering targets");
      const unit = UNIT_TYPES[unitPicker.value] ?? c.unit;
      const count = c.soldiers.filter(s => s.type === unitPicker.value).length;
      setText("specialty", `${count} in army · ${unit.trait}`);
      buttons.soldier.textContent = `Train ${unit.name} · ${c.age < 1 ? "needs Feudal Age" : costText(SOLDIER)}`;
    }
    buttons.age.disabled = !nextCost || Boolean(c.research) || !afford(c, nextCost);
    buttons.age.textContent = !c ? "Advance age"
      : nextCost ? `Advance to ${AGES[c.age + 1]} · ${costText(nextCost)}` : "Imperial Age reached";
    buttons.recall.disabled = !c || !c.soldiers.some(canRecall);
    buttons.scout.disabled = !c?.soldiers.some(s => s.type === "scout" && ["guard", "move"].includes(s.mode));
    if (!c || (placement?.scout && buttons.scout.disabled)) placement = null;
    buttons.scout.textContent = placement?.scout ? "Cancel scouting" : "Send scout";
    canvas.style.cursor = placement ? "crosshair" : hovered ? "pointer" : "";
    buttons.mine.disabled = !c?.age || (placement?.action !== "mine" && !afford(c, MINE.cost));
    buttons.mine.textContent = placement?.action === "mine" ? "Cancel mine" : !c?.age ? "Mine · needs Feudal Age" : `Lay mine · ${costText(MINE.cost)}`;
    buttons.archery.disabled = !c?.age || (placement?.action !== "archery" && !afford(c, ARCHERY.cost));
    buttons.archery.textContent = placement?.action === "archery" ? "Cancel placement" : !c?.age ? "Archery post · needs Feudal Age"
      : `${ARCHERY.tiers[c.age].name} · ${costText(ARCHERY.cost)}`;
    if (placement) setText("queue", placement.error || (placement.scout ? "Select open ground to scout. Recall brings scouts home." : "Select open ground in sight."));
    const crewPanel = $(".post-crew");
    const post = listPosts(postPicker, c?.posts.filter(p => p.hp) ?? []);
    crewPanel.hidden = !post;
    if (post) {
      const assigned = c.villagers.filter(v => v.order?.post === post).length;
      const inside = garrison(c, post);
      const coming = assigned - inside;
      const worker = c.villagers.find(v => v.work === post);
      const progress = !worker ? "Waiting for a safe route and a free villager" : worker.state === "build" ? "Building tower" : "Builder on the way";
      setText("crew", post.buildLeft ? progress : `${worker ? "Repairing · " : ""}${inside}/${ARCHERY.capacity} inside${coming ? ` · ${coming} on the way` : ""} · +${fireBonus(c, post)}% fire rate`);
      buttons.garrison.disabled = !freeSlots(c, post) || !c.villagers.some(v => !v.order && !v.work);
      buttons.leavePost.disabled = !assigned;
    }
    if (c) attackSlot.querySelectorAll("[data-target]").forEach(row => {
      const other = colony(row.dataset.target);
      const [treaty, truce, attack, trade, siege] = row.querySelectorAll("button");
      const swap = row.querySelector("select");
      const partner = c.ally === other.id || c.truce === other.id;
      const incoming = other.offer?.target === c.id;
      const offer = incoming ? other.offer : c.offer?.target === other.id ? c.offer : null;
      const terms = offer?.action === "trade" ? `Give ${LOT} ${incoming ? offer.want : offer.give} → ${LOT} ${incoming ? offer.give : offer.want}`
        : offer?.action === "ally" ? "Alliance" : `${TRUCE}s truce`;
      row.querySelector("strong").textContent = other.name + (offer ? ` · ${terms} (${Math.ceil(offer.until - game.t)}s)` : "");
      function order(button, action, label, disabled) {
        button.dataset.order = action;
        button.textContent = label;
        button.disabled = !other.alive || !!disabled;
        button.setAttribute("aria-label", `${label} · ${other.name}`);
      }
      if (incoming) {
        const exchange = offer.action === "trade";
        if (exchange) swap.value = `${offer.want}:${offer.give}`;
        order(treaty, exchange ? "acceptTrade" : offer.action, "Accept", exchange && (c[offer.want] < LOT || other[offer.give] < LOT));
        order(truce, "decline", "Decline");
      } else {
        if (offer) order(treaty, "withdraw", "Withdraw");
        else if (partner) order(treaty, "betray", "Betray");
        else order(treaty, "ally", other.alive ? "Ally" : "Fallen", c.offer || !match.canNegotiate(c, other, "ally"));
        order(truce, "truce", `Truce · ${TRUCE}s`, c.offer || !match.canNegotiate(c, other, "truce"));
      }
      order(attack, "attack", "Attack", !hostile(c, other) || !guards(c));
      const targets = siege.previousElementSibling;
      targets.hidden = siege.hidden = !listPosts(targets, report(c, other).posts.filter(p => p.hp));
      if (!siege.hidden) order(siege, "focus", "Attack post", !hostile(c, other) || !guards(c));
      swap.disabled = !other.alive || !!offer || !!c.offer;
      order(trade, "trade", "Offer trade", swap.disabled || c[swap.value.split(":")[0]] < LOT);
    });
  }

  canvas.addEventListener("click", (event) => {
    const point = canvasPoint(event);
    if (game.started && renderer.navigate(...point)) return;
    if (placement) {
      const site = renderer.ground(...point);
      const scout = placement.scout && colony(game.player).soldiers.find(s => s.type === "scout" && ["guard", "move"].includes(s.mode));
      if (placement.scout && !scout) return refresh();
      const order = scout ? { action: "move", units: [scout.id] } : { action: placement.action };
      const error = command({ colony: game.player, ...order, ...site });
      placement = error ? { ...placement, point: site, error } : null;
      refresh();
      return;
    }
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
    if (placement) {
      placement.point = renderer.ground(...canvasPoint(event));
      return;
    }
    if (event.pointerType !== "touch") hover(hit(...canvasPoint(event))?.id);
  });
  canvas.addEventListener("pointerleave", () => {
    if (placement) placement.point = null;
    hover(null);
  });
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
    const active = visible && !document.hidden && running();
    sound.setActive(active);
    if (!active) {
      spectator?.pause();
      return checkpoint();
    }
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
      const elapsed = spectator?.waiting ? 0 : Math.min(0.25, frameMs / 1000);
      lastFrame = now;
      // Keep movement steps short even when a frame takes longer to render.
      const steps = Math.ceil(elapsed / 0.05);
      for (let i = 0; i < speed * steps && !game.over; i++) match.update(elapsed / steps);
      if (game.over) finish();
      else if (game.player && game.t >= nextAdvice) advise(true);
      else spectator?.update();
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
  $("[data-arena]").disabled = false;
  explore(selected?.id ?? COLONIES[0].id);
  new ResizeObserver(() => draw()).observe(canvas);

  return {
    command,
    matchState: (includeSites, viewpoint) => ({ ...match.matchState(includeSites, game.player ?? viewpoint ?? viewer()?.id), paused: !visible || document.hidden, speed }),
  };
})();
