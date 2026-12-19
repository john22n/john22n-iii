export function createDiplomacy({ game, decision, log }) {
  function canAlly(c, other) {
    return c !== other && !c.ally && !other.ally && game.colonies.every(team => team.alive)
      && !c.betrayedBy.includes(other.id) && !other.betrayedBy.includes(c.id);
  }

  function diplomacy(c, action, other, source) {
    if (!other?.alive || other === c) return "Choose another surviving colony.";
    if (action === "betray") {
      if (c.ally !== other.id) return "That colony is not your ally.";
      c.ally = other.ally = null;
      other.betrayedBy.push(c.id);
      c.milestones.push({ at: game.t, text: `I broke my pact with ${other.name} so I could attack my former ally.` });
      log(`${c.name} betrayed ${other.name}. They cannot ally again.`);
      if (!source && !c.ai && other.ai) decision(other, "Pact broken", `Betrayed by ${c.name}`, other.voice.betrayed);
      else decision(c, `Betray ${other.name}`, "Alliance broken", c.ai ? c.voice.betray : "The former ally is now a legal target.", source,
        other.ai && { commander: other.commander, line: other.voice.betrayed });
      return;
    }
    if (action === "withdraw") {
      if (c.offer !== other.id) return "No matching offer.";
      c.offer = null;
      log(`${c.name} withdrew its offer to ${other.name}.`);
      return;
    }
    if (!canAlly(c, other)) return "These colonies cannot form an alliance.";
    if (c.offer === other.id) return "Alliance offer already sent.";
    if (c.offer && other.offer !== c.id) return "Withdraw your outstanding offer first.";
    if (!other.ai && other.offer !== c.id) {
      c.offer = other.id;
      log(`${c.name} offered ${other.name} an alliance.`);
      return;
    }
    for (const team of game.colonies) team.offer = null;
    const rival = game.colonies.find(team => team !== c && team !== other);
    for (const [team, partner] of [[c, other], [other, c]]) {
      team.ally = partner.id;
      team.milestones.push({ at: game.t, text: `I joined forces with ${partner.name} so we could concentrate on ${rival.name}.` });
      team.alliedAt = game.t;
      for (const s of team.soldiers) {
        if (s.targetId === partner.id) Object.assign(s, { mode: "guard", targetId: null });
      }
    }
    log(`${c.name} and ${other.name} allied against ${rival.name}.`);
    if (!source && !c.ai && other.ai) decision(other, `Ally with ${c.name}`, `Against ${rival.name}`, other.voice.accept);
    else decision(c, `Ally with ${other.name}`, "Alliance formed", c.ai ? `${c.voice.ally} ${rival.name}?` : `Focus both armies on ${rival.name} until it falls.`, source,
      other.ai && { commander: other.commander, line: other.voice.accept });
  }

  return { canAlly, diplomacy };
}
