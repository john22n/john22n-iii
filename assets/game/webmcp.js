import { COLONIES, W, H } from "./rules.js";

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
    inputSchema: { type: "object", properties: { includeSites: { type: "boolean", description: "Include remaining resource site IDs, coordinates and amounts for gather orders." } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: async ({ includeSites } = {}) => (await load()).matchState(includeSites),
  });
  context.registerTool({
    name: "skirmish_command",
    description: "Order one colony in this tab. Start chooses the player for a new match. The player accepts orders directly. Claim replaces a computer opponent’s automation; release restores it. Villager and soldier each queue one unit and spend resources. Age builds a landmark and unlocks soldiers. Horn ends peace for everyone. Without units, attack sends all guards to target and recall brings all troops home. Check skirmish_state before retrying.",
    inputSchema: {
      type: "object", required: ["colony", "action"], additionalProperties: false,
      properties: {
        colony: colonyId,
        action: { type: "string", enum: ["start", "claim", "release", "villager", "age", "soldier", "horn", "attack", "recall", "save", "ally", "withdraw", "betray", "gather", "repair", "shelter", "auto", "move", "patrol", "focus", "tower"], description: "Ally offers or accepts a pact. Withdraw cancels an offer. Betray breaks a pact permanently. Gather, repair (two posts) and shelter override worker automation until auto. Move holds units without fighting. Patrol guards a point. Focus pursues one enemy. Tower prioritizes an enemy in range." },
        units: { type: "array", items: { type: "string" }, minItems: 1, uniqueItems: true, description: "Own workers or troops from skirmish_state. Required for gather, repair, shelter, auto, move, patrol and focus. Optional for attack and recall to select a squad." },
        resource: { type: "string", enum: ["food", "wood", "gold"], description: "Required for gather." },
        site: { type: "string", description: "Optional matching gather site ID. Defaults to nearest available." },
        focus: { type: "string", description: "Enemy unit ID for focus or tower. Omit for tower to restore automatic fire." },
        x: { type: "number", minimum: 0, maximum: W, description: "Move or patrol destination on open ground." },
        y: { type: "number", minimum: 0, maximum: H, description: "Move or patrol destination on open ground." },
        plot: { type: "integer", minimum: 0, maximum: 2, description: "Optional vacant plot from the current state for the age landmark." },
        choice: { type: "string", enum: ["model", "forced"], description: "Optional attribution for the decision panel: model choice or only available order." },
        target: { ...colonyId, description: "Required for attack, ally, withdraw or betray: another living colony." },
      },
    },
    execute: async ({ choice, ...order }) => {
      const { command, matchState } = await load();
      const source = choice === "model" ? "Model" : choice === "forced" ? "Only option" : "WebMCP";
      const error = command(order, source);
      return { ok: !error, error, ...matchState() };
    },
  });
}
