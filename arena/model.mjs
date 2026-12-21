export async function decide(llama, session, state, team, choices, memory, opponents) {
  const rivals = opponents
    .map(c => `${c.id}: ${c.inSight ? 'visible' : 'last known'} HP ${c.hp ?? 'unknown'}, gate ${c.gateHp ?? 'unknown'}, spotted: ${c.troops.map(s => s.type).join(', ') || 'none'}`).join('; ');
  return choose(llama, session, choices, [
    'Destroy rival towns and protect yours. Age chooses a landmark plot and unlocks soldiers in Feudal Age. Attack sends guards and posted troops; raid leaves one guard. Stage moves a soldier to the center. Patrol protects central supplies. Regroup brings posted troops home. Tower and focus target the weakest nearby attacker. Auto returns assigned workers to normal duties.',
    `You command ${team.name} as ${team.commander}. ${team.strategy} Your unique unit is the ${team.militaryUnit}: ${team.specialty}. Strength: ${team.advantage}. Risk: ${team.drawback}.`,
    `At ${state.seconds}s. Your recent accepted orders: ${memory || 'none'}. Use the current reports below to adjust your plan.`,
    `Workforce: ${team.allocation.food}% food, ${team.allocation.wood}% wood, ${team.allocation.gold}% gold. Growth favors food, Fortify favors wood, Recruit favors food and gold.`,
    `Archery posts cost ${state.costs.archery.wood} wood each. Reinforce shelters a villager for faster fire. Empty returns the crew to work.`,
    ...team.posts.map(p => `${p.id}: ${p.hp} HP, ${p.sheltered} inside.`),
    ...state.colonies.filter(c => c.offer === team.id).map(c => c.offerType === 'trade'
      ? `${c.id} offers 25 ${c.give} for 25 ${c.want}.` : `${c.id} proposes ${c.offerType}.`),
    `${state.phase}, ${team.age}, ${team.hp} town HP, ${team.gateHp} gate HP, ${team.villagers} villagers, ${team.guards} guards, ${team.food} food, ${team.gold} gold, ${team.wood} wood.`,
    `Left to gather: ${state.remaining.food} food, ${state.remaining.gold} gold, ${state.remaining.wood} wood.`,
    `Plan: ${team.plan.tactic}. ${team.plan.rationale} Next: ${team.plan.production === 'soldier' ? 'train ' + team.plan.type : team.plan.production ?? 'hold'}. Short on: ${team.plan.resource ?? 'nothing'}.`,
    `Rivals: ${rivals}.`,
  ].join('\n'));
}

export async function choose(llama, session, choices, brief) {
  // Memory travels with the acting commander, never in a reused session.
  session.resetChatHistory();
  const grammar = await llama.createGrammar({ grammar: `root ::= ${choices.map(s => JSON.stringify(s)).join(' | ')}` });
  const move = await session.prompt(`${brief}\nChoose one order: ${choices.join(', ')}.`, { grammar, maxTokens: 32, temperature: 0.7 });
  if (!choices.includes(move)) throw new Error(`Invalid model order: ${move}`);
  return move;
}
