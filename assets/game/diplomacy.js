import { dist, gatePath, TRUCE } from "./rules.js";
import { walk } from "./movement.js";
import { visible } from "./vision.js";

export const LOT = 25;
export const goods = ["food", "wood", "gold"];

export function createDiplomacy({ game, decision, log, colony, guard }) {
  function canNegotiate(c, other, action) {
    return c !== other && c.alive && other.alive && !c.ally && !other.ally && !c.truce && !other.truce
      && (action === "truce" || game.colonies.every(team => team.alive))
      && !c.betrayedBy.includes(other.id) && !other.betrayedBy.includes(c.id);
  }

  function dispatch(from, to, resource) {
    from[resource] -= LOT;
    // Opposing carts pass on separate sides of the shortest crossing.
    const length = b => dist(from, b) + dist(b, to);
    const bridge = game.bridges.reduce((a, b) => length(a) < length(b) ? a : b);
    const lane = Math.sign(to.x - from.x) * 10;
    const via = { x: bridge.x + (bridge.horizontal ? 0 : lane), y: bridge.y + (bridge.horizontal ? lane : 0) };
    game.wagons.push({ from, to, resource, guide: { x: from.x, y: from.y + gatePath },
      via, heading: Math.atan2(to.y - from.y, to.x - from.x), stride: 0 });
  }

  function updateDiplomacy(dt) {
    for (const wagon of game.wagons) {
      const { guide, to, from, resource } = wagon;
      if (!to.alive) {
        log(`${from.name} lost its shipment of ${resource} when ${to.name} fell.`);
        continue;
      }
      const { x, y } = guide;
      if (walk(game, wagon, wagon.via?.x ?? to.x, wagon.via?.y ?? to.y + gatePath, dt, 48)) {
        if (wagon.via) {
          wagon.via = null;
          continue;
        }
        to[resource] += LOT;
        to.tradedAt[from.id] = game.t;
        log(`${from.name} delivered ${LOT} ${resource} to ${to.name}.`);
        wagon.delivered = true;
      } else if (guide.x !== x || guide.y !== y) {
        wagon.heading = Math.atan2(guide.y - y, guide.x - x);
      }
    }
    if (game.wagons.length) game.wagons = game.wagons.filter(w => w.to.alive && !w.delivered);
    for (const c of game.colonies) {
      if (c.offer && game.t >= c.offer.until) {
        log(`${c.name}’s offer to ${colony(c.offer.target).name} expired.`);
        c.offer = null;
      }
      if (c.truce && game.t >= c.until) {
        const partner = colony(c.truce);
        c.truce = partner.truce = null;
        log(`The truce between ${c.name} and ${partner.name} ended.`);
      }
    }
  }

  function diplomacy(c, action, other, source, { give, want }) {
    if (!other?.alive || other === c) return "Choose another surviving colony.";
    if (action === "betray") {
      if (c.ally !== other.id && c.truce !== other.id) return "No pact with that colony.";
      c.truce = other.truce = c.ally = other.ally = null;
      other.betrayedBy.push(c.id);
      c.milestones.push({ at: game.t, text: `I broke my pact with ${other.name} so I could attack my former ally.` });
      log(`${c.name} betrayed ${other.name}. No more pacts between them.`);
      if (!source && !c.ai && other.ai) decision(other, "Pact broken", `Betrayed by ${c.name}`, other.voice.betrayed);
      else decision(c, `Betray ${other.name}`, "Pact broken", c.ai ? c.voice.betray : "The former partner is now a legal target.", source,
        other.ai && { commander: other.commander, line: other.voice.betrayed });
      return;
    }
    if (action === "withdraw") {
      if (c.offer?.target !== other.id) return "No matching offer.";
      c.offer = null;
      log(`${c.name} withdrew its offer to ${other.name}.`);
      return;
    }
    const incoming = other.offer?.target === c.id;
    if (action === "decline") {
      if (!incoming) return "No matching offer.";
      const trade = other.offer.action === "trade";
      other.offer = null;
      log(`${c.name} declined ${other.name}’s offer.`);
      if (!trade) decision(c, `Decline ${other.name}`, "No pact", "I’d rather keep my options open than commit to this pact.", source);
      return;
    }
    if (action === "trade") {
      if (incoming || c.offer) return "Answer or withdraw the existing offer first.";
      if (!goods.includes(give) || !goods.includes(want) || give === want) return "Choose two different resources.";
      if (c[give] < LOT) return `You need ${LOT} ${give}.`;
      c.offer = { action, target: other.id, give, want, until: game.t + 20 };
      c.nextTrade = game.t + 35;
      log(`${c.name} offered ${other.name} ${LOT} ${give} for ${LOT} ${want}.`);
      return;
    }
    if (action === "acceptTrade") {
      if (!incoming || other.offer.action !== "trade") return "No matching trade.";
      const { give, want } = other.offer;
      if (other[give] < LOT || c[want] < LOT) return "Both colonies need enough stock to trade.";
      dispatch(other, c, give);
      dispatch(c, other, want);
      other.offer = null;
      log(`${c.name} traded ${LOT} ${want} for ${LOT} ${give} with ${other.name}. Wagons dispatched.`);
      decision(c, `Trade with ${other.name}`, `${LOT} ${want} → ${LOT} ${give}`, `We can spare ${want} to bring in more ${give}.`, source);
      return;
    }
    if (!canNegotiate(c, other, action)) return "These colonies cannot form a pact.";
    if (incoming && other.offer.action !== action) return "Decline the existing proposal first.";
    if (!incoming) {
      if (c.offer) return "Withdraw your outstanding offer first.";
      c.offer = { action, target: other.id, until: game.t + 20 };
      c.nextOffer = game.t + 60;
      const pact = action === "truce" ? `a ${TRUCE}s truce` : "an alliance";
      log(`${c.name} offered ${other.name} ${pact}.`);
      const rival = game.colonies.find(team => team !== c && team !== other);
      if (action === "ally") {
        if (game.t - c.raidedAt[rival.id] < 15) c.offer.aggressor = rival.id;
        c.offer.sighted = rival.soldiers.filter(s => s.hp > 0 && visible(c, s)).length;
      }
      const reason = c.offer.aggressor ? `${rival.name} is attacking us. Strike their town while their army is here!`
        : action === "ally" ? `${c.voice.ally} ${rival.name}?`
        : c.age ? "I need time to regroup before the next assault." : "Let our workers build up supplies while we have the chance.";
      decision(c, `Offer ${other.name} ${pact}`, "Awaiting reply", reason, source);
      return;
    }
    for (const team of game.colonies) if (team.offer?.action !== "trade") team.offer = null;
    const rival = game.colonies.find(team => team !== c && team !== other);
    for (const [team, partner] of [[c, other], [other, c]]) {
      if (action === "truce") {
        team.truce = partner.id;
        team.until = game.t + TRUCE;
        team.nextOffer = team.until + 45;
      } else {
        team.ally = partner.id;
        team.milestones.push({ at: game.t, text: `I joined forces with ${partner.name} so we could concentrate on ${rival.name}.` });
      }
      team.alliedAt = game.t;
      const belongs = id => id && (partner.posts.some(p => p.id === id) || partner.soldiers.some(u => u.id === id) || partner.villagers.some(u => u.id === id));
      if (belongs(team.towerTarget)) team.towerTarget = null;
      for (const s of team.soldiers) {
        if (s.targetId === partner.id || belongs(s.focus)) guard(s);
      }
    }
    if (action === "truce") {
      log(`${c.name} and ${other.name} agreed to a ${TRUCE}s truce.`);
      decision(c, `Accept ${other.name}’s truce`, `${TRUCE}s ceasefire`, "I can build up my forces without watching that border.", source);
      return;
    }
    log(`${c.name} and ${other.name} allied against ${rival.name}.`);
    if (!source && !c.ai && other.ai) decision(other, `Ally with ${c.name}`, `Against ${rival.name}`, other.voice.accept);
    else decision(c, `Ally with ${other.name}`, "Alliance formed", c.ai ? `${c.voice.ally} ${rival.name}?` : `Focus both armies on ${rival.name} until it falls.`, source,
      other.ai && { commander: other.commander, line: other.voice.accept });
  }

  return { canNegotiate, diplomacy, updateDiplomacy };
}
