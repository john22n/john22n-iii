import { AGE_COST, SOLDIER, VILLAGER, guards } from "./rules.js";
import { goods, LOT } from "./diplomacy.js";
import { report } from "./vision.js";

function surplus(c, key) {
  const cost = c.plan?.production === "age" ? AGE_COST[c.age + 1] : c.age ? SOLDIER : VILLAGER;
  return c[key] - (cost?.[key] ?? 0);
}

// Publish acceptable swaps, never the stockpile behind them.
function quotes(c) {
  return goods.flatMap(give => surplus(c, give) < LOT ? [] : goods.filter(want => surplus(c, want) < surplus(c, give)).map(want => `${give}:${want}`));
}

export function createForeignPolicy({ game, colony, canNegotiate, incoming, siege }) {
  function grievance(c, id) {
    if (c.betrayedBy.includes(id)) return 2;
    const raid = c.raidedAt[id];
    return game.t - raid < 90 && raid > (c.tradedAt[id] ?? -1) ? 1 : 0;
  }

  function answer(c, sender, rival) {
    const { action, give, want, aggressor, sighted } = sender.offer;
    const target = sender.id;
    if (action === "trade") {
      const useful = surplus(c, want) >= LOT && surplus(c, give) < surplus(c, want) && !c.betrayedBy.includes(target);
      return { action: useful ? "acceptTrade" : "decline", target };
    }
    const winning = guards(c) >= siege(c, sender).required || c.soldiers.some(s => s.targetId === target && !sender.gateHp);
    const benefit = action === "ally" ? rival && !grievance(c, target) && (aggressor === rival.id
      || sighted >= c.soldiers.length + 2 || grievance(c, rival.id) || rival.soldiers.length > c.soldiers.length)
      : incoming(c) || !c.age || c.soldiers.length <= sender.soldiers.length;
    return { action: !winning && benefit ? action : "decline", target };
  }

  function shouldBetray(c, partner) {
    const resentful = grievance(c, partner.id);
    if (game.t - c.tradedAt[partner.id] < 60 && !resentful) return false;
    const exposed = c.ally && c.allyMarchedAt >= c.alliedAt && game.t - c.allyMarchedAt < 15;
    const breach = partner.inSight && !partner.gateHp;
    if (!exposed && !breach && !partner.soldiers.some(s => s.mode === "attack")) return false;
    const ambitious = c.id === "koxa" || (partner.inSight && c.age > partner.age) || resentful;
    const needed = (breach ? 2 : ambitious ? 3 : 4) + guards(partner);
    return game.t >= c.standUntil && game.t - c.alliedAt >= (ambitious ? 15 : 25)
      && game.t >= c.shelterUntil && !incoming(c) && guards(c) >= needed;
  }

  function diplomaticMove(c) {
    if (!game.started || !c.alive || game.over) return;
    const others = game.colonies.filter(team => team !== c && team.alive).map(team => report(c, team));
    const sender = others.find(team => team.offer?.target === c.id);
    if (sender) return answer(c, sender, others.find(team => team !== sender));
    const partner = others.find(team => team.id === (c.ally ?? c.truce));
    if (partner && shouldBetray(c, partner)) return { action: "betray", target: partner.id };
    if (c.offer) return;
    if (game.t >= c.nextOffer && !partner) {
      const aggressor = others.find(team => game.t - c.raidedAt[team.id] < 15);
      const ally = others.find(team => team !== aggressor && !grievance(c, team.id) && canNegotiate(c, team, "ally"));
      if (aggressor && ally && incoming(c) > guards(c)) return { action: "ally", target: ally.id };
      const [leader, neighbor] = others.sort((a, b) => b.soldiers.length - a.soldiers.length);
      if (neighbor && leader.soldiers.length >= Math.max(3, c.soldiers.length + 1, neighbor.soldiers.length + 2)
          && !grievance(c, neighbor.id) && canNegotiate(c, neighbor, "ally")) return { action: "ally", target: neighbor.id };
      const threat = others.find(team => canNegotiate(c, team, "truce") &&
        team.soldiers.filter(s => s.targetId === c.id).length > guards(c));
      if (threat) return { action: "truce", target: threat.id };
      if (!c.age && c.villagers.length >= 5) {
        const opening = others.find(team => team.id === c.openingNeighbor && canNegotiate(c, team, "truce") && !team.age);
        if (opening) return { action: "truce", target: opening.id };
      }
    }
    if (game.t >= c.nextTrade && c.age && !incoming(c)) {
      const needs = goods.filter(key => surplus(c, key) < LOT && !game.wagons.some(w => w.to === c && w.resource === key))
        .sort((a, b) => surplus(c, a) - surplus(c, b));
      for (const want of needs) {
        for (const other of others) {
          if (other.offer || other.betrayedBy.includes(c.id) || c.betrayedBy.includes(other.id)) continue;
          const swaps = quotes(colony(other.id));
          const give = goods.find(key => surplus(c, key) >= LOT && swaps.includes(`${want}:${key}`));
          if (give) return { action: "trade", target: other.id, give, want };
        }
      }
    }
  }

  return { diplomaticMove, grievance };
}
