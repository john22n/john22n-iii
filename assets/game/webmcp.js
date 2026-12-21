import { COLONIES, UNIT_TYPES, W, H } from "./rules.js";
import { goods, LOT } from "./diplomacy.js";

export function registerTools(context, load) {
  const colonyId = { type: "string", enum: COLONIES.map((c) => c.id) };
  context.registerTool({
    name: "skirmish_arena",
    description: "Start a spectator match with all three colonies awaiting agent orders. Use skirmish_command to play each colony.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const { command, matchState } = await load();
      const error = command({ action: "arena" });
      return { ok: !error, error, ...matchState() };
    },
  });
  context.registerTool({
    name: "skirmish_state",
    description: "Read the current tab’s Age of Experience match, controllers, resources, training queues and events. The game pauses when offscreen or in a hidden tab.",
    inputSchema: { type: "object", properties: {
      viewpoint: { ...colonyId, description: "In spectator matches, use the colony you control to see its intelligence only. Hidden towns have null HP until scouted. Tracks expire in 25 seconds." },
      includeSites: { type: "boolean", description: "Include known resource sites and remaining amounts." },
    }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: async ({ includeSites, viewpoint } = {}) => (await load()).matchState(includeSites, viewpoint),
  });
  context.registerTool({
    name: "skirmish_command",
    description: "Order one colony in this tab. Start chooses the player for a new match. The player accepts orders directly. Claim replaces a computer opponent’s automation; release restores it. Villager and soldier each queue one unit and spend resources. Age builds a landmark and unlocks soldiers. Without units, attack sends all guards to target and recall brings all troops home. Check skirmish_state before retrying.",
    inputSchema: {
      type: "object", required: ["colony", "action"], additionalProperties: false,
      properties: {
        colony: colonyId,
        type: { type: "string", enum: ["unique", ...Object.keys(UNIT_TYPES)], description: "Soldier class. Defaults to the colony’s unique unit. Move scouts to reveal hidden troops and buildings." },
        action: { type: "string", enum: ["start", "claim", "release", "villager", "age", "soldier", "archery", "mine", "trade", "acceptTrade", "attack", "recall", "save", "ally", "truce", "decline", "withdraw", "betray", "allocate", "gather", "repair", "shelter", "garrison", "auto", "move", "patrol", "focus", "tower"], description: `Mine costs 20 wood and 10 gold from Feudal Age. Supply visible open coordinates or use mineSite. It arms in 3 seconds and hits enemies only. Archery builds a post for 60 wood from Feudal Age onward, with no limit. A free villager needs six seconds on site. Supply x and y on visible open land or use postSite from skirmish_state. Garrison sends villagers into the completed post for safety and faster fire. Shelter sends them to the castle. Auto returns them to work. Ally and truce propose or reciprocate an alliance or temporary ceasefire. Trade proposes a swap of ${LOT} each. acceptTrade loads both wagons immediately. Cargo enters stock on arrival. Track wagons in skirmish_state. Decline rejects an incoming offer. Withdraw cancels yours. Betray breaks a pact permanently. Gather and repair override worker automation until auto. Move holds units without fighting. Patrol guards a point. Focus pursues one enemy. Tower prioritizes an enemy in range.` },
        give: { type: "string", enum: goods, description: "Resource offered by trade." },
        want: { type: "string", enum: goods, description: "Different resource requested by trade." },
        units: { type: "array", items: { type: "string" }, minItems: 1, uniqueItems: true, description: "Own workers or troops from skirmish_state. Required for gather, repair, shelter, garrison, auto, move, patrol and focus. Optional for attack and recall to select a squad." },
        allocation: { type: "object", description: "Allocate sets food, wood and gold percentages totaling 100. Omit allocation to restore automatic priorities.", required: goods, additionalProperties: false, properties: Object.fromEntries(goods.map(k => [k, { type: "integer", minimum: 0, maximum: 100 }])) },
        resource: { type: "string", enum: ["food", "wood", "gold"], description: "Required for gather." },
        site: { type: "string", description: "Optional matching gather site ID. Defaults to a safe, efficient site." },
        postId: { type: "string", description: "Garrison defaults to the first completed tower. For repair, specify a damaged tower and one worker, or omit postId to repair the gate." },
        focus: { type: "string", description: "Enemy unit ID for focus or tower, or a visible enemy ID from posts for focus only. Omit for tower to restore automatic fire." },
        x: { type: "number", minimum: 0, maximum: W, description: "Map x for move, patrol, mine or archery." },
        y: { type: "number", minimum: 0, maximum: H, description: "Map y for move, patrol, mine or archery." },
        plot: { type: "integer", minimum: 0, maximum: 2, description: "Optional vacant plot from the current state for the age landmark." },
        choice: { type: "string", enum: ["model", "forced", "skill"], description: "Optional decision source: model choice, only available order, or commander skill." },
        target: { ...colonyId, description: "Required for attack, diplomacy and trades: another living colony." },
      },
    },
    execute: async ({ choice, ...order }) => {
      const { command, matchState } = await load();
      const source = choice === "skill" ? "Commander skill" : choice === "model" ? "Model" : choice === "forced" ? "Only option" : "WebMCP";
      const error = command(order, source);
      return { ok: !error, error, ...matchState(false, order.colony) };
    },
  });
}
